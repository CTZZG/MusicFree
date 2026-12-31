import { getMediaUniqueKey } from "@/utils/mediaUtils";
import { errorLog, trace } from "@/utils/log";
import NativeMpvPlayer, {
    MpvActiveTrackChangedEvent,
    MpvEndedEvent,
    MpvLoadPayload,
    MpvPlayerState,
    MpvQueueSnapshotTrack,
    MpvRemoteCommand,
    MpvEventIdentity,
} from "./nativeMpvPlayer";
import { encodeMpvMediaId, matchesMpvMediaId } from "./mpvMediaId";
import { isStaleMpvRemoteCommand } from "./mpvRemoteCommandPolicy";
import { normalizeEqualizer, type EqualizerConfig } from "./equalizer";
import { normalizeReplayGainMode, type ReplayGainMode } from "./replayGain";
import { isAutoLibraryMediaId } from "./autoLibraryMediaId";
import {
    collectMpvNextIndices,
    computeMpvNextIndex,
    computeMpvPreviousIndex,
    isValidMpvQueueIndex,
    resolveMpvPlayAction,
    resolveMpvLoadQueueStartIndex,
    resolveMpvCurrentIndexAfterQueueSync,
} from "./mpvQueue";
import type {
    PlayerAdapter,
    PlayerAudioInfo,
    PlayerAdapterBrowseItem,
    PlayerAdapterConfig,
    PlayerAdapterEvent,
    PlayerAdapterLoadQueueOptions,
    PlayerAdapterPlaybackError,
    PlayerAdapterProgress,
    PlayerAdapterRepeatMode,
    PlayerAdapterSeekedEvent,
    PlayerAdapterSubscription,
    PlayerAdapterTrack,
    PlayerAdapterTrackRef,
    PlayerBackendState,
    PlayerActiveRendition,
    PlayerRenditionIdentity,
    PlayerRenditionRequest,
    PlayerRenditionReceipt,
} from "./types";
import delay from "@/utils/delay";
import BackgroundTimer from "react-native-background-timer";

/**
 * mpv 播放内核适配器（Android）。
 *
 * 队列、当前下标、repeat、自动切歌由本适配器在 JS 侧管理，
 * 原生 mpv 只负责「播放单个 URL + 上报进度/结束」。这样队列只有一个真相来源（本适配器），
 * 避免了老 dev-mpv1 中原生/JS 双队列对账导致的状态同步问题。
 *
 * 本适配器向上层 trackPlayer 提供统一的队列事件契约：
 * - trackChanged：{ track, index, reason }，reason="end" 触发上层 PlayEnd / 播放下一首逻辑
 * - progress / playbackStateChanged / playbackSeeked / playbackError / tracksNeedUpdate
 */

export type MpvTrack = PlayerAdapterTrack & Partial<IMusic.IMusicItem>;
type TrackChangeReason = "playStart" | "manual" | "end" | "repeat";
const MPV_QUEUE_ID = "musicfree-mpv-queue";
const MPV_QUEUE_NAME = "MusicFree Playback Queue";
const END_POSITION_EPSILON_SECONDS = 0.75;
interface PreparedNextTrack {
    key: string;
    track: MpvTrack;
    nativePrepared: boolean;
    index: number;
    sourceMediaId: string | null;
    sourceLoadGeneration: number | null;
    mediaId: string;
    loadGeneration: number;
    prepareToken: number;
    queueRevision: number;
}
interface PendingActivation {
    key: string;
    mediaId: string;
    index: number;
    loadGeneration: number;
    queueRevision: number;
    reason: TrackChangeReason;
    autoPlay: boolean;
    rendition?: PlayerActiveRendition;
    startPosition?: number;
}

/** Includes the accepted attempt so only its owner can recover a failed load. */
export class RenditionTransitionFailure extends Error {
    constructor(
        readonly target: PlayerActiveRendition,
        readonly outgoingPosition: number | null,
        message: string,
        readonly rejectedBeforeMutation = false,
        readonly cancelled = false,
        readonly rolledBack = false,
        readonly networkBlocked = false,
    ) {
        super(message);
        this.name = "RenditionTransitionFailure";
    }
}

function keyOf(track: MpvTrack): string {
    if (track.platform && track.id) {
        return getMediaUniqueKey(track as unknown as IMusic.IMusicItem);
    }
    return track.id;
}

function isPlayableUrl(url?: string | null): url is string {
    return typeof url === "string" && url.trim().length > 0;
}

function normalizeArtist(value: unknown): string {
    if (Array.isArray(value)) {
        return value
            .map(item =>
                item && typeof item === "object" && "name" in item
                    ? String((item as {name?: unknown}).name ?? "")
                    : String(item ?? ""),
            )
            .filter(Boolean)
            .join(", ");
    }
    return typeof value === "string" ? value : String(value ?? "");
}

function mapMpvState(state: MpvPlayerState): PlayerBackendState {
    switch (state) {
    case "playing":
        return "playing";
    case "paused":
        return "paused";
    case "buffering":
        return "buffering";
    case "ended":
        return "ended";
    case "error":
        return "error";
    default:
        return "idle";
    }
}

function toLoadPayload(
    track: MpvTrack,
    identity: Pick<
        MpvLoadPayload,
        "mediaId" | "loadGeneration" | "prepareToken" | "queueRevision"
    >,
    autoPlay = true,
): MpvLoadPayload {
    return {
        url: track.url ?? "",
        ...identity,
        headers: track.headers,
        userAgent: track.userAgent,
        allowInsecureHttpPlayback: track.allowInsecureHttpPlayback === true,
        trustedLocalMediaProxy: track.trustedLocalMediaProxy === true,
        title: typeof track.title === "string" ? track.title : "",
        artist: normalizeArtist(track.artist),
        album: typeof track.album === "string" ? track.album : "",
        artwork: typeof track.artwork === "string" ? track.artwork : null,
        duration: Number(track.duration) || 0,
        autoPlay,
    };
}

function toQueueSnapshotTrack(track: MpvTrack): MpvQueueSnapshotTrack {
    return {
        id: encodeMpvMediaId(keyOf(track)),
        title: typeof track.title === "string" ? track.title : "",
        artist: normalizeArtist(track.artist),
        album: typeof track.album === "string" ? track.album : "",
        artwork: typeof track.artwork === "string" ? track.artwork : null,
    };
}

export class MpvPlayerAdapter implements PlayerAdapter<MpvTrack> {
    readonly name = "mpv" as const;
    readonly remoteControlMode = "native-session" as const;

    private queue: MpvTrack[] = [];
    private desiredIndex = -1;
    private pendingIndex = -1;
    private activeIndex = -1;
    private activeTrack: MpvTrack | null = null;
    private activeMediaId: string | null = null;
    private activeLoadGeneration: number | null = null;
    private activeRendition: PlayerActiveRendition | null = null;
    private nativeRenditionAttempt: PlayerActiveRendition | null = null;
    private hasUsedRendition = false;
    private handledRenditionEnd: number | null = null;
    private pendingRendition: {
        target: PlayerActiveRendition;
        confirm: () => void;
        reject: (error: Error) => void;
        foreignPrepared?: MpvActiveTrackChangedEvent;
        loaded: boolean;
        failed: boolean;
        failure?: Error;
        readyPosition?: number;
        readyProgress?: PlayerAdapterProgress;
        minimumPosition?: number;
    } | null = null;
    private renditionListeners = new Set<(...args: any[]) => void>();
    private videoNetworkBlockedListeners = new Set<(...args: any[]) => void>();
    private queueRevision = 0;
    private loadGenerationSerial = Date.now() * 1000;
    private prepareTokenSerial = Date.now() * 1000;
    private pendingActivation: PendingActivation | null = null;
    private renditionScheduling: Promise<void> = Promise.resolve();
    private recoveringIdentity = false;
    private repeatMode: PlayerAdapterRepeatMode = "off";
    private rate = 1;
    private volume = 1;
    private duckedVolume: number | null = null;
    private duckRatio = 1;
    private currentState: PlayerBackendState = "idle";
    private currentProgress: PlayerAdapterProgress = {
        position: 0,
        duration: 0,
        buffered: 0,
    };
    private suppressNativeEndedStateUntil = 0;
    private playNextQueue: MpvTrack[] = [];
    private upNextQueue: MpvTrack[] = [];
    /**
     * 预备曲目 runway：下标 0 是「即将提升的下一首」，与今天单曲预备语义
     * 完全一致；后面的下标是 prepareNextTracks 批量预备时排队的后续曲目，
     * 由原生在每首成功提升后自动接续追加，不需要 JS 醒着再调用一次。
     * preparedNextTrack getter/setter 是兼容层：读取/清空/整体替换都按
     * 「只有队首一首」的旧语义工作，让本文件里其余~25 处既有调用点不用改。
     */
    private preparedNextRunway: PreparedNextTrack[] = [];

    private get preparedNextTrack(): PreparedNextTrack | null {
        return this.preparedNextRunway[0] ?? null;
    }

    private set preparedNextTrack(value: PreparedNextTrack | null) {
        this.preparedNextRunway = value ? [value] : [];
    }

    private confirmedPromotion: PreparedNextTrack | null = null;
    /** 是否已向原生加载过音轨（决定 play() 是 resume 还是首次加载） */
    private hasLoaded = false;
    /** 等待 URL 解析后再加载的下标（-1 表示无） */
    private pendingLoadIndex = -1;
    private pendingLoadReason: TrackChangeReason = "playStart";
    private pendingLoadAutoPlay = true;
    private pendingLoadPreservePosition: number | undefined = undefined;
    private nativeListenersBound = false;
    private setupPromise: Promise<void> | null = null;
    private androidAutoConnected = false;

    private trackChangedListeners = new Set<(...a: any[]) => void>();
    private playbackStateChangedListeners = new Set<(...a: any[]) => void>();
    private progressListeners = new Set<(...a: any[]) => void>();
    private playbackSeekedListeners = new Set<(...a: any[]) => void>();
    private playbackErrorListeners = new Set<(...a: any[]) => void>();
    private tracksNeedUpdateListeners = new Set<(...a: any[]) => void>();
    private playEndListeners = new Set<(...a: any[]) => void>();
    private temporaryQueueChangedListeners = new Set<(...a: any[]) => void>();
    private androidAutoConnectionChangedListeners = new Set<
        (...a: any[]) => void
    >();
    private queuesChangedListeners = new Set<(...a: any[]) => void>();
    private queueChangedListeners = new Set<(...a: any[]) => void>();
    private libraryBrowseRequestListeners = new Set<(...a: any[]) => void>();
    private remoteListeners: Partial<
        Record<PlayerAdapterEvent, Set<(...a: any[]) => unknown>>
    > = {};

    /**************** setup / configure ****************/

    async setup(config?: PlayerAdapterConfig) {
        if (this.setupPromise) {
            return this.setupPromise;
        }
        this.setupPromise = (async () => {
            if (!NativeMpvPlayer.isAvailable()) {
                throw new Error(
                    "当前版本未检测到 mpv 原生模块。" +
                        "请安装包含 MpvPlayer 原生模块的完整 Android 安装包。",
                );
            }
            this.bindNativeListeners();
            await NativeMpvPlayer.initialize({
                userAgent: config?.userAgent,
                maxCacheSize: config?.maxCacheSize,
                remoteDuckMode: config?.remoteDuckMode,
                remoteDuckVolume: config?.remoteDuckVolume,
                progressIntervalMs: config?.progressUpdateEventInterval,
                showStopAction:
                    config?.notificationCapabilities?.includes("stop") ??
                    config?.capabilities?.includes("stop") ??
                    false,
                equalizer: normalizeEqualizer(config?.equalizer),
                replayGain: normalizeReplayGainMode(config?.replayGain),
            });
            this.androidAutoConnected =
                await NativeMpvPlayer.isAndroidAutoConnected().catch(
                    () => false,
                );
            trace("MpvPlayer.setup done");
        })();
        return this.setupPromise;
    }

    async configure(config?: PlayerAdapterConfig) {
        // mpv 原生模块在 setup 阶段初始化；通知/MediaSession 由原生服务自管理。
        trace("MpvPlayer.configure", {
            showInNotification: config?.showInNotification,
        });
    }

    private bindNativeListeners() {
        if (this.nativeListenersBound) {
            return;
        }
        this.nativeListenersBound = true;

        NativeMpvPlayer.addStateChangedListener(event => {
            if (!this.acceptsRenditionEvent(event)) return;
            const { state } = event;
            const mappedState = mapMpvState(state);
            if (
                mappedState === "ended" &&
                Date.now() < this.suppressNativeEndedStateUntil
            ) {
                return;
            }
            this.emitPlaybackStateChanged(mappedState);
        });

        NativeMpvPlayer.addProgressListener(
            event => {
                if (!this.acceptsRenditionEvent(event)) return;
                const { position, duration, buffered } = event;
                const wasReady = this.currentProgress.ready === true;
                const pending = this.pendingRendition;
                if (pending?.target.kind === "audio" && !pending.failed && event.ready === true && pending.readyPosition === undefined) {
                    pending.readyPosition = position;
                    pending.readyProgress = { position, duration, buffered: Math.max(position, buffered ?? position), ready: true };
                    if (!Number.isFinite(position) || position < (pending.minimumPosition ?? 0) - .25) {
                        pending.reject(new Error("Native audio return started before its saved position"));
                    } else if (pending.loaded) pending.confirm();
                }
                this.currentProgress = {
                    position,
                    duration: this.expectedRendition()?.kind === "mv"
                        ? Math.max(0, duration || 0)
                        : duration || this.currentProgress.duration,
                    buffered: Math.max(position, buffered ?? position),
                    ...(this.hasUsedRendition ? { ready: event.ready === true } : {}),
                };
                if (this.hasUsedRendition && this.activeRendition?.kind === "audio" && event.ready === true && !wasReady) {
                    this.renditionListeners.forEach(listener => listener(this.getActiveRendition()));
                }
                this.progressListeners.forEach(l => l(this.currentProgress));
            },
        );

        NativeMpvPlayer.addActiveTrackChangedListener(event => {
            this.handleNativeActiveTrackChanged(event).catch(error =>
                errorLog("MpvPlayer 激活身份同步失败", error?.message ?? error),
            );
        });

        NativeMpvPlayer.addEndedListener(event => {
            this.handleNativeEnded(event).catch(error =>
                errorLog("MpvPlayer 自动切歌失败", error?.message ?? error),
            );
        });

        NativeMpvPlayer.addErrorListener(event => {
            if (!this.acceptsRenditionEvent(event)) return;
            const { message, code } = event;
            if (code === "E_VIDEO_NETWORK_BLOCKED") {
                const owner = this.expectedRendition();
                if (owner?.kind !== "mv") return;
                this.pendingRendition?.reject(Object.assign(new Error("Video network blocked"), { code }));
                this.preparedNextTrack = null;
                this.confirmedPromotion = null;
                this.currentState = "paused";
                this.videoNetworkBlockedListeners.forEach(listener => listener({ ...owner }));
                return;
            }
            this.pendingRendition?.reject(new Error("MV load failed"));
            this.currentState = "error";
            if (this.hasUsedRendition) {
                this.currentProgress = { ...this.currentProgress, ready: false };
            }
            const error: PlayerAdapterPlaybackError = {
                code: "mpv-playback-error",
                message: message || "mpv playback error",
                backend: this.name,
                nativeCode: event.mpvError ?? code,
                nativeMessage: message,
            };
            errorLog("MpvPlayer 播放出错", message);
            this.playbackErrorListeners.forEach(l => l(error));
        });

        NativeMpvPlayer.addRemoteCommandListener(
            ({ command, position, volume, mediaId, enqueuedAt }) => {
                if (
                    isStaleMpvRemoteCommand({
                        command,
                        enqueuedAt,
                        now: Date.now(),
                    })
                ) {
                    errorLog(
                        "MpvPlayer 丢弃过期远程命令",
                        `${command} enqueuedAt=${enqueuedAt}`,
                    );
                    return;
                }
                this.handleRemoteCommand(
                    command,
                    position,
                    volume,
                    mediaId,
                    enqueuedAt,
                );
            },
        );

        NativeMpvPlayer.addAndroidAutoConnectionChangedListener(
            ({ connected }) => {
                this.androidAutoConnected = Boolean(connected);
                this.androidAutoConnectionChangedListeners.forEach(listener =>
                    listener({ connected: this.androidAutoConnected }),
                );
            },
        );

        NativeMpvPlayer.addBrowseRequestListener(({ parentId, requestId }) => {
            if (typeof parentId !== "string" || !parentId ||
                typeof requestId !== "string" || !requestId) {
                return;
            }
            this.libraryBrowseRequestListeners.forEach(listener => {
                try {
                    listener({ parentId, requestId });
                } catch (error: any) {
                    errorLog(
                        "MpvPlayer Android Auto 列表请求处理失败",
                        error?.message ?? error,
                    );
                }
            });
        });
    }

    async clearWidgetSnapshot() {
        await NativeMpvPlayer.clearWidgetSnapshot();
    }

    async refreshBrowseChildren(parentId: string) {
        await NativeMpvPlayer.refreshBrowseChildren(parentId);
    }

    async provideBrowseChildren(
        parentId: string,
        requestId: string,
        items: PlayerAdapterBrowseItem[],
    ) {
        await NativeMpvPlayer.provideBrowseChildren(parentId, requestId, items);
    }

    /**************** 队列加载与切歌 ****************/

    private nextLoadGeneration() {
        this.loadGenerationSerial += 1;
        return this.loadGenerationSerial;
    }

    private expectedRendition(): PlayerRenditionIdentity | null {
        const pending = this.pendingActivation;
        return pending ? {
            mediaId: pending.mediaId,
            loadGeneration: pending.loadGeneration,
            kind: pending.rendition?.kind ?? "audio",
        } : this.nativeRenditionAttempt ?? this.activeRendition;
    }

    private acceptsRenditionEvent(event: MpvEventIdentity) {
        if (!this.hasUsedRendition) return true;
        const expected = this.expectedRendition();
        return !!expected && event.mediaId === expected.mediaId &&
            event.loadGeneration === expected.loadGeneration &&
            event.renditionKind === expected.kind;
    }

    getActiveRendition(): PlayerActiveRendition | null {
        return this.activeRendition ? { ...this.activeRendition,
            ...(this.hasUsedRendition && this.activeRendition.kind === "audio" ? { ready: this.currentProgress.ready === true } : {}) } : null;
    }

    getRenditionOwner(): PlayerRenditionIdentity | null {
        const owner = this.expectedRendition();
        return owner ? { ...owner } : null;
    }

    getVideoInfo() {
        return NativeMpvPlayer.getVideoInfo();
    }

    async resumeVideo(policy: "unmetered" | "allow-metered") {
        const owner = this.expectedRendition();
        if (!owner || owner.kind !== "mv") throw new Error("Video superseded");
        await NativeMpvPlayer.resumeVideo({ mediaId: owner.mediaId, loadGeneration: owner.loadGeneration, policy });
    }

    async setVideoNetworkPermission(allowed: boolean) {
        await NativeMpvPlayer.setVideoNetworkPermission(allowed);
    }

    cancelRenditionTransition() {
        this.pendingRendition?.reject(Object.assign(new Error("Rendition transition superseded"), { code: "E_RENDITION_SUPERSEDED" }));
    }

    waitForRenditionScheduling() {
        return this.renditionScheduling;
    }

    async replaceRendition(request: PlayerRenditionRequest): Promise<PlayerRenditionReceipt> {
        const expected = this.expectedRendition();
        if (!expected || expected.mediaId !== request.expected.mediaId ||
            expected.loadGeneration !== request.expected.loadGeneration || expected.kind !== request.expected.kind) {
            throw new Error("Stale rendition request");
        }
        const index = this.queue.findIndex(item => keyOf(item) === expected.mediaId);
        if (index < 0 || !isPlayableUrl(request.source.url)) throw new Error("Rendition source unavailable");
        if (request.kind === "mv" && expected.kind === "audio" && (this.pendingActivation ||
            this.activeRendition?.mediaId !== expected.mediaId || this.activeRendition?.loadGeneration !== expected.loadGeneration)) {
            throw new Error("Audio activation has not been confirmed");
        }
        if (request.kind === "mv" && request.position.mode === "preserve-mv" && (
            expected.kind !== "mv" || !request.position.timelineId ||
            this.activeRendition?.timelineId !== request.position.timelineId ||
            request.video.timelineId !== request.position.timelineId
        )) throw new Error("Video timelines do not match");
        if (request.position.mode === "restore-audio" && (
            !Number.isFinite(request.position.positionSeconds) || request.position.positionSeconds < 0
        )) throw new Error("Invalid audio return position");
        const previousNativeAttempt = this.nativeRenditionAttempt;
        this.cancelRenditionTransition();
        const target: PlayerActiveRendition = {
            mediaId: expected.mediaId,
            loadGeneration: this.nextLoadGeneration(),
            kind: request.kind,
            ...(request.kind === "mv" ? {
                videoId: request.video.videoId,
                providerKey: request.video.providerKey,
                qualityId: request.video.qualityId,
                qualityLabel: request.video.qualityLabel,
                timelineId: request.video.timelineId,
            } : {}),
        };
        this.hasUsedRendition = true;
        this.nativeRenditionAttempt = target;
        const activation: PendingActivation = {
            key: target.mediaId, mediaId: target.mediaId, index,
            loadGeneration: target.loadGeneration, queueRevision: this.queueRevision,
            reason: "manual", autoPlay: request.autoPlay, rendition: target,
            startPosition: request.position.mode === "restore-audio" ? request.position.positionSeconds : 0,
        };
        this.pendingActivation = activation;
        let timer: number | undefined;
        let outgoingPosition: number | null = null;
        let rejectedBeforeMutation = false;
        let rolledBack = false;
        let attempt!: NonNullable<MpvPlayerAdapter["pendingRendition"]>;
        const confirmation = new Promise<void>((resolve, reject) => {
            const pending: NonNullable<MpvPlayerAdapter["pendingRendition"]> = { target, confirm: resolve,
                reject: (error: Error) => {
                    pending.failed = true; pending.failure = error; reject(error);
                },
                loaded: false, failed: false,
                minimumPosition: request.position.mode === "restore-audio" ? request.position.positionSeconds : undefined,
            };
            attempt = pending;
            this.pendingRendition = pending;
            timer = BackgroundTimer.setTimeout(() => pending.reject(new Error("Rendition activation timed out")), 15000);
        });
        const track = this.queue[index];
        const payload: MpvLoadPayload = {
            ...toLoadPayload(track, { mediaId: target.mediaId, loadGeneration: target.loadGeneration,
                prepareToken: 0, queueRevision: this.queueRevision }, request.autoPlay),
            url: request.source.url,
            headers: request.source.headers,
            userAgent: request.source.userAgent,
            allowInsecureHttpPlayback: request.source.allowInsecureHttpPlayback === true,
            trustedLocalMediaProxy: request.source.trustedLocalMediaProxy === true,
            renditionKind: request.kind,
            requireRenditionProgress: true,
            ...(request.kind === "mv" ? { videoTimelineId: request.video.timelineId,
                videoIdentity: request.video.providerKey && request.video.videoId ? JSON.stringify([request.video.providerKey, request.video.videoId]) : undefined } : {}),
            positionMode: request.position.mode,
            expectedMediaId: expected.mediaId,
            expectedLoadGeneration: expected.loadGeneration,
            ...(request.kind === "mv" ? { videoNetworkPolicy: request.videoNetworkPolicy, requireForeground: request.requireForeground } : {}),
            // Original audio duration must never become this video's duration.
            duration: request.kind === "mv" ? 0 : Number(track.duration) || 0,
            title: request.kind === "mv" ? `${track.title} · MV` : track.title,
            playbackRate: request.kind === "mv" ? 1 : this.rate,
            ...(request.position.mode === "restore-audio" ? { startPosition: request.position.positionSeconds } : {}),
        };
        // A native receipt can arrive after confirmation was already cancelled.
        // Reconcile that receipt too, but never an owner selected in the meantime.
        const reconcileRejectedAttempt = async (error: any) => {
            let prepared = attempt.foreignPrepared;
            const ownsPending = () => this.pendingActivation === activation &&
                this.pendingRendition?.target === target;
            const ownsCancelled = () => !this.pendingActivation && !this.pendingRendition &&
                this.nativeRenditionAttempt === target &&
                ((this.activeRendition?.mediaId === expected.mediaId && this.activeRendition?.loadGeneration === expected.loadGeneration) ||
                    (previousNativeAttempt?.mediaId === expected.mediaId && previousNativeAttempt?.loadGeneration === expected.loadGeneration));
            const matches = (value: any, owner: { mediaId: string; loadGeneration: number } | undefined) =>
                !!owner && value?.mediaId === owner.mediaId && value?.loadGeneration === owner.loadGeneration;
            if (!ownsPending()) {
                if (!ownsCancelled() || (!matches(error?.userInfo, expected) && !matches(error?.userInfo, prepared))) return;
                const progress = await NativeMpvPlayer.getRenditionProgress().catch(() => null);
                const info = progress ? null : await Promise.resolve().then(() => NativeMpvPlayer.getVideoInfo?.()).catch(() => null);
                const snapshot = progress ?? (info ? { ...info, renditionKind: info.kind } : null);
                if (!ownsCancelled() || !snapshot) return;
                if (matches(snapshot, prepared) && snapshot.renditionKind === "audio") {
                    // This event was validated against our accepted runway when
                    // received. Its closure survives cancellation of confirmation.
                } else if (matches(snapshot, expected) && snapshot.renditionKind === expected.kind) prepared = undefined;
                else return;
            }
            if (this.pendingActivation === activation) this.pendingActivation = null;
            this.nativeRenditionAttempt = previousNativeAttempt;
            if (prepared) await this.handleNativeActiveTrackChanged(prepared);
            // Native enabled the protocol even if admission was rejected. A real,
            // paired clock is required; restoring a boolean or inventing ready is unsafe.
            await this.getProgress();
        };
        try {
            const scheduled = NativeMpvPlayer.loadAndPlay(payload).then(captured => {
                if (this.nativeRenditionAttempt === target) {
                    this.preparedNextTrack = null;
                    this.confirmedPromotion = null;
                }
                outgoingPosition = typeof captured === "number" && Number.isFinite(captured) && captured >= 0 ? captured : null;
                if (this.nativeRenditionAttempt === target) {
                    request.onScheduled?.({ rendition: { ...target }, outgoingPosition });
                }
            }, async error => {
                rejectedBeforeMutation = error?.code === "E_RENDITION_REJECTED";
                rolledBack = error?.code === "E_RENDITION_ROLLED_BACK" &&
                        error?.userInfo?.mediaId === expected.mediaId && error?.userInfo?.loadGeneration === expected.loadGeneration;
                if (rolledBack && Number.isFinite(error.userInfo.outgoingAudioPosition) && error.userInfo.outgoingAudioPosition >= 0) outgoingPosition = error.userInfo.outgoingAudioPosition;
                if (rejectedBeforeMutation || rolledBack) await reconcileRejectedAttempt(error);
                throw error;
            });
            this.renditionScheduling = scheduled.then(() => undefined, () => undefined);
            await Promise.all([scheduled, confirmation]);
            if (attempt.failed) throw attempt.failure ?? new Error("Rendition failed after loading");
            if (this.activeRendition?.loadGeneration !== target.loadGeneration) throw new Error("Rendition transition superseded");
            return { rendition: { ...target }, outgoingPosition,
                readyProgress: this.pendingRendition?.target === target ? this.pendingRendition.readyProgress : undefined };
        } catch (error: any) {
            throw new RenditionTransitionFailure({ ...target }, outgoingPosition, "Rendition activation failed",
                rejectedBeforeMutation, error?.code === "E_RENDITION_SUPERSEDED", rolledBack,
                error?.code === "E_VIDEO_NETWORK_BLOCKED");
        } finally {
            if (timer !== undefined) BackgroundTimer.clearTimeout(timer);
            if (this.pendingRendition?.target === target) this.pendingRendition = null;
            if (this.pendingActivation === activation) this.pendingActivation = null;
        }
    }

    private nextPrepareToken() {
        this.prepareTokenSerial += 1;
        return this.prepareTokenSerial;
    }

    private bumpQueueRevision() {
        this.queueRevision += 1;
        return this.queueRevision;
    }

    async loadQueue(
        tracks: MpvTrack[],
        startIndex = 0,
        options?: PlayerAdapterLoadQueueOptions,
    ) {
        this.bumpQueueRevision();
        this.queue = tracks.slice();
        this.playNextQueue = [];
        this.upNextQueue = [];
        this.preparedNextTrack = null;
        this.confirmedPromotion = null;
        const target = resolveMpvLoadQueueStartIndex(
            this.queue.length,
            startIndex,
        );
        this.desiredIndex = target ?? -1;
        this.pendingIndex = -1;
        this.activeIndex = this.activeMediaId
            ? this.queue.findIndex(item => keyOf(item) === this.activeMediaId)
            : -1;
        if (this.activeIndex >= 0) {
            this.activeTrack = this.queue[this.activeIndex];
        }
        this.pendingActivation = null;
        this.pendingLoadIndex = -1;
        this.pendingLoadPreservePosition = undefined;
        this.emitQueueChanged("update");
        this.emitTemporaryQueueChanged();
        trace("MpvPlayer.loadQueue", {
            count: this.queue.length,
            startIndex: target,
            autoPlay: options?.autoPlay ?? true,
        });
        if (target == null) {
            await NativeMpvPlayer.prepareNext(null).catch(() => undefined);
            await NativeMpvPlayer.stop().catch(() => undefined);
            this.hasLoaded = false;
            this.currentState = "stopped";
            this.currentProgress = { position: 0, duration: 0, buffered: 0 };
            if (this.queue.length > 0) {
                this.playbackErrorListeners.forEach(l =>
                    l({
                        code: "mpv-invalid-start-index",
                        message: `Invalid MPV queue start index: ${startIndex}`,
                        backend: this.name,
                    } as PlayerAdapterPlaybackError),
                );
            }
            return;
        }
        return this.playIndex(target, "playStart", options?.autoPlay ?? true, options?.preservePositionFallback);
    }

    /** 加载并播放指定下标；URL 未就绪时发 tracksNeedUpdate 并挂起 */
    private async playIndex(
        index: number,
        reason: TrackChangeReason,
        autoPlay = true,
        preservePositionFallback?: number,
    ) {
        this.cancelRenditionTransition();
        this.nativeRenditionAttempt = null;
        if (index < 0 || index >= this.queue.length) {
            await this.stop();
            return;
        }
        this.desiredIndex = index;
        this.pendingIndex = index;
        const track = this.queue[index];
        this.preparedNextTrack = null;

        if (!isPlayableUrl(track.url)) {
            // 音源未解析，挂起，等上层通过 updateTrack 回填 URL
            this.pendingLoadIndex = index;
            this.pendingLoadReason = reason;
            this.pendingLoadAutoPlay = autoPlay;
            this.pendingLoadPreservePosition = preservePositionFallback;
            trace("MpvPlayer.playIndex 等待音源解析", { index });
            this.tracksNeedUpdateListeners.forEach(l =>
                l({ tracks: [track], lookahead: 0 }),
            );
            return;
        }

        this.pendingLoadIndex = -1;
        this.pendingLoadPreservePosition = undefined;
        const mediaId = keyOf(track);
        const loadGeneration = this.nextLoadGeneration();
        const activation: PendingActivation = {
            key: mediaId,
            mediaId,
            index,
            loadGeneration,
            queueRevision: this.queueRevision,
            reason,
            autoPlay,
        };
        this.pendingActivation = activation;
        try {
            const payload = toLoadPayload(
                track,
                {
                    mediaId,
                    loadGeneration,
                    prepareToken: 0,
                    queueRevision: this.queueRevision,
                },
                autoPlay,
            );
            if (preservePositionFallback !== undefined) {
                payload.preservePositionFallback = preservePositionFallback;
            }
            if (this.hasUsedRendition) {
                payload.playbackRate = this.rate;
                payload.requireRenditionProgress = true;
            }
            const restoredPosition = await NativeMpvPlayer.loadAndPlay(payload);
            if (this.pendingActivation?.loadGeneration !== loadGeneration && this.activeLoadGeneration !== loadGeneration) return;
            const hasRestoredPosition =
                preservePositionFallback !== undefined &&
                typeof restoredPosition === "number" &&
                Number.isFinite(restoredPosition) && restoredPosition >= 0;
            this.hasLoaded = true;
            if (this.activeLoadGeneration !== loadGeneration) {
                this.currentProgress = { position: hasRestoredPosition ? restoredPosition : 0,
                    duration: Number(track.duration) || 0, buffered: 0 };
            } else if (hasRestoredPosition && this.currentProgress.ready !== true) {
                this.currentProgress = { ...this.currentProgress, position: restoredPosition,
                    buffered: Math.max(this.currentProgress.buffered, restoredPosition) };
            }
            if (hasRestoredPosition) {
                return { restoredPosition };
            }
        } catch (error: any) {
            if (this.pendingActivation?.loadGeneration !== loadGeneration && this.activeLoadGeneration !== loadGeneration) return;
            if (this.pendingActivation?.loadGeneration === loadGeneration) {
                this.pendingActivation = null;
                this.pendingIndex = -1;
                this.desiredIndex = this.activeIndex;
            }
            errorLog("MpvPlayer.loadAndPlay 失败", error?.message ?? error);
            this.playbackErrorListeners.forEach(l =>
                l({
                    code: "mpv-load-failed",
                    message: error?.message ?? "mpv load failed",
                    backend: this.name,
                } as PlayerAdapterPlaybackError),
            );
            if (preservePositionFallback !== undefined) {
                throw error;
            }
        }
    }

    /**
     * 把某个候选下一首解析成「队列里最新的那份数据 + 是否有可播放 URL + 队列
     * 下标」，不做相邻性判断、不产生任何副作用。prepareNextTrack（单曲）和
     * prepareNextTracks（批量）共用这一步，避免两条路径的解析逻辑跑偏。
     */
    private resolveNextCandidate(track: MpvTrack) {
        const key = keyOf(track);
        const queueTrack =
            this.queue.find(item => keyOf(item) === key) ?? track;
        const resolvedTrack = isPlayableUrl(queueTrack.url)
            ? queueTrack
            : track;
        const nativePrepared = isPlayableUrl(resolvedTrack.url);
        const index = this.indexOfRef(resolvedTrack);
        return { key, resolvedTrack, nativePrepared, index };
    }

    async prepareNextTrack(track?: MpvTrack | null) {
        if (!track) {
            this.preparedNextTrack = null;
            this.nextPrepareToken();
            await NativeMpvPlayer.prepareNext({
                skipReason: "no-next-track",
                queueRevision: this.queueRevision,
                sourceMediaId: this.activeMediaId ?? undefined,
                sourceLoadGeneration: this.activeLoadGeneration ?? undefined,
            }).catch(() => undefined);
            return;
        }

        const { key, resolvedTrack, nativePrepared, index } =
            this.resolveNextCandidate(track);
        const canPrepare =
            nativePrepared &&
            this.repeatMode !== "track" &&
            this.playNextQueue.length === 0 &&
            this.upNextQueue.length === 0 &&
            this.activeIndex >= 0 &&
            index === this.activeIndex + 1;

        const existingPrepared = this.preparedNextTrack;
        if (
            canPrepare &&
            existingPrepared &&
            existingPrepared.mediaId === key &&
            existingPrepared.sourceMediaId === this.activeMediaId &&
            existingPrepared.sourceLoadGeneration === this.activeLoadGeneration &&
            existingPrepared.index === index &&
            existingPrepared.queueRevision === this.queueRevision &&
            existingPrepared.track.url === resolvedTrack.url
        ) {
            // TrackPlayer 会在封面补齐、音源预解析等多个时机重复同步同一首
            // prepared next。重复 remove/append 会使已经在原生切换中的 token
            // 失效，最终出现“声音已到 B，UI 仍是 A”。相同身份应保持幂等。
            this.preparedNextTrack = {
                ...existingPrepared,
                track: resolvedTrack,
            };
            return;
        }

        const prepareToken = this.nextPrepareToken();
        const loadGeneration = this.nextLoadGeneration();
        this.preparedNextTrack = {
            key,
            track: resolvedTrack,
            nativePrepared: canPrepare,
            index,
            sourceMediaId: this.activeMediaId,
            sourceLoadGeneration: this.activeLoadGeneration,
            mediaId: key,
            loadGeneration,
            prepareToken,
            queueRevision: this.queueRevision,
        };

        if (!canPrepare) {
            this.preparedNextTrack = null;
            // 把「为什么没能预载」带给原生，让 runway 被清空这件事在 release
            // logcat 里留痕。index / activeIndex 不相邻是队列身份错位的签名
            // （同一首歌在队列里出现多次时，JS 侧索引与 adapter 侧索引方向相反）。
            const skipReason = !nativePrepared
                ? "unresolved-url"
                : this.repeatMode === "track"
                    ? "repeat-track"
                    : this.playNextQueue.length > 0
                        ? "play-next-queue"
                        : this.upNextQueue.length > 0
                            ? "up-next-queue"
                            : this.activeIndex < 0
                                ? "no-active-index"
                                : "index-not-adjacent";
            await NativeMpvPlayer.prepareNext({
                skipReason,
                mediaId: key,
                index,
                activeIndex: this.activeIndex,
                queueRevision: this.queueRevision,
            }).catch(() => undefined);
            return;
        }

        try {
            await NativeMpvPlayer.prepareNext(
                { ...toLoadPayload(resolvedTrack, {
                    mediaId: key,
                    loadGeneration,
                    prepareToken,
                    queueRevision: this.queueRevision,
                }), sourceMediaId: this.activeMediaId ?? undefined,
                sourceLoadGeneration: this.activeLoadGeneration ?? undefined,
                ...(this.hasUsedRendition ? { requireRenditionProgress: true } : {}) },
            );
        } catch (error) {
            if (this.preparedNextTrack?.prepareToken === prepareToken) {
                this.preparedNextTrack = null;
            }
            throw error;
        }
    }

    /**
     * 批量预备：第一首的可预备判定与 prepareNextTrack 完全一致（同一个
     * resolveNextCandidate + 同一套 canPrepare 条件）；一旦它判定不可预备，
     * 批量预备就没有意义，直接退化成单曲路径（连同它的诊断日志一起复用）。
     * 后续曲目必须与前一首在队列里连续相邻、且 URL 已解析，一旦断档就停止
     * 往后收集——mpv 只能按 playlist 顺序播放，断档之后的曲目原生够不着。
     *
     * 注意：这里只会调用一次原生方法（prepareNext 或 prepareNextBatch 二选
     * 一），不会先单独 prepare 队首再整体重发一遍——那样会对同一首歌重复
     * remove/append，正是单曲路径里那条幂等注释专门要避免的事。
     */
    async prepareNextTracks(tracks: ReadonlyArray<MpvTrack | null | undefined>) {
        const [first, ...rest] = tracks;
        if (!first) {
            await this.prepareNextTrack(null);
            return;
        }

        const firstCandidate = this.resolveNextCandidate(first);
        const canPrepareFirst =
            firstCandidate.nativePrepared &&
            this.repeatMode !== "track" &&
            this.playNextQueue.length === 0 &&
            this.upNextQueue.length === 0 &&
            this.activeIndex >= 0 &&
            firstCandidate.index === this.activeIndex + 1;

        if (!canPrepareFirst) {
            await this.prepareNextTrack(first);
            return;
        }

        const candidates = [
            {
                key: firstCandidate.key,
                resolvedTrack: firstCandidate.resolvedTrack,
                index: firstCandidate.index,
            },
        ];
        let previousIndex = firstCandidate.index;
        for (const candidate of rest) {
            if (!candidate) {
                break;
            }
            const resolved = this.resolveNextCandidate(candidate);
            if (!resolved.nativePrepared || resolved.index !== previousIndex + 1) {
                break;
            }
            candidates.push({
                key: resolved.key,
                resolvedTrack: resolved.resolvedTrack,
                index: resolved.index,
            });
            previousIndex = resolved.index;
        }

        if (candidates.length === 1) {
            // 没有能接续的后续曲目，走单曲路径即可（含它自己的幂等检查）。
            await this.prepareNextTrack(first);
            return;
        }

        // 幂等短路：新算出的 runway 与现有的完全一致（身份、顺序、URL、
        // queueRevision 都没变）时不重新 remove/append，避免正在原生切换中
        // 的 token 失效——这是单曲路径那条幂等分支在批量场景下的等价物。
        const existingRunway = this.preparedNextRunway;
        const sameAsExisting =
            existingRunway.length === candidates.length &&
            existingRunway[0]?.sourceMediaId === this.activeMediaId &&
            existingRunway[0]?.sourceLoadGeneration === this.activeLoadGeneration &&
            existingRunway.every(
                (entry, i) =>
                    entry.mediaId === candidates[i].key &&
                    entry.index === candidates[i].index &&
                    entry.queueRevision === this.queueRevision &&
                    entry.track.url === candidates[i].resolvedTrack.url,
            );
        if (sameAsExisting) {
            this.preparedNextRunway = existingRunway.map((entry, i) => ({
                ...entry,
                track: candidates[i].resolvedTrack,
            }));
            return;
        }

        const runway: PreparedNextTrack[] = candidates.map((candidate, i) => ({
            key: candidate.key,
            track: candidate.resolvedTrack,
            nativePrepared: true,
            index: candidate.index,
            // 链式接续：这一条被提升之前，实际会成为"当前曲目"的必然是它在
            // runway 里的前一条，不是批量预备发生时的 activeMediaId。
            sourceMediaId: i === 0 ? this.activeMediaId : candidates[i - 1].key,
            sourceLoadGeneration: null,
            mediaId: candidate.key,
            loadGeneration: this.nextLoadGeneration(),
            prepareToken: this.nextPrepareToken(),
            queueRevision: this.queueRevision,
        }));
        runway.forEach((entry, i) => {
            entry.sourceLoadGeneration = i === 0 ? this.activeLoadGeneration : runway[i - 1].loadGeneration;
        });

        this.preparedNextRunway = runway;
        try {
            await NativeMpvPlayer.prepareNextBatch(
                runway.map(entry =>
                    ({ ...toLoadPayload(entry.track, {
                        mediaId: entry.mediaId,
                        loadGeneration: entry.loadGeneration,
                        prepareToken: entry.prepareToken,
                        queueRevision: entry.queueRevision,
                    }), sourceMediaId: entry.sourceMediaId ?? undefined,
                    sourceLoadGeneration: entry.sourceLoadGeneration ?? undefined,
                    ...(this.hasUsedRendition ? { requireRenditionProgress: true } : {}) }),
                ),
            );
        } catch (error) {
            // 批量调用失败：这次调用还没有任何一首真正进过原生 prepareNext，
            // 整条 runway 都不可信，清空后交给下次 replenish 重建。
            this.preparedNextRunway = [];
            throw error;
        }
    }

    private getQueueInfoSnapshot() {
        return {
            id: MPV_QUEUE_ID,
            name: MPV_QUEUE_NAME,
            tracks: this.queue.slice(),
        };
    }

    private emitQueueChanged(
        operation?: "add" | "remove" | "clear" | "update",
    ) {
        const queue = this.getQueueInfoSnapshot();
        const queuesPayload = {
            queues: [queue],
            operation,
        };
        const queuePayload = {
            queueId: MPV_QUEUE_ID,
            queue,
            operation,
        };
        this.queuesChangedListeners.forEach(l => l(queuesPayload));
        this.queueChangedListeners.forEach(l => l(queuePayload));
        this.syncNativeQueueSnapshot();
    }

    private syncNativeQueueSnapshot() {
        try {
            NativeMpvPlayer.updateQueueSnapshot({
                currentIndex: this.activeIndex,
                tracks: this.queue.map(toQueueSnapshotTrack),
            }).catch(() => undefined);
        } catch {
            // Native module may be temporarily unavailable while backend setup is recovering.
        }
    }

    private emitTemporaryQueueChanged() {
        const payload = {
            playNextQueue: this.playNextQueue.slice(),
            upNextQueue: this.upNextQueue.slice(),
        };
        this.temporaryQueueChangedListeners.forEach(l => l(payload));
    }

    private async clearPreparedNextTrack() {
        this.preparedNextTrack = null;
        this.nextPrepareToken();
        if (!this.hasUsedRendition) {
            await NativeMpvPlayer.prepareNext(null).catch(() => undefined);
            return;
        }
        await NativeMpvPlayer.prepareNext({ skipReason: "clear-current-runway",
            sourceMediaId: this.activeMediaId ?? undefined,
            sourceLoadGeneration: this.activeLoadGeneration ?? undefined,
            queueRevision: this.queueRevision,
        }).catch(() => undefined);
    }

    private emitTrackChanged(
        track: MpvTrack,
        index: number,
        reason: TrackChangeReason,
    ) {
        const payload = {
            track,
            index,
            reason,
            activationGeneration: this.activeLoadGeneration,
            queueRevision: this.queueRevision,
            mediaId: this.activeMediaId,
        };
        trace("MpvPlayer.trackChanged", {
            index,
            reason,
            musicId: track.id,
            platform: track.platform,
        });
        this.trackChangedListeners.forEach(l => l(payload));
        this.syncNativeQueueSnapshot();
    }

    private emitPlaybackStateChanged(state: PlayerBackendState) {
        this.currentState = state;
        this.playbackStateChangedListeners.forEach(l => l(this.currentState));
    }

    private matchesPreparedIdentity(event: {
        mediaId?: string;
        loadGeneration?: number;
        prepareToken?: number;
        queueRevision?: number;
    }, prepared = this.preparedNextTrack) {
        return !!(
            prepared &&
            event.mediaId === prepared.mediaId &&
            event.loadGeneration === prepared.loadGeneration &&
            event.prepareToken === prepared.prepareToken &&
            event.queueRevision === prepared.queueRevision
        );
    }

    private commitActiveTrack(
        index: number,
        mediaId: string,
        loadGeneration: number,
        reason: TrackChangeReason,
    ) {
        const track = this.queue[index];
        if (!track || keyOf(track) !== mediaId) {
            return false;
        }
        const alreadyCommitted =
            this.activeMediaId === mediaId &&
            this.activeLoadGeneration === loadGeneration;
        this.activeIndex = index;
        this.activeTrack = track;
        this.desiredIndex = index;
        this.pendingIndex = -1;
        this.pendingLoadIndex = -1;
        this.pendingActivation = null;
        this.activeMediaId = mediaId;
        this.activeLoadGeneration = loadGeneration;
        const wasVideo = this.activeRendition?.kind === "mv";
        this.activeRendition = { kind: "audio", mediaId, loadGeneration };
        this.nativeRenditionAttempt = null;
        this.hasLoaded = true;
        this.currentProgress = {
            position: 0,
            duration: Number(track.duration) || 0,
            buffered: 0,
        };
        this.publishMetadata(track);
        if (!alreadyCommitted) {
            this.emitTrackChanged(track, index, reason);
        }
        if (wasVideo) this.renditionListeners.forEach(listener => listener(this.getActiveRendition()));
        return true;
    }

    private async recoverFromIdentityMismatch(
        source: string,
        nativeMediaId?: string,
    ) {
        if (this.recoveringIdentity) {
            return;
        }
        this.recoveringIdentity = true;
        try {
            trace(
                "MpvPlayer identity mismatch",
                {
                    source,
                    queueRevision: this.queueRevision,
                    desiredIndex: this.desiredIndex,
                    pendingIndex: this.pendingIndex,
                    activeIndex: this.activeIndex,
                    activeMediaId: this.activeMediaId,
                    nativeMediaId,
                    pendingGeneration: this.pendingActivation?.loadGeneration,
                    preparedToken: this.preparedNextTrack?.prepareToken,
                },
                "error",
            );
            await this.clearPreparedNextTrack();
            await NativeMpvPlayer.stop().catch(() => undefined);
            this.hasLoaded = false;
            this.activeIndex = -1;
            this.activeTrack = null;
            this.activeMediaId = null;
            this.activeLoadGeneration = null;
            if (isValidMpvQueueIndex(this.desiredIndex, this.queue.length)) {
                await this.playIndex(this.desiredIndex, "manual");
            }
        } finally {
            this.recoveringIdentity = false;
        }
    }

    private async handleNativeActiveTrackChanged(
        event: MpvActiveTrackChangedEvent,
    ) {
        const pendingRendition = this.pendingRendition;
        const pending = this.pendingActivation;
        if (event.source === "loaded" && pending?.rendition && pendingRendition &&
            event.mediaId === pending.mediaId && event.loadGeneration === pending.loadGeneration &&
            event.queueRevision === pending.queueRevision && event.renditionKind === pending.rendition.kind) {
            const index = this.queue.findIndex(track => keyOf(track) === event.mediaId);
            if (index < 0) {
                pendingRendition.reject(new Error("Logical song no longer queued"));
                return;
            }
            this.activeIndex = index;
            this.desiredIndex = index;
            this.pendingIndex = -1;
            this.activeTrack = this.queue[index];
            this.activeMediaId = event.mediaId;
            this.activeLoadGeneration = event.loadGeneration;
            this.activeRendition = { ...pending.rendition };
            this.pendingActivation = null;
            this.hasLoaded = true;
            pendingRendition.loaded = true;
            this.renditionListeners.forEach(listener => listener(this.getActiveRendition()));
            if (pending.rendition.kind === "mv" || (pendingRendition.readyPosition !== undefined && !pendingRendition.failed)) {
                pendingRendition.confirm();
            }
            return;
        }
        if (pending?.rendition && pendingRendition) {
            // Native can promote the original prepared audio before rejecting
            // our preflight. Keep that confirmation until the receipt decides
            // ownership; a rejected MV request must not stop the genuine song.
            if (event.source === "prepared" && this.preparedNextRunway.some(entry => this.matchesPreparedIdentity(event, entry))) {
                pendingRendition.foreignPrepared = event;
            }
            return;
        }
        const accepted = this.nativeRenditionAttempt;
        if (!pending && event.source === "loaded" && accepted && event.mediaId === accepted.mediaId &&
            event.loadGeneration === accepted.loadGeneration && event.renditionKind === accepted.kind) {
            const index = this.queue.findIndex(track => keyOf(track) === event.mediaId);
            if (index < 0) return;
            this.activeIndex = index;
            this.activeTrack = this.queue[index];
            this.activeMediaId = event.mediaId;
            this.activeLoadGeneration = event.loadGeneration;
            this.activeRendition = { ...accepted };
            this.hasLoaded = true;
            this.renditionListeners.forEach(listener => listener(this.getActiveRendition()));
            return;
        }
        if (this.hasUsedRendition && !pending && event.source === "loaded" &&
            event.loadGeneration !== this.activeLoadGeneration) return;
        if (this.hasUsedRendition && (
            (this.pendingActivation && event.loadGeneration !== this.pendingActivation.loadGeneration && event.source === "loaded") ||
            (this.activeLoadGeneration != null && event.loadGeneration < this.activeLoadGeneration)
        )) return;
        if (event.source === "prepared") {
            // 批量预备时，队首之后还可能排着后续曲目；原生每提升一首就发一次
            // 这个事件，不一定总是命中当前队首（正常顺序推进时会是），所以在
            // 整条 runway 里按身份查找，只摘除命中的那一条，其余留给它们自己
            // 之后的提升事件处理。
            const matchedIndex = this.preparedNextRunway.findIndex(entry =>
                this.matchesPreparedIdentity(event, entry),
            );
            if (matchedIndex >= 0) {
                const [prepared] = this.preparedNextRunway.splice(matchedIndex, 1);
                this.confirmedPromotion = prepared;
                this.commitActiveTrack(
                    prepared.index,
                    prepared.mediaId,
                    prepared.loadGeneration,
                    "end",
                );
                return;
            }
        }

        const pendingAudio = this.pendingActivation;
        if (
            event.source === "loaded" &&
            pendingAudio && !pendingAudio.rendition &&
            event.mediaId === pendingAudio.mediaId &&
            event.loadGeneration === pendingAudio.loadGeneration &&
            event.queueRevision === pendingAudio.queueRevision
        ) {
            this.commitActiveTrack(
                this.queue.findIndex(track => keyOf(track) === pendingAudio.mediaId),
                pendingAudio.mediaId,
                pendingAudio.loadGeneration,
                pendingAudio.reason,
            );
            return;
        }

        if (
            event.mediaId === this.activeMediaId &&
            event.loadGeneration === this.activeLoadGeneration
        ) {
            return;
        }
        await this.recoverFromIdentityMismatch(
            `active-${event.source}`,
            event.mediaId,
        );
    }

    /** 自然结束只确认原生 prepared promotion；其余下一首由 TrackPlayer 决定。 */
    private async handleNativeEnded(event: MpvEndedEvent) {
        if (event.reason !== undefined && event.reason !== "end") {
            if (event.reason === "error" && this.acceptsRenditionEvent({ mediaId: event.endedMediaId,
                loadGeneration: event.endedLoadGeneration, renditionKind: event.endedRenditionKind })) {
                this.pendingRendition?.reject(new Error("Native file failed"));
                if (this.hasUsedRendition) {
                    this.currentProgress = { ...this.currentProgress, ready: false };
                }
                this.playbackErrorListeners.forEach(listener => listener({ backend: this.name,
                    code: "mpv-file-error", message: "Native file failed" }));
            }
            return;
        }
        if (this.hasUsedRendition && event.endedLoadGeneration !== this.activeLoadGeneration &&
            event.endedLoadGeneration !== this.confirmedPromotion?.sourceLoadGeneration) return;
        if (this.hasUsedRendition && event.endedLoadGeneration != null) {
            if (this.handledRenditionEnd === event.endedLoadGeneration) return;
            this.handledRenditionEnd = event.endedLoadGeneration;
        }
        this.suppressNativeEndedStateUntil = Date.now() + 3000;
        const endedMediaId = event.endedMediaId;
        const promoted = this.confirmedPromotion ?? this.preparedNextTrack;
        const acceptedPromotion =
            Boolean(event.autoAdvanced) &&
            this.matchesPreparedIdentity({
                mediaId: event.promotedMediaId,
                loadGeneration: event.loadGeneration,
                prepareToken: event.prepareToken,
                queueRevision: event.queueRevision,
            }, promoted);
        const expectedEndedMediaId = acceptedPromotion
            ? promoted?.sourceMediaId
            : this.activeMediaId;
        if (
            endedMediaId &&
            expectedEndedMediaId &&
            endedMediaId !== expectedEndedMediaId
        ) {
            await this.recoverFromIdentityMismatch("ended", endedMediaId);
            return;
        }
        if (acceptedPromotion) {
            const prepared = promoted!;
            this.commitActiveTrack(
                prepared.index,
                prepared.mediaId,
                prepared.loadGeneration,
                "end",
            );
            if (this.preparedNextTrack?.prepareToken === prepared.prepareToken) {
                this.preparedNextTrack = null;
            }
            this.confirmedPromotion = null;
        } else if (event.autoAdvanced) {
            this.confirmedPromotion = null;
            await this.recoverFromIdentityMismatch(
                "prepared-promotion",
                event.promotedMediaId,
            );
            return;
        } else {
            this.confirmedPromotion = null;
            this.preparedNextTrack = null;
            this.suppressNativeEndedStateUntil = 0;
            if (this.hasUsedRendition) {
                this.currentProgress = { ...this.currentProgress, ready: false };
            }
            this.emitPlaybackStateChanged("ended");
        }

        this.playEndListeners.forEach(l =>
            l({
                reason: "end",
                index: this.activeIndex,
                trackId: this.queue[this.activeIndex]?.id,
                endedMediaId,
                promotedMediaId: acceptedPromotion
                    ? event.promotedMediaId
                    : undefined,
                autoAdvanced: acceptedPromotion,
                activationGeneration: event.loadGeneration,
                queueRevision: event.queueRevision,
                endedRenditionKind: event.endedRenditionKind,
            }),
        );
    }

    private isAtTrackEnd(progress = this.currentProgress) {
        const position = Number(progress.position);
        const duration = Number(progress.duration);
        return (
            Number.isFinite(position) &&
            Number.isFinite(duration) &&
            duration > 0 &&
            position >= Math.max(0, duration - END_POSITION_EPSILON_SECONDS)
        );
    }

    private async finishCurrentTrackFromEndSeek() {
        await NativeMpvPlayer.pause().catch(() => undefined);
        await this.handleNativeEnded({ reason: "end", autoAdvanced: false,
            endedMediaId: this.activeMediaId ?? undefined,
            endedLoadGeneration: this.activeLoadGeneration ?? undefined,
            endedRenditionKind: this.activeRendition?.kind });
    }

    private shiftTemporaryNextTrack() {
        const next = this.playNextQueue.shift() ?? this.upNextQueue.shift();
        if (next) {
            this.emitTemporaryQueueChanged();
        }
        return next;
    }

    private async playResolvedTemporaryTrack(
        track: MpvTrack,
        reason: TrackChangeReason,
    ) {
        const existingIndex = this.indexOfRef(track);
        if (existingIndex >= 0) {
            await this.playIndex(existingIndex, reason);
            return;
        }
        const insertIndex =
            this.desiredIndex >= 0
                ? Math.min(this.desiredIndex + 1, this.queue.length)
                : this.queue.length;
        this.bumpQueueRevision();
        await this.clearPreparedNextTrack();
        this.queue.splice(insertIndex, 0, track);
        this.activeIndex = this.activeMediaId
            ? this.queue.findIndex(item => keyOf(item) === this.activeMediaId)
            : -1;
        this.emitQueueChanged("add");
        await this.playIndex(insertIndex, reason);
    }

    /** 计算下一首下标；wrapForManual=true 时手动切歌在末尾回绕 */
    private computeNextIndex(wrapForManual: boolean): number | null {
        return computeMpvNextIndex(
            {
                currentIndex: this.desiredIndex,
                queueLength: this.queue.length,
                repeatMode: this.repeatMode,
            },
            wrapForManual,
        );
    }

    /**************** 基础控制 ****************/

    async play() {
        const owner = this.expectedRendition();
        if (owner?.kind === "mv") {
            const info = await Promise.resolve().then(() => NativeMpvPlayer.getVideoInfo?.()).catch(() => null);
            const current = this.expectedRendition();
            if (!info || current?.mediaId !== owner.mediaId || current.loadGeneration !== owner.loadGeneration ||
                info.mediaId !== owner.mediaId || info.loadGeneration !== owner.loadGeneration ||
                info.suspended || info.failed || info.completed) return;
            await NativeMpvPlayer.resume();
            return;
        }
        if (this.pendingActivation) {
            // 装载还没完成。按自动播放装载、原生也还在缓冲的，装好会自己出声，不用
            // 再发。按暂停装载的，或者装载途中被暂停、被系统打断过的，原生已经撤销
            // 了装好后的自动取消暂停（并报了 paused），只看当初的 autoPlay 会把恢复
            // 请求吞掉：歌装好了也一直停着
            const startsByItself =
                this.pendingActivation.autoPlay &&
                (this.currentState === "buffering" ||
                    this.currentState === "playing");
            if (!startsByItself) {
                await NativeMpvPlayer.resume();
            }
            return;
        }
        const progress = this.hasLoaded
            ? await this.getProgress()
            : this.currentProgress;
        const action = resolveMpvPlayAction({
            hasLoaded: this.hasLoaded,
            currentState: this.currentState,
            currentIndex: this.desiredIndex,
            queueLength: this.queue.length,
            isAtTrackEnd: this.isAtTrackEnd(progress),
        });

        switch (action) {
        case "finish-ended":
            await this.finishCurrentTrackFromEndSeek();
            break;
        case "reload-current":
            await this.playIndex(this.desiredIndex, "playStart");
            break;
        case "resume":
            try {
                await NativeMpvPlayer.resume();
            } catch (error: any) {
                if (error?.code !== "E_MPV_RELOAD_REQUIRED") throw error;
                const current = this.expectedRendition();
                if (!this.pendingActivation && owner?.kind === "audio" &&
                    current?.mediaId === owner.mediaId && current.loadGeneration === owner.loadGeneration) {
                    await this.playIndex(this.desiredIndex, "playStart");
                }
            }
            break;
        case "none":
            break;
        }
    }

    async pause() {
        await NativeMpvPlayer.pause();
    }

    async claimPlayback() {
        await NativeMpvPlayer.claimPlayback();
    }

    async holdPlayback() {
        await NativeMpvPlayer.holdPlayback();
    }

    async stop() {
        this.cancelRenditionTransition();
        await NativeMpvPlayer.stop().catch(() => undefined);
        const hadRendition = this.activeRendition !== null;
        this.hasLoaded = false;
        this.preparedNextTrack = null;
        this.confirmedPromotion = null;
        this.pendingActivation = null;
        this.pendingLoadIndex = -1;
        this.pendingLoadPreservePosition = undefined;
        this.pendingIndex = -1;
        this.activeIndex = -1;
        this.activeTrack = null;
        this.activeMediaId = null;
        this.activeLoadGeneration = null;
        this.activeRendition = null;
        this.nativeRenditionAttempt = null;
        this.currentProgress = {
            ...this.currentProgress,
            position: 0,
            buffered: 0,
        };
        if (hadRendition) {
            this.renditionListeners.forEach(listener =>
                listener(this.getActiveRendition()),
            );
        }
        this.emitPlaybackStateChanged("stopped");
    }

    async reset() {
        this.cancelRenditionTransition();
        await NativeMpvPlayer.stop().catch(() => undefined);
        const hadRendition = this.activeRendition !== null;
        this.queue = [];
        this.bumpQueueRevision();
        this.desiredIndex = -1;
        this.pendingIndex = -1;
        this.activeIndex = -1;
        this.activeTrack = null;
        this.activeMediaId = null;
        this.activeLoadGeneration = null;
        this.activeRendition = null;
        this.nativeRenditionAttempt = null;
        this.pendingActivation = null;
        this.pendingLoadIndex = -1;
        this.pendingLoadPreservePosition = undefined;
        this.hasLoaded = false;
        this.playNextQueue = [];
        this.upNextQueue = [];
        this.preparedNextTrack = null;
        this.confirmedPromotion = null;
        this.currentProgress = { position: 0, duration: 0, buffered: 0 };
        if (hadRendition) {
            this.renditionListeners.forEach(listener =>
                listener(this.getActiveRendition()),
            );
        }
        this.emitPlaybackStateChanged("idle");
        this.emitQueueChanged("clear");
        this.emitTemporaryQueueChanged();
    }

    async skipToNext() {
        const temporaryNext = this.shiftTemporaryNextTrack();
        if (temporaryNext) {
            await this.playResolvedTemporaryTrack(temporaryNext, "manual");
            return;
        }
        const nextIndex = this.computeNextIndex(true);
        if (nextIndex == null) {
            return;
        }
        await this.playIndex(nextIndex, "manual");
    }

    async consumeTemporaryNextTrack() {
        const temporaryNext = this.shiftTemporaryNextTrack();
        if (!temporaryNext) {
            return false;
        }
        await this.playResolvedTemporaryTrack(temporaryNext, "end");
        return true;
    }

    async skipToPrevious() {
        const previousIndex = computeMpvPreviousIndex({
            currentIndex: this.desiredIndex,
            queueLength: this.queue.length,
            repeatMode: this.repeatMode,
        });
        if (previousIndex == null) {
            return;
        }
        await this.playIndex(previousIndex, "manual");
    }

    async skipToIndex(index: number, options?: { autoPlay?: boolean }) {
        if (index < 0 || index >= this.queue.length) {
            return false;
        }
        await this.playIndex(index, "manual", options?.autoPlay ?? true);
        return true;
    }

    async restoreActiveTrack(options?: {autoPlay?: boolean}) {
        const activeIndex = this.activeIndex;
        const activeTrack = this.activeTrack;
        if (
            !activeTrack ||
            !isValidMpvQueueIndex(activeIndex, this.queue.length) ||
            keyOf(this.queue[activeIndex]) !== keyOf(activeTrack) ||
            !isPlayableUrl(activeTrack.url)
        ) {
            return false;
        }

        const autoPlay = options?.autoPlay ?? this.currentState === "playing";
        const alreadyAligned =
            !this.pendingActivation &&
            this.pendingIndex < 0 &&
            this.pendingLoadIndex < 0 &&
            this.desiredIndex === activeIndex;
        if (alreadyAligned) {
            if (autoPlay) {
                await this.play();
            } else {
                await this.pause();
            }
            return true;
        }

        await this.clearPreparedNextTrack();
        this.confirmedPromotion = null;
        this.pendingActivation = null;
        this.pendingIndex = -1;
        this.pendingLoadIndex = -1;
        await this.playIndex(
            activeIndex,
            "manual",
            autoPlay,
        );
        let restoreGeneration = (
            this.pendingActivation as PendingActivation | null
        )?.loadGeneration;
        if (!restoreGeneration) {
            return (
                this.activeMediaId === keyOf(activeTrack) &&
                this.activeIndex === activeIndex
            );
        }
        const minimumRestoreGeneration = restoreGeneration;
        const deadline = Date.now() + 2600;
        while (Date.now() <= deadline) {
            if (
                typeof this.activeLoadGeneration === "number" &&
                this.activeLoadGeneration >= minimumRestoreGeneration &&
                this.activeMediaId === keyOf(activeTrack) &&
                this.activeIndex === activeIndex
            ) {
                return true;
            }
            const pendingActivation = this.pendingActivation as
                | PendingActivation
                | null;
            if (pendingActivation) {
                if (
                    pendingActivation.mediaId !== keyOf(activeTrack) ||
                    pendingActivation.index !== activeIndex
                ) {
                    return false;
                }
                restoreGeneration = pendingActivation.loadGeneration;
            }
            // 回滚、恢复常在 App 后台（通知栏切歌）时发生，RN 的普通定时器在后台
            // 停摆，要用后台也走的定时器
            await delay(32);
        }
        return false;
    }

    async seekTo(position: number) {
        await NativeMpvPlayer.seekTo(position);
        this.currentProgress = {
            ...this.currentProgress,
            position,
            buffered: Math.max(position, this.currentProgress.buffered),
        };
        const payload: PlayerAdapterSeekedEvent = {
            position,
            duration: this.currentProgress.duration,
        };
        this.playbackSeekedListeners.forEach(l => l(payload));
        if (this.currentState === "playing" && this.isAtTrackEnd()) {
            await this.finishCurrentTrackFromEndSeek();
        }
    }

    /**************** 状态查询 ****************/

    async getProgress() {
        const generation = this.expectedRendition()?.loadGeneration;
        const pending = this.pendingActivation;
        try {
            if (this.hasUsedRendition) {
                const progress = await NativeMpvPlayer.getRenditionProgress();
                if (pending !== this.pendingActivation || generation !== this.expectedRendition()?.loadGeneration) return this.currentProgress;
                if (progress && this.acceptsRenditionEvent(progress)) {
                    const wasReady = this.currentProgress.ready === true;
                    this.currentProgress = { position: progress.position, duration: progress.duration, buffered: progress.buffered, ready: progress.ready === true };
                    if (this.activeRendition?.kind === "audio" && progress.ready === true && !wasReady) {
                        this.renditionListeners.forEach(listener => listener(this.getActiveRendition()));
                    }
                }
                return this.currentProgress;
            }
            const [position, duration] = await Promise.all([
                NativeMpvPlayer.getPosition(),
                NativeMpvPlayer.getDuration(),
            ]);
            if (pending !== this.pendingActivation || generation !== this.expectedRendition()?.loadGeneration) return this.currentProgress;
            this.currentProgress = {
                position,
                duration: duration || this.currentProgress.duration,
                buffered: Math.max(position, this.currentProgress.buffered),
            };
        } catch {
            // 退回到最近一次进度回调缓存
        }
        return this.currentProgress;
    }

    async getState() {
        return this.currentState;
    }

    async getActiveTrack() {
        return this.activeTrack;
    }

    async getActiveTrackIndex() {
        return isValidMpvQueueIndex(this.activeIndex, this.queue.length)
            ? this.activeIndex
            : null;
    }

    async getPlaybackDiagnostics() {
        return {
            // 淡入淡出直接改这个音量。「切歌后没声音」这类故障单看队列状态
            // 完全看不出来，必须把它暴露在诊断里才有得查。
            volume: this.volume,
            duckRatio: this.duckRatio,
            queueRevision: this.queueRevision,
            desiredIndex: this.desiredIndex,
            pendingIndex: this.pendingIndex,
            activeIndex: this.activeIndex,
            activeMediaId: this.activeMediaId,
            activeLoadGeneration: this.activeLoadGeneration,
            pendingMediaId: this.pendingActivation?.mediaId ?? null,
            pendingLoadGeneration:
                this.pendingActivation?.loadGeneration ?? null,
            preparedMediaId: this.preparedNextTrack?.mediaId ?? null,
            prepareToken: this.preparedNextTrack?.prepareToken ?? null,
            preparedQueueRevision:
                this.preparedNextTrack?.queueRevision ?? null,
        };
    }

    async getAudioInfo(): Promise<PlayerAudioInfo | null> {
        const mediaId = this.activeMediaId;
        const generation = this.activeLoadGeneration;
        if (
            !this.hasLoaded || !mediaId || generation == null ||
            this.pendingActivation
        ) return null;
        const info = await NativeMpvPlayer.getAudioInfo();
        // Switching away and back to the same song is still a different load.
        if (
            !info || this.pendingActivation || this.activeMediaId !== mediaId ||
            this.activeLoadGeneration !== generation || info.mediaId !== mediaId ||
            info.loadGeneration !== generation
        ) return null;
        return {
            mediaId,
            loadGeneration: generation,
            codec: info.codec,
            sampleRate: info.sampleRate,
            channelCount: info.channelCount,
            bitrate: info.bitrate,
        };
    }

    async getTrack(index: number) {
        return this.queue[index] ?? null;
    }

    async getRate() {
        return this.activeRendition?.kind === "mv" ? 1 : this.rate;
    }

    async setRate(rate: number) {
        this.rate = rate;
        // Native stores the audio preference while keeping an MV at 1x, so
        // prepared playback can restore it without waiting for JS to resume.
        await NativeMpvPlayer.setRate(rate);
    }

    setEqualizer(config: EqualizerConfig) {
        return NativeMpvPlayer.setEqualizer(normalizeEqualizer(config));
    }
    getEqualizerStatus() {
        return NativeMpvPlayer.getEqualizerStatus();
    }

    async setReplayGain(mode: ReplayGainMode) {
        await NativeMpvPlayer.setReplayGain(normalizeReplayGainMode(mode));
    }

    async setVolume(volume: number) {
        // 上层与 mpv 统一使用 0-1 的音量范围
        this.volume = volume <= 1 ? volume : volume / 100;
        if (this.duckedVolume == null) {
            await NativeMpvPlayer.setVolume(this.volume);
        } else {
            this.duckedVolume = this.volume;
            await NativeMpvPlayer.setVolume(this.volume * this.duckRatio);
        }
    }

    async setRepeatMode(mode: PlayerAdapterRepeatMode) {
        this.repeatMode = mode;
        if (mode === "track") {
            await this.clearPreparedNextTrack();
        }
    }

    async getRepeatMode() {
        return this.repeatMode;
    }

    async getQueue() {
        return this.queue.slice();
    }

    async getNextTracks(count: number) {
        return collectMpvNextIndices(
            {
                currentIndex: this.desiredIndex,
                queueLength: this.queue.length,
                repeatMode: this.repeatMode,
            },
            count,
        ).map(index => this.queue[index]);
    }

    async getTracksNeedingUrls() {
        return this.queue.filter(track => !isPlayableUrl(track.url));
    }

    async getTracksById(trackIds: string[]) {
        return trackIds.map(
            trackId =>
                this.queue.find(track => this.matchesTrackId(track, trackId)) ??
                null,
        );
    }

    /**************** 队列编辑 ****************/

    private indexOfRef(ref: PlayerAdapterTrackRef<MpvTrack>): number {
        const key = typeof ref === "string" ? ref : keyOf(ref);
        return this.queue.findIndex(t => this.matchesTrackId(t, key));
    }

    private matchesTrackId(track: MpvTrack, candidate: string) {
        const key = keyOf(track);
        return matchesMpvMediaId(key, track.id, candidate);
    }

    private publishMetadata(track: MpvTrack) {
        return NativeMpvPlayer.updateMetadata({
            title: typeof track.title === "string" ? track.title : "",
            artist: normalizeArtist(track.artist),
            album: typeof track.album === "string" ? track.album : "",
            artwork: typeof track.artwork === "string" ? track.artwork : null,
            duration: Number(track.duration) || 0,
        }).catch(() => undefined);
    }

    async updateTrackArtwork(track: MpvTrack, artwork: string) {
        const index = this.indexOfRef(track);
        const queued = this.queue[index];
        if (!queued || queued.artwork === artwork) return;
        // Never merge a resolver's stale URL, headers or duration into a newer source.
        const updated = { ...queued, artwork };
        this.queue[index] = updated;
        this.syncNativeQueueSnapshot();
        if (index === this.activeIndex && keyOf(updated) === this.activeMediaId) {
            this.activeTrack = updated;
            if (this.activeRendition?.kind !== "mv" && !this.pendingActivation?.rendition) {
                await this.publishMetadata(updated);
            }
        }
    }

    async updateTrack(track: MpvTrack, index?: number, syncSnapshot = true) {
        let target = index;
        if (target == null || target < 0 || target >= this.queue.length) {
            target = this.indexOfRef(track);
        }
        if (target < 0) {
            return;
        }
        const merged = { ...this.queue[target], ...track } as MpvTrack;
        this.queue[target] = merged;
        if (keyOf(merged) === this.activeMediaId) {
            this.activeTrack = merged;
        }
        if (syncSnapshot) {
            this.syncNativeQueueSnapshot();
        }

        // 若正在等待该曲目的音源，且现在已就绪 → 立即加载播放
        if (this.pendingLoadIndex === target && isPlayableUrl(merged.url)) {
            const preservePosition = this.pendingLoadPreservePosition;
            this.pendingLoadPreservePosition = undefined;
            await this.playIndex(
                target,
                this.pendingLoadReason,
                this.pendingLoadAutoPlay,
                preservePosition,
            );
        } else if (
            this.preparedNextTrack?.key === keyOf(merged) &&
            isPlayableUrl(merged.url)
        ) {
            // 命中队首：走单曲重新预备，行为和批量化之前完全一样。
            await this.prepareNextTrack(merged).catch(() => undefined);
        } else if (
            this.preparedNextRunway
                .slice(1)
                .some(entry => entry.key === keyOf(merged)) &&
            isPlayableUrl(merged.url)
        ) {
            // 命中队首之后的排队曲目：这类曲目原生还没追加过，没有对应的单曲
            // 重新预备路径可以安全复用。直接清空整条 runway，交给后续的
            // replenish 重新按最新 URL 建一批，比原地更新 headers/UA 更稳妥。
            this.preparedNextTrack = null;
        } else if (target === this.activeIndex && this.activeRendition?.kind !== "mv" && !this.pendingActivation?.rendition) {
            // 当前曲目元数据变化，刷新锁屏/通知展示
            await this.publishMetadata(merged);
        }
    }

    async updateTracks(tracks: MpvTrack[]) {
        for (const track of tracks) {
            await this.updateTrack(track, undefined, false);
        }
        this.emitQueueChanged("update");
    }

    async playTrack(track: PlayerAdapterTrackRef<MpvTrack>) {
        if (typeof track === "string") {
            const index = this.indexOfRef(track);
            if (index >= 0) {
                await this.playIndex(index, "manual");
            }
            return;
        }
        await this.playResolvedTemporaryTrack(track, "manual");
    }

    async addQueueTrack(_queueId: string, track: MpvTrack, index?: number) {
        await this.addQueueTracks([track], index);
    }

    async addQueueTracks(tracks: MpvTrack[], index?: number) {
        if (tracks.length === 0) {
            return;
        }
        const existingKeys = new Set(this.queue.map(track => keyOf(track)));
        const uniqueTracks = tracks.filter(track => {
            const key = keyOf(track);
            if (existingKeys.has(key)) {
                return false;
            }
            existingKeys.add(key);
            return true;
        });
        if (uniqueTracks.length === 0) {
            return;
        }
        const target =
            typeof index === "number" && index >= 0
                ? Math.min(index, this.queue.length)
                : this.queue.length;
        const desiredMediaId = this.queue[this.desiredIndex]
            ? keyOf(this.queue[this.desiredIndex])
            : null;
        this.bumpQueueRevision();
        await this.clearPreparedNextTrack();
        this.queue.splice(target, 0, ...uniqueTracks);
        this.activeIndex = this.activeMediaId
            ? this.queue.findIndex(item => keyOf(item) === this.activeMediaId)
            : -1;
        this.desiredIndex = desiredMediaId
            ? this.queue.findIndex(item => keyOf(item) === desiredMediaId)
            : this.desiredIndex;
        this.emitQueueChanged("add");
    }

    async removeQueueTrack(ref: PlayerAdapterTrackRef<MpvTrack>) {
        const index = this.indexOfRef(ref);
        if (index < 0) {
            return;
        }
        const removedMediaId = keyOf(this.queue[index]);
        const desiredMediaId = this.queue[this.desiredIndex]
            ? keyOf(this.queue[this.desiredIndex])
            : null;
        this.bumpQueueRevision();
        await this.clearPreparedNextTrack();
        this.queue.splice(index, 1);
        if (removedMediaId === this.activeMediaId) {
            this.activeIndex = -1;
            this.activeMediaId = null;
            this.activeLoadGeneration = null;
            this.desiredIndex = Math.min(
                index,
                this.queue.length - 1,
            );
            this.hasLoaded = false;
            if (this.desiredIndex >= 0) {
                await this.playIndex(this.desiredIndex, "manual");
            } else {
                await this.stop();
            }
        } else {
            this.activeIndex = this.activeMediaId
                ? this.queue.findIndex(item => keyOf(item) === this.activeMediaId)
                : -1;
            if (desiredMediaId === removedMediaId) {
                this.desiredIndex =
                    this.queue.length > 0 ? index % this.queue.length : -1;
            } else {
                this.desiredIndex = desiredMediaId
                    ? this.queue.findIndex(item => keyOf(item) === desiredMediaId)
                    : this.activeIndex;
            }
        }
        this.emitQueueChanged("remove");
    }

    async reorderQueueTrack(
        ref: PlayerAdapterTrackRef<MpvTrack>,
        newIndex: number,
    ) {
        const oldIndex = this.indexOfRef(ref);
        if (oldIndex < 0 || newIndex < 0 || newIndex >= this.queue.length) {
            return;
        }
        const desiredKey =
            isValidMpvQueueIndex(this.desiredIndex, this.queue.length)
                ? keyOf(this.queue[this.desiredIndex])
                : null;
        this.bumpQueueRevision();
        await this.clearPreparedNextTrack();
        const [track] = this.queue.splice(oldIndex, 1);
        this.queue.splice(newIndex, 0, track);
        this.activeIndex = this.activeMediaId
            ? this.queue.findIndex(item => keyOf(item) === this.activeMediaId)
            : -1;
        this.desiredIndex = desiredKey
            ? this.queue.findIndex(item => keyOf(item) === desiredKey)
            : this.activeIndex;
        this.emitQueueChanged("update");
    }

    async getCurrentQueueId() {
        return MPV_QUEUE_ID;
    }

    async getQueueInfo() {
        return this.getQueueInfoSnapshot();
    }

    async getAllQueueInfos() {
        return [this.getQueueInfoSnapshot()];
    }

    async createQueueInfo() {
        return MPV_QUEUE_ID;
    }

    async deleteQueueInfo() {
        await this.reset();
    }

    async loadQueueInfo(_queueId: string, index?: number) {
        if (typeof index === "number") {
            await this.skipToIndex(index);
        }
    }

    async updateQueueInfo() {
        this.emitQueueChanged("update");
    }

    async playNext(track: PlayerAdapterTrackRef<MpvTrack>) {
        const resolved = this.resolveTrackRef(track);
        if (!resolved) {
            return;
        }
        this.playNextQueue = [
            resolved,
            ...this.playNextQueue.filter(
                item => keyOf(item) !== keyOf(resolved),
            ),
        ];
        await this.clearPreparedNextTrack();
        this.emitTemporaryQueueChanged();
    }

    async addToUpNext(track: PlayerAdapterTrackRef<MpvTrack>) {
        const resolved = this.resolveTrackRef(track);
        if (
            !resolved ||
            this.upNextQueue.some(item => keyOf(item) === keyOf(resolved))
        ) {
            return;
        }
        this.upNextQueue.push(resolved);
        await this.clearPreparedNextTrack();
        this.emitTemporaryQueueChanged();
    }

    async removeFromPlayNext(ref: PlayerAdapterTrackRef<MpvTrack>) {
        const before = this.playNextQueue.length;
        this.playNextQueue = this.playNextQueue.filter(
            track => this.indexOfRefForTrack(track, ref) < 0,
        );
        const changed = before !== this.playNextQueue.length;
        if (changed) {
            await this.clearPreparedNextTrack();
            this.emitTemporaryQueueChanged();
        }
        return changed;
    }

    async removeFromUpNext(ref: PlayerAdapterTrackRef<MpvTrack>) {
        const before = this.upNextQueue.length;
        this.upNextQueue = this.upNextQueue.filter(
            track => this.indexOfRefForTrack(track, ref) < 0,
        );
        const changed = before !== this.upNextQueue.length;
        if (changed) {
            await this.clearPreparedNextTrack();
            this.emitTemporaryQueueChanged();
        }
        return changed;
    }

    async clearPlayNext() {
        if (this.playNextQueue.length === 0) {
            return;
        }
        this.playNextQueue = [];
        await this.clearPreparedNextTrack();
        this.emitTemporaryQueueChanged();
    }

    async clearUpNext() {
        if (this.upNextQueue.length === 0) {
            return;
        }
        this.upNextQueue = [];
        await this.clearPreparedNextTrack();
        this.emitTemporaryQueueChanged();
    }

    async reorderTemporaryTrack(
        ref: PlayerAdapterTrackRef<MpvTrack>,
        newIndex: number,
    ) {
        const sourceQueue = this.playNextQueue.some(
            track => this.indexOfRefForTrack(track, ref) >= 0,
        )
            ? this.playNextQueue
            : this.upNextQueue;
        const index = sourceQueue.findIndex(
            track => this.indexOfRefForTrack(track, ref) >= 0,
        );
        if (index < 0 || newIndex < 0 || newIndex >= sourceQueue.length) {
            return false;
        }
        const [track] = sourceQueue.splice(index, 1);
        sourceQueue.splice(newIndex, 0, track);
        await this.clearPreparedNextTrack();
        this.emitTemporaryQueueChanged();
        return true;
    }

    async getPlayNextQueue() {
        return this.playNextQueue.slice();
    }

    async getUpNextQueue() {
        return this.upNextQueue.slice();
    }

    async isAndroidAutoConnected() {
        this.androidAutoConnected =
            await NativeMpvPlayer.isAndroidAutoConnected().catch(
                () => this.androidAutoConnected,
            );
        return this.androidAutoConnected;
    }

    private resolveTrackRef(ref: PlayerAdapterTrackRef<MpvTrack>) {
        if (typeof ref !== "string") {
            return ref;
        }
        return (
            this.queue.find(track => this.matchesTrackId(track, ref)) ?? null
        );
    }

    private indexOfRefForTrack(
        track: MpvTrack,
        ref: PlayerAdapterTrackRef<MpvTrack>,
    ) {
        const key = typeof ref === "string" ? ref : keyOf(ref);
        return this.matchesTrackId(track, key) ? 0 : -1;
    }

    /**
     * 把内部队列整体重排为最新播放列表顺序（上层 setPlayList 每次变化时调用）。
     * 只调整队列与当前下标，不打断正在播放的曲目；据此保证「下一首/上一首」与 UI 列表一致。
     * 增量 add/remove 也有实现，但这里仍是最权威的对齐入口。
     */
    async syncQueueOrder(tracks: MpvTrack[], activeKey?: string | null) {
        const oldKeys = this.queue.map(keyOf);
        const newKeys = tracks.map(keyOf);
        const structureChanged =
            oldKeys.length !== newKeys.length ||
            oldKeys.some((key, index) => key !== newKeys[index]);
        const desiredMediaId = this.queue[this.desiredIndex]
            ? keyOf(this.queue[this.desiredIndex])
            : activeKey ?? null;

        // 保留运行时解析出的播放源、密钥、内存封面和嵌套 musicItem。
        const sourceByKey = new Map<
            string,
            Pick<
                MpvTrack,
                | "url"
                | "headers"
                | "userAgent"
                | "allowInsecureHttpPlayback"
                | "trustedLocalMediaProxy"
                | "duration"
                | "playbackSource"
                | "ekey"
                | "cek"
                | "artwork"
                | "musicItem"
            >
        >();
        for (const t of this.queue) {
            sourceByKey.set(keyOf(t), {
                url: t.url,
                headers: t.headers,
                userAgent: t.userAgent,
                allowInsecureHttpPlayback: t.allowInsecureHttpPlayback,
                trustedLocalMediaProxy: t.trustedLocalMediaProxy,
                duration: t.duration,
                playbackSource: t.playbackSource,
                ekey: t.ekey,
                cek: t.cek,
                artwork: t.artwork,
                musicItem: t.musicItem,
            });
        }
        this.queue = tracks.map(t => {
            const cached = sourceByKey.get(keyOf(t));
            if (!cached) {
                return t;
            }
            return {
                ...t,
                ...(isPlayableUrl(cached.url)
                    ? {
                        url: cached.url,
                        headers: cached.headers,
                        userAgent: cached.userAgent,
                        allowInsecureHttpPlayback:
                            cached.allowInsecureHttpPlayback,
                        trustedLocalMediaProxy:
                            cached.trustedLocalMediaProxy,
                        playbackSource: cached.playbackSource,
                        ekey: cached.ekey,
                        cek: cached.cek,
                    }
                    : {}),
                duration: cached.duration ?? t.duration,
                artwork: cached.artwork ?? t.artwork,
                musicItem: cached.musicItem ?? t.musicItem,
            } as MpvTrack;
        });

        this.activeIndex = this.activeMediaId
            ? this.queue.findIndex(t => keyOf(t) === this.activeMediaId)
            : -1;
        if (this.activeIndex >= 0) {
            this.activeTrack = this.queue[this.activeIndex];
        }
        const desiredByOld =
            desiredMediaId != null
                ? this.queue.findIndex(t => keyOf(t) === desiredMediaId)
                : -1;
        const desiredByActive =
            activeKey != null
                ? this.queue.findIndex(t => keyOf(t) === activeKey)
                : -1;
        if (desiredByOld >= 0) {
            this.desiredIndex = desiredByOld;
        } else if (desiredByActive >= 0) {
            this.desiredIndex = desiredByActive;
        } else {
            this.desiredIndex = resolveMpvCurrentIndexAfterQueueSync({
                currentIndex: this.desiredIndex,
                queueLength: this.queue.length,
                activeIndex:
                    this.activeIndex >= 0
                        ? this.activeIndex
                        : undefined,
            });
        }

        if (structureChanged) {
            this.bumpQueueRevision();
            await this.clearPreparedNextTrack();
        }
        if (this.preparedNextRunway.length) {
            // runway 里每一条都必须仍然紧邻着它的前一条（队首紧邻当前曲目），
            // 才能保持「mpv playlist 按顺序自动接续」这条假设；任何一环对不上
            // 就整条清空，交给 replenish 按最新队列重新建一批，不做部分保留。
            const relocated: PreparedNextTrack[] = [];
            let expectedIndex = this.activeIndex + 1;
            let valid = this.activeIndex >= 0;
            for (const entry of this.preparedNextRunway) {
                const preparedIndex = valid
                    ? this.queue.findIndex(t => keyOf(t) === entry.key)
                    : -1;
                if (preparedIndex !== expectedIndex) {
                    valid = false;
                    break;
                }
                relocated.push({
                    ...entry,
                    track: this.queue[preparedIndex],
                    index: preparedIndex,
                });
                expectedIndex += 1;
            }
            if (valid) {
                this.preparedNextRunway = relocated;
            } else {
                await this.clearPreparedNextTrack();
            }
        }
        this.emitQueueChanged("update");
    }

    /**************** 远程（锁屏/通知）控制 ****************/

    private handleRemoteCommand(
        command: MpvRemoteCommand,
        position?: number,
        volume?: number,
        mediaId?: string,
        enqueuedAt?: number,
    ) {
        const runRemoteTask = (
            task: Promise<unknown> | void,
            action: string,
        ) => {
            Promise.resolve(task).catch(error => {
                errorLog(
                    `MpvPlayer 远程${action}失败`,
                    error?.message ?? error,
                );
            });
        };

        if (command === "playFromId" && isAutoLibraryMediaId(mediaId)) {
            // “我喜欢”“最近播放”里的歌不在当前队列里，交给上层换队列再播
            this.remoteListeners.remotePlayFromLibrary?.forEach(listener => {
                try {
                    listener({ mediaId, enqueuedAt });
                } catch (error: any) {
                    errorLog(
                        "MpvPlayer Android Auto 列表点播处理失败",
                        error?.message ?? error,
                    );
                }
            });
            return;
        }

        if (command === "playFromId") {
            if (typeof mediaId === "string" && mediaId.length > 0) {
                // 在 Android Auto 等处点的歌：先让上层把意图记成要播（原生已经
                // 解除了外部暂停的拦截），再由这里直接装载
                let handled = false;
                this.remoteListeners.remotePlayFromId?.forEach(listener => {
                    try {
                        handled = listener({ mediaId, enqueuedAt }) === true || handled;
                    } catch (error: any) {
                        errorLog(
                            "MpvPlayer 远程点播监听处理失败",
                            error?.message ?? error,
                        );
                    }
                });
                if (!handled) runRemoteTask(this.playTrack(mediaId), "点播");
            }
            return;
        }

        const eventMap: Record<
            Exclude<MpvRemoteCommand, "playFromId">,
            PlayerAdapterEvent
        > = {
            play: "remotePlay",
            pause: "remotePause",
            next: "remoteNext",
            previous: "remotePrevious",
            stop: "remoteStop",
            seek: "remoteSeek",
            duck: "remoteDuck",
            unduck: "remoteDuck",
            noisy: "remotePause",
            focusLoss: "remotePause",
            interruptionBegan: "remoteInterruption",
            interruptionEnded: "remoteInterruption",
        };
        const event = eventMap[command];
        const listeners = this.remoteListeners[event];
        if (listeners && listeners.size > 0) {
            // 有上层订阅则交给上层（保留扩展点）
            listeners.forEach(l => {
                try {
                    const result = l({
                        position,
                        volume,
                        // 原生入队时间：上层据此判断这条意图在队列里等太久后是否作废
                        enqueuedAt,
                        ducking: command === "duck",
                        // 暂停是谁发起的：用户按的、拔耳机、系统永久收回焦点
                        reason:
                            command === "noisy"
                                ? "noisy"
                                : command === "focusLoss"
                                    ? "focus-loss"
                                    : "remote",
                        // 系统临时打断开始还是结束
                        phase:
                            command === "interruptionEnded" ? "ended" : "began",
                    });
                    Promise.resolve(result).catch(error => {
                        errorLog(
                            "MpvPlayer 远程控制监听处理失败",
                            error?.message ?? error,
                        );
                    });
                } catch (error: any) {
                    errorLog(
                        "MpvPlayer 远程控制监听处理失败",
                        error?.message ?? error,
                    );
                }
            });
            return;
        }

        // 默认在适配器内部直接处理远程控制
        switch (command) {
        case "play":
            runRemoteTask(this.play(), "播放");
            break;
        case "pause":
        case "noisy":
        case "focusLoss":
            runRemoteTask(this.pause(), "暂停");
            break;
        case "interruptionBegan":
            // 原生已经停下
            break;
        case "interruptionEnded":
            runRemoteTask(this.play(), "打断后恢复");
            break;
        case "next":
            runRemoteTask(this.skipToNext(), "下一首");
            break;
        case "previous":
            runRemoteTask(this.skipToPrevious(), "上一首");
            break;
        case "stop":
            runRemoteTask(this.stop(), "停止");
            break;
        case "seek":
            if (typeof position === "number") {
                runRemoteTask(this.seekTo(position), "跳转");
            }
            break;
        case "duck":
            this.duckVolume(volume);
            break;
        case "unduck":
            this.unduckVolume();
            break;
        }
    }

    private duckVolume(volume?: number) {
        if (this.duckedVolume == null) {
            this.duckedVolume = this.volume;
        }
        const ratio =
            typeof volume === "number" && Number.isFinite(volume)
                ? Math.max(0, Math.min(1, volume))
                : 0.5;
        this.duckRatio = ratio;
        NativeMpvPlayer.setVolume(this.volume * this.duckRatio).catch(
            () => undefined,
        );
    }

    private unduckVolume() {
        if (this.duckedVolume == null) {
            return;
        }
        const volume = this.duckedVolume;
        this.duckedVolume = null;
        this.duckRatio = 1;
        NativeMpvPlayer.setVolume(volume).catch(() => undefined);
    }

    /**************** 事件订阅 ****************/

    addEventListener(
        event: PlayerAdapterEvent,
        listener: (...args: any[]) => void,
    ): PlayerAdapterSubscription {
        const setFor: Partial<
            Record<PlayerAdapterEvent, Set<(...a: any[]) => void>>
        > = {
            trackChanged: this.trackChangedListeners,
            renditionChanged: this.renditionListeners,
            videoNetworkBlocked: this.videoNetworkBlockedListeners,
            playbackStateChanged: this.playbackStateChangedListeners,
            progress: this.progressListeners,
            playbackSeeked: this.playbackSeekedListeners,
            playbackError: this.playbackErrorListeners,
            tracksNeedUpdate: this.tracksNeedUpdateListeners,
            playEnd: this.playEndListeners,
            temporaryQueueChanged: this.temporaryQueueChangedListeners,
            androidAutoConnectionChanged:
                this.androidAutoConnectionChangedListeners,
            queuesChanged: this.queuesChangedListeners,
            queueChanged: this.queueChangedListeners,
            libraryBrowseRequest: this.libraryBrowseRequestListeners,
        };
        const target = setFor[event];
        if (target) {
            target.add(listener);
            return { remove: () => target.delete(listener) };
        }
        // 远程控制事件
        if (event.startsWith("remote")) {
            const set =
                this.remoteListeners[event] ??
                (this.remoteListeners[event] = new Set());
            set.add(listener);
            return { remove: () => set.delete(listener) };
        }
        return { remove: () => undefined };
    }
}

const mpvPlayerAdapter = new MpvPlayerAdapter();

export default mpvPlayerAdapter;
