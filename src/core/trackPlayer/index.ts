import PlaybackSourceResolver from "./playbackSourceResolver";
import { getPluginRuntimeRevision, usePluginRuntimeRevision } from "../pluginManager/enabledRevision";
import MusicVideoController, { type MusicVideoAudioCheckpoint, type MusicVideoState } from "./musicVideoController";
import { describeMusicVideoView } from "./musicVideoView";
import { classifyVideoNetwork } from "./videoNetworkPolicy";
import { MusicVideoSources } from "../pluginManager/musicVideoSource";
import { admitMusicVideoSource } from "./musicVideoAdmission";
import { isMediaHttpAllowed } from "@/utils/mediaHttpCompatibilityPolicy";
import { matchesMpvMediaId } from "@/core/playerAdapter/mpvMediaId";
import type { IQualityChangeRequestToken } from "./qualityChangeCoordinator";
import { AppState, AppStateStatus } from "react-native";
import { localPluginPlatform, sortIndexSymbol, timeStampSymbol } from "@/constants/commonConst";
import delay from "@/utils/delay";
import BackgroundTimer from "react-native-background-timer";
import getUrlExt from "@/utils/getUrlExt";
import { errorLog, trace } from "@/utils/log";
import { createMediaIndexMap } from "@/utils/mediaIndexMap";
import {
    getMediaUniqueKey,
    getLocalPath,
    isSameMediaItem,
} from "@/utils/mediaUtils";
import {
    ensureAndroidAudioReadPermission,
    needsAudioReadPermissionToPlay,
} from "@/utils/androidMediaPermission";
import Network from "@/utils/network";
import { perfMark } from "@/utils/perfMark";
import PersistStatus from "@/utils/persistStatus";
import { convertToLegacyQuality, getQualityOrder } from "@/utils/qualities";
import EventEmitter from "eventemitter3";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import shuffle from "@/utils/shuffle";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createForegroundProgressStore } from "./foregroundProgress";
import LocalMusicSheet from "../localMusicSheet";
import {
    getDirectArtworkUri,
    mergeResolvedArtwork,
    resolveLocalMusicArtwork,
    stripEphemeralLocalArtwork,
} from "../localMusicArtworkManager";
import DislikeMusic from "../dislikeMusic";
import MediaCache from "../mediaCache";

import { MusicRepeatMode, TrackPlayerEvents } from "@/constants/trackPlayerConst";
import type { IAppConfig } from "@/types/core/config";
import type { IMusicHistory } from "@/types/core/musicHistory";
import {
    IPlaybackQueueScope,
    IQueueUndoNotice,
    IQualityChangeResult,
    ITrackPlayer,
} from "@/types/core/trackPlayer/index";
import { IPluginManager } from "@/types/core/pluginManager";
import { getAppUserAgent } from "@/utils/userAgentHelper"; // <--- 新增UA统一导入
import { getNativeArtworkUri } from "@/utils/artworkSourcePolicy";
import { ImgAsset } from "@/constants/assetsConst";
import type {
    PlayerAdapter,
    PlayerAdapterProgress,
    PlayerAdapterRepeatMode,
    PlayerBackendState,
    PlayerAdapterTrack,
    PlayerAdapterTrackSourceOrigin,
    PlayerAdapterEvent,
    PlayerRenditionIdentity,
    PlayerAdapterSubscription,
} from "@/core/playerAdapter";
import { resolvePlayerAdapter } from "@/core/playerAdapter";
import type { EqualizerConfig, EqualizerStatus } from "@/core/playerAdapter/equalizer";
import type { ReplayGainMode } from "@/core/playerAdapter/replayGain";
import { normalizeMusicState } from "@/utils/trackUtils";
import NativeUtils, { IPlaybackNativeDiagnostics } from "@/native/utils";
import {
    isStaleManualSkipIntent,
    MediaSourceTimeoutError,
    mediaSourceTimeoutMs,
    TimedOutSources,
} from "./mediaSourceTimeoutPolicy";
import { PlaybackIntent } from "./playbackIntent";
import {
    findNextPlayableQueueItem,
    getSafeUnresolvedQueueUrl,
    getWrappedQueueItem,
    replaceQueueItemByIdentity,
    resolvePreviousQueueItem,
    resolvePreparedNextItem,
    resolvePreparedNextItems,
} from "./queuePolicy";
import { hasSameQueueOrder, moveQueueItem, moveQueueItemAfterCurrent, restoreQueueSnapshot } from "./queueEditing";
import {
    getRememberedAlternate,
} from "./alternateSource";
import { recordPlayAttempt } from "./playAttemptLog";
import { shouldEvictRecoveredRemoteSourceCacheAfterFailure } from "./sourceRecoveryPolicy";
import {
    IManualSkipOperationToken,
    IMpvTrackTransitionToken,
    ManualSkipOperationGate,
    MpvTrackTransitionGate,
    shouldIgnoreDuringTransition,
    waitForExpectedActive,
    wasWaitSuspended,
} from "./manualSkipCoordinator";
import QualityChangeCoordinator, {
    commitQualitySourcePair,
} from "./qualityChangeCoordinator";
import { shouldHydratePlayerHooks } from "./playerStartupPolicy";
import { playbackRecovery } from "./playbackRecovery";
import BackendListenerLifecycle from "./backendListenerLifecycle";
import CrossfadeController from "./crossfadeController";
import LastfmScrobbler from "@/core/lastfm";
import {
    isProviderAccessFailure,
    classifyMediaSourceFailure,
    createMediaSourceFailure,
    MediaSourceResolutionError,
    mediaSourceFailureFromPluginResult,
    preferUserFacingMediaSourceFailure,
    type MediaSourceAttemptType,
    type MediaSourceFailure,
    type MediaSourceFailureCode,
    type MediaSourceFailureContext,
} from "@/core/pluginManager/mediaSourceFailure";

type MusicFreePlayerTrack = PlayerAdapterTrack &
    Partial<IMusic.IMusicItem> &
    Record<string, any>;

interface IMpvManualSkipTransition {
    token: IMpvTrackTransitionToken;
    sourceToken?: IQualityChangeRequestToken;
    previousWasVideo?: boolean;
    expectedMusic: IMusic.IMusicItem;
    previousMusic: IMusic.IMusicItem | null;
    previousProgress: PlayerAdapterProgress;
    resumeOnRollback: boolean;
    reason: string;
    /** 点歌（play）开始的事务记下那次点歌的失败提示请求，确认超时后的重载沿用它 */
    recoveryRequest?: number;
    /** 这次切歌里已经超时的取源：预取超时后 play() 兜底不再重问同一个来源 */
    timedOutSources: TimedOutSources;
    /**
     * 等待期间用户又明确要播（暂停后点了播放），或者系统还回了音频焦点：新歌
     * 可能已经按暂停装好，收场时要接着放。用户暂停、系统打断本身记在
     * playbackIntent 上（见 PlaybackIntent）
     */
    resumeWhenSettled?: boolean;
}

interface IPlaybackDiagnosticMusicIdentity {
    id?: string;
    title?: string;
    artist?: string;
    platform?: string;
}

interface IPlaybackDiagnosticTrackSummary
    extends IPlaybackDiagnosticMusicIdentity {
    album?: string;
    duration?: number;
    urlType: string;
    hasHeaders: boolean;
}

export interface IPlaybackDiagnosticSnapshot {
    backendName: string;
    backendState: PlayerBackendState;
    backendRepeatMode?: PlayerAdapterRepeatMode;
    backendCapabilities: {
        getNextTracks: boolean;
        prepareNextTrack: boolean;
        prepareNextTracks: boolean;
        syncQueueOrder: boolean;
        queueInfo: boolean;
        temporaryQueue: boolean;
        androidAuto: boolean;
    };
    rate: number;
    currentMusic: IMusic.IMusicItem | null;
    queueIndex: number;
    queueLength: number;
    queuePreview: {
        previous: IPlaybackDiagnosticMusicIdentity | null;
        next: IPlaybackDiagnosticMusicIdentity | null;
        playLaterLength: number;
        backendNextTracks: IPlaybackDiagnosticTrackSummary[];
    };
    preparedNext: {
        music: IPlaybackDiagnosticMusicIdentity | null;
        hasUrl: boolean;
        canUseNativePrepare: boolean;
        blockedByPlayLater: boolean;
        repeatSingle: boolean;
    };
    quality: IMusic.IQualityKey;
    repeatMode: MusicRepeatMode;
    progress: PlayerAdapterProgress;
    activeTrackIndex?: number | null;
    activeTrack?: {
        id?: string;
        title?: string;
        artist?: string;
        album?: string;
        duration?: number;
        urlType: string;
        hasHeaders: boolean;
        sourceQuality?: IMusic.IQualityKey;
        sourceOrigin?: PlayerAdapterTrackSourceOrigin;
        sourceRecovered?: boolean;
        sourceCacheKey?: string;
        sourceResolvedAt?: number;
    } | null;
    backendDiagnostics?: Record<string, unknown>;
    /** 淡入淡出的当前增益与是否正在跑坡道，用来区分「音量被谁压下去的」。 */
    crossfade: {
        gain: number;
        fading: boolean;
    };
    recentErrors: Array<{
        message: string;
        code?: string;
        createdAt: number;
    }>;
    recovery: {
        persistedMusic: IPlaybackDiagnosticMusicIdentity | null;
        persistedProgress: number | null;
        progressSavedAt: number | null;
        lastPersistedProgress: number | null;
        lastPersistedAt: number | null;
        lastRestoredMusic: IPlaybackDiagnosticMusicIdentity | null;
        lastRestoredProgress: number | null;
        lastRestoredAt: number | null;
        lastRestoredQueueLength: number | null;
    };
    native?: IPlaybackNativeDiagnostics;
}

const currentMusicAtom = atom<IMusic.IMusicItem | null>(null);
const repeatModeAtom = atom<MusicRepeatMode>(MusicRepeatMode.QUEUE);
const qualityAtom = atom<IMusic.IQualityKey>("standard");
// UI only shows a quality associated with a loaded source, never the default preference.
const resolvedQualityAtom = atom<IMusic.IQualityKey | undefined>(undefined);
/** 原来源取不到地址、正由其他来源播放的歌：getMediaUniqueKey → 实际来源的插件名 */
const alternateSourceInUseAtom = atom<Record<string, string>>({});
const playListAtom = atom<IMusic.IMusicItem[]>([]);
const playLaterQueueAtom = atom<IMusic.IMusicItem[]>([]);
const queueUndoAtom = atom<IQueueUndoNotice | null>(null);
/** 删除正在放的歌时，等原生播放状态期间又被新的操作打断，最多按最新状态重删几次 */
const MAX_QUEUE_REMOVE_ATTEMPTS = 3;
/** 删除正在放的歌前，等还没完成的切歌、播放请求结束：每次等多久、最多等多久 */
const QUEUE_REMOVE_WAIT_STEP_MS = 100;
const QUEUE_REMOVE_WAIT_LIMIT_MS = 6000;

interface IQueueUndoRecord {
    notice: IQueueUndoNotice;
    playList: IMusic.IMusicItem[];
    playLaterQueue: IMusic.IMusicItem[];
    revision: number;
    playbackIntent: number;
    currentKey: string | null;
}
const knownMusicVideoAtom = atom<{ key: string; available: boolean; revision: number } | null>(null);
const musicVideoAtom = atom<MusicVideoState>({ phase: "audio" });
const musicStateAtom = atom<PlayerBackendState>("idle");
const playerReadyAtom = atom(false);
const progressAtom = atom<PlayerAdapterProgress>({
    position: 0,
    duration: 0,
    buffered: 0,
});
interface ITrackPlayerProgressSnapshot extends PlayerAdapterProgress {
    mediaKey?: string;
    sequence: number;
}
let progressSnapshotSequence = 0;
const progressSnapshotAtom = atom<ITrackPlayerProgressSnapshot>({
    position: 0,
    duration: 0,
    buffered: 0,
    sequence: 0,
});

function normalizeAdapterProgress(
    progress?: Partial<PlayerAdapterProgress> | null,
    fallbackDuration = 0,
): PlayerAdapterProgress {
    const position = Number(progress?.position);
    const duration = Number(progress?.duration);
    const buffered = Number(progress?.buffered);

    return {
        position: Number.isFinite(position) ? position : 0,
        duration:
            Number.isFinite(duration) && duration > 0
                ? duration
                : fallbackDuration,
        buffered: Number.isFinite(buffered) ? buffered : 0,
    };
}

function setPlayerProgress(
    progress?: Partial<PlayerAdapterProgress> | null,
    fallbackDuration = 0,
) {
    const normalizedProgress = normalizeAdapterProgress(
        progress,
        fallbackDuration,
    );
    const store = getDefaultStore();
    store.set(progressAtom, normalizedProgress);
    const currentMusic = store.get(currentMusicAtom);
    store.set(progressSnapshotAtom, {
        ...normalizedProgress,
        mediaKey: currentMusic
            ? getMediaUniqueKey(currentMusic)
            : undefined,
        sequence: ++progressSnapshotSequence,
    });
    return normalizedProgress;
}

function getMediaSourceResultFailure(
    source: IPlugin.IMediaSourceResult | null | undefined,
    context: MediaSourceFailureContext,
    fallbackCode: MediaSourceFailureCode,
) {
    return source?.failure
        ? mediaSourceFailureFromPluginResult(source.failure, context)
        : createMediaSourceFailure(fallbackCode, context);
}

class TrackPlayer
    extends EventEmitter<{
        [TrackPlayerEvents.AudioTimelineChanged]: () => void;
        [TrackPlayerEvents.MusicVideoOwnershipChanged]: () => void;
        [TrackPlayerEvents.PlayEnd]: () => void;
        [TrackPlayerEvents.CurrentMusicChanged]: (
            musicItem: IMusic.IMusicItem | null,
        ) => void;
        [TrackPlayerEvents.ProgressChanged]: (progress: {
            position: number;
            duration: number;
        }) => void;
        [TrackPlayerEvents.CellularPlayForbidden]: () => void;
        [TrackPlayerEvents.LocalAudioPermissionRequired]: () => void;
        [TrackPlayerEvents.AutoSkipDislikedMusic]: () => void;
        [TrackPlayerEvents.NoPlayableMusic]: () => void;
        [TrackPlayerEvents.MediaSourceFailed]: (
            failure: MediaSourceFailure,
        ) => void;
    }>
    implements ITrackPlayer {
    // 依赖
    private configService!: IAppConfig;
    private readonly sourceResolver = new PlaybackSourceResolver({
        config: () => this.configService,
        plugins: () => this.pluginManagerService,
        onAlternateInUse: (musicItem, alternate) => this.noteAlternateInUse(musicItem, alternate),
    });
    private musicHistoryService!: IMusicHistory;
    private pluginManagerService!: IPluginManager;

    // 当前播放的音乐下标
    private currentIndex = -1;
    private queueRevision = 0;
    private queueEditIntent = 0;
    private queuePlaybackIntent = 0;
    /**
     * 用户想不想听、系统让不让出声（见 PlaybackIntent）。装载完成后的自动播放、
     * 自动播放补偿、切歌回滚和收场都先问它：用户主动暂停不能被盖掉，系统打断
     * 期间不能自己出声。
     */
    private playbackIntent = new PlaybackIntent();
    private queueUndoSequence = 0;
    private queueUndoRecord: IQueueUndoRecord | null = null;
    // 仅使用 mpv 播放桥接；队列同步与请求去重仍由本层管理。
    private backend!: PlayerAdapter<any>;
    private pendingQueueSourceRequests = new Set<string>();
    private sourceRecoveryInFlight = new Set<string>();
    private sourceRecoveryAttemptedAt = new Map<string, number>();
    private isForceExiting = false;
    private lastProgressPersistedAt = 0;
    private lastCheckpointTimeline = -1;
    private lastProgressPersistedPosition = 0;
    private lastPlaybackRestoredAt: number | null = null;
    private lastPlaybackRestoredProgress: number | null = null;
    private lastPlaybackRestoredMusic: IMusic.IMusicItem | null = null;
    private lastPlaybackRestoredQueueLength: number | null = null;
    private recentPlaybackErrors: IPlaybackDiagnosticSnapshot["recentErrors"] =
        [];
    private backendListenerLifecycle = new BackendListenerLifecycle();
    /**
     * 淡入淡出执行器。音量是全局属性，除了启动时的归一没有别人写，所以直接
     * 让它独占；关掉设置时它会自己把音量平滑收回 1。
     */
    private crossfade = new CrossfadeController({
        applyGain: gain => {
            this.backend?.setVolume(gain).catch(() => undefined);
        },
        // 歌曲交界处的淡入淡出常发生在后台；RN 的普通定时器在后台停摆，
        // 音量会卡在半路，要用后台也走的定时器
        setTimer: (handler, intervalMs) =>
            BackgroundTimer.setInterval(handler, intervalMs),
        clearTimer: handle => BackgroundTimer.clearInterval(handle),
        readSettings: () => ({
            enabled:
                this.configService?.getConfig("basic.crossfadeEnabled") === true,
            seconds:
                this.configService?.getConfig("basic.crossfadeSeconds") ?? 5,
        }),
    });
    private preparedNextSyncSerial = 0;
    private lastPlaybackTrackKey: string | null = null;
    private localArtworkSyncInFlight = new Set<string>();
    private lastMpvActiveTrackSyncAt = 0;
    private mpvActiveTrackSyncSerial = 0;
    private lastMpvHistoryGeneration: number | null = null;
    private handlingMpvNaturalEnd = false;
    /**
     * 自然结束处理的归属令牌。看门狗超时会放开重入锁让后续曲尾能进来，此时旧的
     * 处理器仍在跑——它的 finally 绝不能再去清新处理器的定时器或释放新处理器的
     * 锁（ABA），否则会出现两个处理器并发推进队列。只有仍持有令牌的一方有权释放。
     */
    private mpvNaturalEndOwner = 0;
    private mpvNaturalEndSequence = 0;
    /** 最近一次因为取不到音源而失败的歌曲，用于自然结束时的有界续播 */
    private lastInvalidSourceKey: string | null = null;
    /** 播放统计正在看的那一遍：哪首歌、进度到哪、这一遍记过没有 */
    private playedAttemptRun: {
        key: string;
        position: number;
        recorded: boolean;
    } | null = null;
    private manualSkipGate = new ManualSkipOperationGate();
    private qualityChangeCoordinator = new QualityChangeCoordinator();
    private musicVideo: MusicVideoController | null = null;
    private audioTimelineSerial = 0;
    private currentSongSerial = 0;
    private videoOwnershipSerial = 0;
    private qualityIntentSerial = 0;
    private qualityReadinessWait: { check: () => void; cancel: () => void } | null = null;
    private lastPublishedAudioTimelineAvailable = true;
    private userSeekSerial = 0;
    private lastUserSeekPosition: number | null = null;

    /** Whether the video rendition owns the engine, independent of audio readiness. */
    get videoOwnsPlayback() {
        return !!this.musicVideo?.blocksAudioTimeline ||
            this.backend?.getRenditionOwner?.()?.kind === "mv";
    }

    /** Ready is absent on legacy audio loads, where the existing clock remains usable. */
    private get audioClockReady() {
        if (this.videoOwnsPlayback) return false;
        const owner = this.backend?.getRenditionOwner?.();
        const active = this.backend?.getActiveRendition?.();
        return active?.ready !== false && (active?.ready === undefined || !owner ||
            (active.mediaId === owner.mediaId && active.loadGeneration === owner.loadGeneration));
    }

    private get engineMatchesCurrentSong() {
        const owner = this.backend?.getRenditionOwner?.();
        return !owner?.mediaId || !this.currentMusic ||
            owner.mediaId === getMediaUniqueKey(this.currentMusic);
    }

    /** Consumers of the original song must not observe the MV clock, including pending returns. */
    get audioTimelineAvailable() {
        return this.audioClockReady && this.engineMatchesCurrentSong;
    }
    get timelineSerial() {
        return this.audioTimelineSerial;
    }
    get musicVideoState() {
        return this.musicVideo?.snapshot ?? { phase: "audio" as const };
    }
    supportsMusicVideo() {
        return this.musicVideo?.supportsCurrentSong() ?? false;
    }
    async findMusicVideos(signal?: AbortSignal) {
        const key = this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null;
        const revision = getPluginRuntimeRevision();
        const items = await (this.musicVideo?.candidates(signal) ?? Promise.resolve([]));
        if (
            key &&
            !signal?.aborted &&
            revision === getPluginRuntimeRevision() &&
            this.currentMusic &&
            key === getMediaUniqueKey(this.currentMusic)
        ) {
            getDefaultStore().set(knownMusicVideoAtom, {
                key,
                available: items.length > 0,
                revision,
            });
        }
        return items;
    }

    get videoMobileApproved() {
        return this.musicVideo?.hasMobileApproval ?? false;
    }
    get playbackIntentRevision() {
        return this.playbackIntent.revision;
    }
    videoOutputFailed(owner: { mediaId: string; loadGeneration: number }) {
        const current = this.backend.getRenditionOwner?.();
        if (current?.kind === "mv" && current.mediaId === owner.mediaId && current.loadGeneration === owner.loadGeneration) this.musicVideo?.handlePlaybackError().catch(() => undefined);
    }
    watchMusicVideo(...args: Parameters<MusicVideoController["enter"]>) {
        return this.musicVideo?.enter(...args) ?? Promise.resolve({ status: "cancelled" as const });
    }
    changeVideoQuality(...args: Parameters<MusicVideoController["changeQuality"]>) {
        return this.musicVideo?.changeQuality(...args) ?? Promise.resolve({ status: "cancelled" as const });
    }
    returnToSong(explicitPlay = false) {
        return this.musicVideo?.returnToAudio(explicitPlay) ?? Promise.resolve({ status: "cancelled" as const });
    }
    resumeMusicVideo(...args: Parameters<MusicVideoController["resume"]>) {
        return this.musicVideo?.resume(...args) ?? Promise.resolve({ status: "cancelled" as const });
    }
    cancelVideoRequest() {
        this.musicVideo?.cancelResolving();
    }
    private publishAudioTimeline() {
        this.audioTimelineSerial += 1;
        this.mpvActiveTrackSyncSerial += 1;
        const available = this.audioTimelineAvailable;
        if (available !== this.lastPublishedAudioTimelineAvailable) {
            this.lastPublishedAudioTimelineAvailable = available;
            this.emit(TrackPlayerEvents.AudioTimelineChanged);
            this.qualityReadinessWait?.check();
            return true;
        }
        this.qualityReadinessWait?.check();
        return false;
    }
    private initializeMusicVideo() {
        this.musicVideo = new MusicVideoController({
            sources: new MusicVideoSources(this.pluginManagerService),
            coordinator: this.qualityChangeCoordinator,
            currentSong: () => this.currentMusic,
            owner: () => this.backend?.getRenditionOwner?.() ?? null,
            active: () => this.backend?.getActiveRendition?.() ?? null,
            foreground: () => AppState.currentState === "active",
            audioSettings: () => ({
                quality: this.quality,
                rate: Number(PersistStatus.get("music.rate") ?? 100) / 100,
                wasPlaying:
                    this.playbackIntent.mayAutoPlay() &&
                    ["playing", "buffering"].includes(getDefaultStore().get(musicStateAtom)),
                pausedByUser: this.playbackIntent.isPausedByUser,
            }),
            mayAutoPlay: () => this.playbackIntent.mayAutoPlay(),
            playbackIntentRevision: () => this.playbackIntent.revision,
            repeatCurrentVideo: () => this.repeatMode === MusicRepeatMode.SINGLE,
            claimPlayback: async () => {
                this.notePlayByUser();
                await this.backend.claimPlayback?.();
            },
            restorePauseHold: async () => {
                this.notePauseByUser();
                await this.backend.holdPlayback?.().catch(() => undefined);
            },
            videoNetwork: async (approved) => {
                const state = await Network.getFreshState();
                const network = classifyVideoNetwork(state);
                if (network === "offline") {
                    throw new Error("Video network unavailable");
                }
                if (
                    network === "metered" &&
                    (!this.configService.getConfig("basic.useCelluarNetworkPlay") || !approved)
                ) {
                    throw new Error("Video mobile approval required");
                }
                return network === "unmetered" ? "unmetered" : "allow-metered";
            },
            resumeVideo: (policy) =>
                this.backend.resumeVideo?.(policy) ??
                Promise.reject(new Error("Video unavailable")),
            resumeAudio: () => this.backend.play(),
            admitVideo: (source) =>
                admitMusicVideoSource(source, isMediaHttpAllowed(this.configService)),
            resolveAudio: async (song, quality, current) => {
                if (!getLocalPath(song) && !LocalMusicSheet.isLocalMusic(song)) {
                    const network = await Network.getFreshState();
                    if (
                        !current() ||
                        (network.type === "cellular" &&
                            !this.configService.getConfig("basic.useCelluarNetworkPlay"))
                    ) {
                        throw new Error("Audio network unavailable");
                    }
                }
                let source: IPlugin.IMediaSourceResult | null = null;
                const alternate = getRememberedAlternate(song);
                if (
                    alternate &&
                    getDefaultStore().get(alternateSourceInUseAtom)[getMediaUniqueKey(song)] ===
                        alternate.platform
                ) {
                    const restored = await this.sourceResolver.resolveSourceFromAlternate(
                        alternate,
                        [quality],
                        current,
                    );
                    if (restored && restored !== "inactive") {
                        source = restored.source;
                    }
                }
                if (!current()) {
                    throw new Error("Superseded audio return");
                }
                source ??= await this.sourceResolver.resolveDirectMediaSource(
                    song,
                    undefined,
                    quality,
                );
                if (!current() || !source?.url) {
                    throw new Error("Original audio unavailable");
                }
                return {
                    url: source.url,
                    headers: source.headers,
                    userAgent: source.userAgent || getAppUserAgent(),
                    allowInsecureHttpPlayback: source.allowInsecureHttpPlayback,
                    trustedLocalMediaProxy: source.trustedLocalMediaProxy,
                };
            },
            replace: (request) => {
                if (!this.backend.replaceRendition) {
                    throw new Error("Video unavailable");
                }
                return this.backend.replaceRendition(request);
            },
            cancelNativeWait: () => this.backend?.cancelRenditionTransition?.(),
            waitForNativeScheduling: () => this.backend?.waitForRenditionScheduling?.() ?? Promise.resolve(),
            videoInfo: () =>
                this.backend.getVideoInfo?.() ?? Promise.reject(new Error("Video unavailable")),
            publish: (state) => getDefaultStore().set(musicVideoAtom, state),
            timelineChanged: (blocked) => {
                if (blocked) {
                    this.videoOwnershipSerial += 1;
                }
                // Ownership can change while an audio load already made its
                // timeline unavailable. Notify lyric consumers in that case.
                if (!this.publishAudioTimeline()) {
                    this.emit(TrackPlayerEvents.MusicVideoOwnershipChanged);
                }
                if (blocked) {
                    this.crossfade.onPause();
                    LastfmScrobbler.onPaused();
                } else if (
                    this.audioTimelineAvailable &&
                    getDefaultStore().get(musicStateAtom) === "playing"
                ) {
                    this.crossfade.onPlay();
                    LastfmScrobbler.onResumed();
                }
            },
            saveAudioCheckpoint: (checkpoint) => {
                if (
                    this.currentMusic &&
                    checkpoint.songKey === getMediaUniqueKey(this.currentMusic)
                ) {
                    this.setPersistedPlaybackProgress(checkpoint.positionSeconds, Date.now(), true);
                }
            },
            audioReturned: async (checkpoint, progress) => {
                if (
                    !this.currentMusic ||
                    getMediaUniqueKey(this.currentMusic) !== checkpoint.songKey ||
                    progress.ready !== true
                ) {
                    throw new Error("Audio return superseded");
                }
                setPlayerProgress(progress, this.currentMusic.duration ?? 0);
                this.setPersistedPlaybackProgress(checkpoint.positionSeconds, Date.now(), true);
            },
            videoActivated: () => {
                this.syncPreparedNextTrack("mv-activated");
            },
        });
    }

    private mpvTrackTransitionGate = new MpvTrackTransitionGate();
    private mpvManualSkipTransition: IMpvManualSkipTransition | null = null;
    // 播放队列索引map
    private playListIndexMap = createMediaIndexMap([] as IMusic.IMusicItem[]);

    private static maxMusicQueueLength = 10000;
    private static halfMaxMusicQueueLength = 5000;
    private static progressPersistIntervalMs = 10_000;
    /** mpv 自然结束处理的兜底超时，防止取源挂起后永远不再切歌 */
    private static mpvNaturalEndTimeoutMs = 30000;
    /** 自然结束续播时，最多连续跳过几首取不到音源的歌 */
    private static mpvNaturalEndMaxSourceRetries = 3;
    /** 原生自动切歌后向前补充多少首已解析音源，维持 prepared-next runway */
    private static mpvSourceLookaheadSize = 3;
    private static sourceRecoveryCooldownMs = 30000;
    private static sourceRecoveryAttemptRetentionMs = 10 * 60 * 1000;
    private static sourceRecoveryAttemptMaxEntries = 256;
    private static toggleRepeatMapping = {
        [MusicRepeatMode.SHUFFLE]: MusicRepeatMode.SINGLE,
        [MusicRepeatMode.SINGLE]: MusicRepeatMode.QUEUE,
        [MusicRepeatMode.QUEUE]: MusicRepeatMode.SHUFFLE,
    };
    constructor() {
        super();
    }

    public get previousMusic() {
        const currentMusic = this.currentMusic;
        if (!currentMusic) {
            return null;
        }

        return this.getPlayListMusicAt(this.currentIndex - 1);
    }

    public get currentMusic() {
        return getDefaultStore().get(currentMusicAtom);
    }

    public getProgressSnapshot() {
        return getDefaultStore().get(progressSnapshotAtom);
    }

    public get nextMusic() {
        const currentMusic = this.currentMusic;
        if (!currentMusic) {
            return null;
        }

        return this.getPlayListMusicAt(this.currentIndex + 1);
    }

    public get repeatMode() {
        return getDefaultStore().get(repeatModeAtom);
    }

    public get quality() {
        return getDefaultStore().get(qualityAtom);
    }

    public get playList() {
        return getDefaultStore().get(playListAtom);
    }

    public get playLaterQueue() {
        return getDefaultStore().get(playLaterQueueAtom);
    }

    public get playerAdapter() {
        if (!this.backend) {
            this.lockBackend();
        }
        return this.backend;
    }

    public get isReady() {
        return getDefaultStore().get(playerReadyAtom);
    }

    public setReady(ready: boolean) {
        getDefaultStore().set(playerReadyAtom, ready);
    }

    injectDependencies(
        configService: IAppConfig,
        musicHistoryService: IMusicHistory,
        pluginManager: IPluginManager,
    ): void {
        this.configService = configService;
        this.musicHistoryService = musicHistoryService;
        this.pluginManagerService = pluginManager;
        this.initializeMusicVideo();
    }

    lockBackend() {
        // 只有 mpv 一个后端。保留这个方法是因为它同时承担「首次绑定」与
        // 「重新绑定时清理旧监听」两件事，调用点分布在启动与恢复路径上。
        const nextBackend = resolvePlayerAdapter();
        if (this.backend && this.backend !== nextBackend) {
            this.disposeServiceListeners();
        }
        this.backend = nextBackend;
    }

    private disposeServiceListeners() {
        this.backendListenerLifecycle.dispose();
    }

    private addBackendListener(
        event: PlayerAdapterEvent,
        listener: (...args: any[]) => void,
    ) {
        this.backendListenerLifecycle.add(() =>
            this.backend.addEventListener(event, listener),
        );
    }

    async setupTrackPlayer() {
        this.lockBackend();
        const rate = PersistStatus.get("music.rate");
        const musicQueue = PersistStatus.get("music.playList");
        const playLaterQueue = PersistStatus.get("music.playLaterQueue");
        const repeatMode = PersistStatus.get("music.repeatMode");
        const progress = PersistStatus.get("music.progress");
        const progressSavedAt = PersistStatus.get("music.progressSavedAt");
        let track = PersistStatus.get("music.musicItem"); // <--- 改为 let
        const quality =
            PersistStatus.get("music.quality") ||
            this.configService.getConfig("basic.defaultPlayQuality") ||
            "standard";
        getDefaultStore().set(qualityAtom, quality as IMusic.IQualityKey);

        await this.backend.setVolume(1);
        this.crossfade.reset();
        // 离线期间攒下的 scrobble 在这里补交一次。
        LastfmScrobbler.flush().catch(() => undefined);
        // 状态恢复
        if (rate) {
            await this.backend.setRate(+rate / 100);
        }
        if (typeof progressSavedAt === "number") {
            this.lastProgressPersistedAt = progressSavedAt;
            this.lastProgressPersistedPosition =
                this.normalizeProgress(progress) ?? 0;
        }
        if (repeatMode) {
            getDefaultStore().set(
                repeatModeAtom,
                repeatMode as MusicRepeatMode,
            );
        }
        await this.syncBackendRepeatMode();

        if (musicQueue && Array.isArray(musicQueue)) {
            this.addAll(
                musicQueue,
                undefined,
                repeatMode === MusicRepeatMode.SHUFFLE,
            );
        }
        if (playLaterQueue && Array.isArray(playLaterQueue)) {
            this.setPlayLaterQueue(playLaterQueue);
        }
        if (track && !this.isInPlayList(track)) {
            this.add(track);
        }

        if (track && this.isInPlayList(track)) {
            if (!this.configService.getConfig("basic.autoPlayWhenAppStart")) {
                track.isInit = true;
            }
            this.lastPlaybackRestoredAt = Date.now();
            this.lastPlaybackRestoredProgress =
                this.normalizeProgress(progress) ?? 0;
            this.lastPlaybackRestoredMusic = track;
            this.lastPlaybackRestoredQueueLength = this.playList.length;
            // 添加 UA
            track.userAgent = track.userAgent || getAppUserAgent();

            // 异步
            const startupSourceToken = this.qualityChangeCoordinator.begin();
            const startupSeekSerial = this.userSeekSerial;
            this.sourceResolver.requestPluginMediaSource(
                this.pluginManagerService.getByMedia(track),
                track,
                quality,
            )
                .then(async pluginSource => {
                    const newSource = await this.sourceResolver.createPlayableSource(
                        pluginSource,
                        track,
                        quality,
                        "plugin",
                    );
                    if (!newSource?.url) {
                        return;
                    }
                    track.url = newSource?.url || track.url;
                    track.headers = newSource?.headers || track.headers;
                    track.playbackSource =
                        (newSource as Pick<IMusic.IMusicItem, "playbackSource">)
                            .playbackSource || track.playbackSource;
                    track.userAgent = track.userAgent || getAppUserAgent();

                    if (this.qualityChangeCoordinator.isActive(startupSourceToken) && this.audioTimelineAvailable && isSameMediaItem(this.currentMusic, track)) {
                        const resumeSeek =
                            this.userSeekSerial !== startupSeekSerial &&
                            this.lastUserSeekPosition !== null
                                ? this.lastUserSeekPosition
                                : this.normalizeProgress(progress);
                        await this.setTrackSource(
                            track as MusicFreePlayerTrack,
                            false,
                            resumeSeek, false, startupSourceToken,
                        );
                    }
                })
                .catch(err => {
                    errorLog("恢复播放源失败", err?.message ?? err);
                });
            this.setCurrentMusic(track);
        }

        if (this.backendListenerLifecycle.begin()) {
            const updateVideoPermission = () => {
                Promise.resolve(this.backend.setVideoNetworkPermission?.(
                    this.configService.getConfig("basic.useCelluarNetworkPlay") === true,
                )).catch(() => errorLog("同步视频网络许可失败", "Video network permission unavailable"));
            };
            const videoPermission = this.configService.onConfigChanged?.("basic.useCelluarNetworkPlay", updateVideoPermission);
            if (videoPermission) this.backendListenerLifecycle.addCleanup(() => () => videoPermission.remove());
            updateVideoPermission();
            this.addBackendListener("videoNetworkBlocked", owner => this.musicVideo?.handleNetworkBlocked(owner));
            /**
             * 此事件可能会被触发多次（比如直接替换queue） 参考代码：https://github.com/doublesymmetry/KotlinAudio
             */
            this.addBackendListener("trackChanged", async evt => {
                if (this.isForceExiting) {
                    return;
                }
                if (this.shouldIgnoreMpvTrackChangeDuringManualSkip(evt)) {
                    return;
                }
                const syncedMusic = this.syncAdapterCurrentMusic(
                    evt.track,
                    evt.reason,
                    evt.index,
                );
                if (syncedMusic && this.musicVideo?.snapshot.phase !== "audio") {
                    const state = this.musicVideo?.snapshot;
                    if (state && "songKey" in state && state.songKey !== getMediaUniqueKey(syncedMusic)) this.musicVideo?.leaveForSongChange();
                }
                this.publishAudioTimeline();
                trace("播放队列切歌", {
                    index: evt.index,
                    reason: evt.reason,
                    musicId: syncedMusic?.id,
                    platform: syncedMusic?.platform,
                });
                // 历史记录按「激活代次」去重：trackChanged 会因乐观预切换、
                // 原生确认、启动恢复对同一首触发多次。
                const generation = Number(evt.activationGeneration);
                if (
                    syncedMusic &&
                    Number.isFinite(generation) &&
                    generation !== this.lastMpvHistoryGeneration
                ) {
                    this.lastMpvHistoryGeneration = generation;
                    this.musicHistoryService.addMusic(syncedMusic);
                }
                // 稍后播放、自动跳过不喜欢、PlayEnd 事件都由 playEnd 监听里的
                // handleMpvNaturalEnd 统一处理，不在这里重复。
            });

            this.addBackendListener("playEnd", async evt => {
                if (this.isForceExiting) {
                    return;
                }
                if (this.hasActiveMpvManualSkipTransition()) {
                    trace("MPV 手动切歌期间忽略旧自然结束事件", {
                        endedMediaId: evt.endedMediaId,
                        promotedMediaId: evt.promotedMediaId,
                        expectedKey:
                            this.mpvManualSkipTransition?.token.expectedKey,
                    });
                    return;
                }
                if (evt.endedRenditionKind === "mv" && !evt.autoAdvanced && this.repeatMode === MusicRepeatMode.SINGLE) {
                    await this.musicVideo?.replay();
                    return;
                }
                if (evt.endedRenditionKind === "mv" && evt.autoAdvanced) {
                    this.musicVideo?.leaveForSongChange();
                }
                await this.handleMpvNaturalEnd(evt).catch(error => {
                    errorLog("处理 mpv 自然结束失败", error?.message ?? error);
                });
            });

            this.addBackendListener("renditionChanged", () => {
                this.publishAudioTimeline();
                if (this.audioTimelineAvailable && getDefaultStore().get(musicStateAtom) === "playing") {
                    this.crossfade.onPlay();
                    LastfmScrobbler.onResumed();
                }
            });

            this.addBackendListener("remotePlayFromId", ({ mediaId }) => {
                if (this.musicVideo?.snapshot.phase === "audio" && this.audioTimelineAvailable && !this.qualityChangeCoordinator.hasPendingCommit()) return false;
                const song = this.playList.find(item => matchesMpvMediaId(getMediaUniqueKey(item), String(item.id), mediaId));
                if (!song) return false;
                this.play(song).catch(() => errorLog("远程点播未完成", "Playback request failed"));
                return true;
            });

            this.addBackendListener("tracksNeedUpdate", async evt => {
                if (this.isForceExiting) {
                    return;
                }
                await this.resolveAdapterQueuedTracks(evt?.tracks ?? []);
            });

            this.addBackendListener("playbackError", async (e) => {
                if (this.videoOwnsPlayback && (await this.musicVideo?.handlePlaybackError())) {
                    return;
                }
                const serial = this.videoOwnershipSerial;
                const songKey = this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null;
                const recoveryRequest = playbackRecovery.currentRequest();
                this.recordPlaybackError(e);
                errorLog("播放出错", e.message);
                // WARNING: 不稳定，报错的时候有可能track已经变到下一首歌去了
                const currentTrack = await this.backend.getActiveTrack?.();
                if (
                    serial !== this.videoOwnershipSerial ||
                    this.videoOwnsPlayback ||
                    songKey !== (this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null)
                ) {
                    return;
                }
                if (this.shouldIgnoreMpvPlaybackErrorDuringManualSkip(currentTrack)) {
                    return;
                }
                if (currentTrack?.isInit) {
                    // HACK: 避免初始失败的情况
                    await this.backend.updateTrack(
                        {
                            ...currentTrack,
                            // @ts-ignore
                            isInit: undefined,
                            userAgent: getAppUserAgent(), // <--- 添加UA
                        } as MusicFreePlayerTrack,
                        0,
                    );
                    return;
                }

                if (e.message && e.message !== "android-io-file-not-found") {
                    trace("播放出错", {
                        message: e.message,
                        code: e.code,
                    });

                    const recovered = await this.recoverCurrentSourceAfterPlaybackError(
                        e,
                        currentTrack as MusicFreePlayerTrack | null,
                    );
                    if (!recovered) {
                        if (
                            serial !== this.videoOwnershipSerial ||
                            this.videoOwnsPlayback ||
                            songKey !== (this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null)
                        ) {
                            return;
                        }
                        const failedMusic = this.currentMusic;
                        if (
                            failedMusic &&
                            currentTrack &&
                            isSameMediaItem(failedMusic, currentTrack as IMusic.IMusicItem)
                        ) {
                            this.reportPlaybackFailure(
                                recoveryRequest,
                                failedMusic,
                                createMediaSourceFailure("backend-error", {
                                    mediaKey: getMediaUniqueKey(failedMusic),
                                    pluginName: failedMusic.platform,
                                    quality: this.quality,
                                }),
                            );
                        }
                        this.handlePlayFail();
                    }
                }
            });

            this.addBackendListener("playbackStateChanged", state => {
                if (this.isForceExiting) {
                    return;
                }
                const normalizedState = normalizeMusicState(state);
                getDefaultStore().set(musicStateAtom, normalizedState);
                // 淡化坡道和收听计时都必须以后端的真实播放状态为准：通知栏、
                // 耳机线控、音频焦点丢失这些暂停根本不经过 TrackPlayer.pause()，
                // 只盯着那个方法会让淡出在暂停期间继续跑到 0，恢复播放后音量
                // 卡在静音上。
                if (normalizedState === "playing" && this.audioTimelineAvailable) {
                    this.crossfade.onPlay();
                    LastfmScrobbler.onResumed();
                } else {
                    this.crossfade.onPause();
                    LastfmScrobbler.onPaused();
                }
                if (
                    normalizedState === "paused" &&
                    !this.shouldSuppressMpvProgressDuringManualSkip() && this.audioTimelineAvailable
                ) {
                    const syncSerial = this.mpvActiveTrackSyncSerial;
                    this.backend
                        .getProgress()
                        .then(adapterProgress => {
                            if (
                                syncSerial !==
                                    this.mpvActiveTrackSyncSerial ||
                                this.shouldSuppressMpvProgressDuringManualSkip() || !this.audioTimelineAvailable
                            ) {
                                return;
                            }
                            const currentProgress = setPlayerProgress(
                                adapterProgress,
                                this.currentMusic?.duration ?? 0,
                            );
                            this.persistPlaybackProgress(
                                currentProgress.position,
                                true,
                            );
                        })
                        .catch(() => undefined);
                }
            });

            this.addBackendListener("progress", adapterProgress => {
                if (this.isForceExiting) {
                    return;
                }
                if (this.shouldSuppressMpvProgressDuringManualSkip()) {
                    return;
                }
                this.syncMpvActiveTrackFromProgress("progress");
                const currentProgress = setPlayerProgress(
                    adapterProgress,
                    this.audioTimelineAvailable ? this.currentMusic?.duration ?? 0 : 0,
                );
                if (!this.audioTimelineAvailable) return;
                this.persistPlaybackProgress(currentProgress.position);
                this.crossfade.onProgress(currentProgress);
                LastfmScrobbler.onProgressTick();
                this.notePlayedAttempt(
                    currentProgress.position,
                    getDefaultStore().get(musicStateAtom),
                );
            });

            this.addBackendListener("playbackSeeked", adapterProgress => {
                if (this.isForceExiting) {
                    return;
                }
                if (this.shouldSuppressMpvProgressDuringManualSkip()) {
                    return;
                }
                const currentProgress = setPlayerProgress(
                    adapterProgress,
                    this.audioTimelineAvailable ? this.currentMusic?.duration ?? 0 : 0,
                );
                if (!this.audioTimelineAvailable) return;
                this.persistPlaybackProgress(currentProgress.position, true);
                this.crossfade.onSeeked(currentProgress);
            });

            this.backendListenerLifecycle.addCleanup(() =>
                DislikeMusic.onUpdated(() => {
                    trace("不喜欢歌曲规则更新，重新同步预备下一首");
                    this.syncPreparedNextTrack("dislike-rules");
                }),
            );

            // mpv 的批量 runway 只在 JS 活着的时候才能补充；进入后台前主动补一次，
            // 尽量让 URL 在冻结前是新鲜的，缩小「后台连播撑不到下次自然切歌」的窗口。
            this.backendListenerLifecycle.addCleanup(() => {
                let lastAppState = AppState.currentState;
                const subscription = AppState.addEventListener(
                    "change",
                    (nextAppState: AppStateStatus) => {
                        if (
                            lastAppState === "active" &&
                            nextAppState.match(/inactive|background/)
                        ) {
                            trace("应用进入后台，补充一次预备下一首", {
                                nextAppState,
                            });
                            this.musicVideo?.onBackground();
                            this.syncPreparedNextTrack("app-background");
                        }
                        lastAppState = nextAppState;
                    },
                );
                return () => subscription.remove();
            });

            this.backendListenerLifecycle.commit();
        }
    }

    /**************** 播放队列 ******************/
    getMusicIndexInPlayList(musicItem?: IMusic.IMusicItem | null) {
        if (!musicItem) {
            return -1;
        }
        return this.playListIndexMap.getIndex(musicItem);
    }

    isInPlayList(musicItem?: IMusic.IMusicItem | null) {
        if (!musicItem) {
            return false;
        }

        return this.playListIndexMap.has(musicItem);
    }

    private replacePlayListMusicIfPresent(
        musicItem: IMusic.IMusicItem,
        persist = true,
    ) {
        const result = replaceQueueItemByIdentity(
            this.playList,
            musicItem,
            isSameMediaItem,
        );
        if (!result.replaced) {
            return false;
        }

        trace("播放列表歌曲字段已更新", {
            musicId: musicItem.id,
            platform: musicItem.platform,
            index: result.index,
            hasUrl: !!musicItem.url,
            hasLocalPath: !!getLocalPath(musicItem),
            hasCencKey: !!musicItem.cek,
        });
        this.setPlayList(result.queue, persist);
        return true;
    }

    getPlayListMusicAt(index: number): IMusic.IMusicItem | null {
        return getWrappedQueueItem(this.playList, index);
    }

    private getWrappedPlayListIndex(index: number) {
        const len = this.playList.length;
        if (len === 0) {
            return -1;
        }
        return ((index % len) + len) % len;
    }

    isPlayListEmpty() {
        return this.playList.length === 0;
    }

    /****** 播放逻辑 *****/
    addAll(
        musicItems: Array<IMusic.IMusicItem>,
        beforeIndex?: number,
        shouldShuffle?: boolean,
    ): void {
        const now = Date.now();
        let newPlayList: IMusic.IMusicItem[] = [];
        let currentPlayList = this.playList;
        const queueMusicItems = musicItems.map((item, index) => ({
            ...item,
            [timeStampSymbol]: now,
            [sortIndexSymbol]: index,
        }));

        if (beforeIndex === undefined || beforeIndex < 0) {
            // 1.1. 添加到歌单末尾，并过滤掉已有的歌曲
            newPlayList = currentPlayList.concat(
                queueMusicItems.filter(item => !this.isInPlayList(item)),
            );
        } else {
            // 1.2. 新的播放列表，插入
            const indexMap = createMediaIndexMap(queueMusicItems);
            const beforeDraft = currentPlayList
                .slice(0, beforeIndex)
                .filter(item => !indexMap.has(item));
            const afterDraft = currentPlayList
                .slice(beforeIndex)
                .filter(item => !indexMap.has(item));

            newPlayList = [...beforeDraft, ...queueMusicItems, ...afterDraft];
        }

        // 如果太长了
        if (newPlayList.length > TrackPlayer.maxMusicQueueLength) {
            newPlayList = this.shrinkPlayListToSize(
                newPlayList,
                beforeIndex ?? newPlayList.length - 1,
            );
        }

        // 2. 如果需要随机
        if (shouldShuffle) {
            newPlayList = shuffle(newPlayList);
        }
        // 3. 设置播放列表
        this.setPlayList(newPlayList);
    }

    add(
        musicItem: IMusic.IMusicItem | IMusic.IMusicItem[],
        beforeIndex?: number,
    ): void {
        this.addAll(
            Array.isArray(musicItem) ? musicItem : [musicItem],
            beforeIndex,
        );
    }

    addNext(musicItem: IMusic.IMusicItem | IMusic.IMusicItem[]): void {
        const shouldAutoPlay = this.isPlayListEmpty() || !this.currentMusic;
        const musicItems = Array.isArray(musicItem) ? musicItem : [musicItem];
        const insertIndex = this.currentIndex + 1;
        const newItems = musicItems.filter(item => !this.isInPlayList(item));

        this.add(musicItems, insertIndex);

        if (!shouldAutoPlay && newItems.length > 0) {
            this.syncAdapterQueueInsert(newItems, insertIndex).catch(error => {
                errorLog("同步下一首队列失败", error?.message ?? error);
            });
        }

        if (shouldAutoPlay) {
            this.play(Array.isArray(musicItem) ? musicItem[0] : musicItem);
        }
    }

    addPlayLater(musicItem: IMusic.IMusicItem | IMusic.IMusicItem[]): void {
        const musicItems = Array.isArray(musicItem) ? musicItem : [musicItem];
        const nextQueue = [...this.playLaterQueue];

        musicItems.forEach(item => {
            if (
                !nextQueue.some(queueItem =>
                    isSameMediaItem(queueItem, item),
                ) &&
                !this.isCurrentMusic(item)
            ) {
                nextQueue.push(item);
            }
        });

        this.setPlayLaterQueue(nextQueue);
        if (!this.currentMusic && nextQueue.length) {
            // 什么都没在放时加稍后播放，就是让它开始放
            this.notePlayByUser();
            this.playNextLaterQueue().catch(error => {
                errorLog("稍后播放启动失败", error?.message ?? error);
            });
        }
    }

    private invalidateQueueUndo() {
        this.queueUndoRecord = null;
        getDefaultStore().set(queueUndoAtom, null);
    }

    private beginQueueEdit() {
        this.invalidateQueueUndo();
        return ++this.queueEditIntent;
    }

    private beginQueuePlaybackIntent() {
        this.invalidateQueueUndo();
        ++this.queuePlaybackIntent;
    }

    private rememberQueueUndo(
        action: IQueueUndoNotice["action"],
        count: number,
        playList: IMusic.IMusicItem[],
        playLaterQueue: IMusic.IMusicItem[],
    ) {
        if (count < 1) {
            return;
        }
        const notice = { id: ++this.queueUndoSequence, action, count };
        this.queueUndoRecord = {
            notice,
            playList,
            playLaterQueue,
            revision: this.queueRevision,
            playbackIntent: this.queuePlaybackIntent,
            currentKey: this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null,
        };
        getDefaultStore().set(queueUndoAtom, notice);
    }

    undoQueueEdit(id: number): boolean {
        const record = this.queueUndoRecord;
        const currentKey = this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null;
        if (
            !record || record.notice.id !== id ||
            record.revision !== this.queueRevision ||
            record.playbackIntent !== this.queuePlaybackIntent ||
            record.currentKey !== currentKey
        ) {
            return false;
        }
        const latest = [...this.playLaterQueue, ...this.playList, ...(this.currentMusic ? [this.currentMusic] : [])];
        this.beginQueueEdit();
        this.setPlayList(restoreQueueSnapshot(record.playList, latest, getMediaUniqueKey));
        this.setPlayLaterQueue(restoreQueueSnapshot(record.playLaterQueue, latest, getMediaUniqueKey));
        return true;
    }

    moveQueueItem(
        musicItem: IMusic.IMusicItem,
        destination: number,
        scope: IPlaybackQueueScope = "normal",
    ): boolean {
        const queue = scope === "later" ? this.playLaterQueue : this.playList;
        const reordered = moveQueueItem(queue, musicItem, destination, isSameMediaItem);
        if (reordered === queue) {
            return false;
        }
        this.beginQueueEdit();
        if (scope === "later") {
            this.setPlayLaterQueue([...reordered]);
        } else {
            this.setPlayList([...reordered]);
        }
        return true;
    }

    moveQueueItemNext(
        musicItem: IMusic.IMusicItem,
        scope: IPlaybackQueueScope = "normal",
    ): boolean {
        if (this.isCurrentMusic(musicItem)) {
            return false;
        }
        if (scope === "later") {
            return this.moveQueueItem(musicItem, 0, "later");
        }
        if (!this.isInPlayList(musicItem)) {
            return false;
        }
        const reordered = moveQueueItemAfterCurrent(this.playList, musicItem, this.currentMusic, isSameMediaItem);
        // Later entries have precedence. Keep that precedence while placing the selected
        // song ahead of them; reorder alone would otherwise not make it the next song.
        const needsPriority = this.playLaterQueue.length > 0;
        const later = needsPriority
            ? [musicItem, ...this.playLaterQueue.filter(item => !isSameMediaItem(item, musicItem))]
            : this.playLaterQueue;
        if (reordered === this.playList && hasSameQueueOrder(later, this.playLaterQueue, isSameMediaItem)) {
            return false;
        }
        this.beginQueueEdit();
        if (reordered !== this.playList) {
            this.setPlayList([...reordered]);
        }
        if (needsPriority) {
            this.setPlayLaterQueue(later);
        }
        return true;
    }

    async removeQueueItemWithUndo(musicItem: IMusic.IMusicItem, scope: IPlaybackQueueScope = "normal") {
        if (scope === "later") {
            this.removePlayLater(musicItem, true);
        } else {
            await this.remove(musicItem, true);
        }
    }

    async clearQueueWithUndo(scope: "later" | "all" = "all") {
        if (scope === "later") {
            this.clearPlayLaterQueue(true);
        } else {
            await this.clearPlayList(true);
        }
    }

    removePlayLater(musicItem: IMusic.IMusicItem, undoable = false): void {
        const before = this.playLaterQueue;
        const after = before.filter(item => !isSameMediaItem(item, musicItem));
        if (before.length === after.length) {
            return;
        }
        this.beginQueueEdit();
        this.setPlayLaterQueue(after);
        if (undoable) {
            this.rememberQueueUndo("remove", before.length - after.length, this.playList, before);
        }
    }

    clearPlayLaterQueue(undoable = false): void {
        const before = this.playLaterQueue;
        this.beginQueueEdit();
        this.setPlayLaterQueue([]);
        if (undoable) {
            this.rememberQueueUndo("clear", before.length, this.playList, before);
        }
    }

    /**
     * 从播放队列删掉一首歌。删的是正在放的那首时，要先跨原生桥查播放状态，决定接着放下一首
     * 还是停下。等的时候队列又被编辑、或者有了新的播放（切歌、暂停、播放别的歌），这次算好的
     * 结果就过时了：不拿它覆盖后来的操作，也不把用户的删除丢掉，按最新的队列和当前歌曲重新
     * 删一次。还没完成的切歌、播放请求优先：等它结束再删，那时它多半已经换了歌，这首只是从
     * 队列里拿掉。
     */
    async remove(musicItem: IMusic.IMusicItem, undoable = false): Promise<void> {
        for (let attempt = 1; attempt <= MAX_QUEUE_REMOVE_ATTEMPTS; attempt += 1) {
            if (
                this.isCurrentMusic(musicItem) &&
                this.hasPendingPlaybackRequest()
            ) {
                await this.waitForPendingPlaybackRequest();
            }
            if ((await this.removeFromPlayListOnce(musicItem, undoable)) === "done") {
                return;
            }
        }
        trace("TrackPlayer.remove 多次被新的操作打断，没有删除", {
            musicId: musicItem.id,
            platform: musicItem.platform,
        });
    }

    /** 有没有还没完成的手动切歌，或 MPV 上还没确认的播放请求 */
    private hasPendingPlaybackRequest() {
        return (
            this.manualSkipGate.isPending ||
            this.hasActiveMpvManualSkipTransition()
        );
    }

    /** 等手动切歌、MPV 上还没确认的播放请求结束（最多几秒），删除不能抢在它们前面换歌 */
    private async waitForPendingPlaybackRequest() {
        for (
            let waited = 0;
            waited < QUEUE_REMOVE_WAIT_LIMIT_MS &&
            this.hasPendingPlaybackRequest();
            waited += QUEUE_REMOVE_WAIT_STEP_MS
        ) {
            await delay(QUEUE_REMOVE_WAIT_STEP_MS);
        }
    }

    /** 按当前的队列和播放状态删一次；查播放状态期间被新的操作打断时返回 superseded */
    private async removeFromPlayListOnce(
        musicItem: IMusic.IMusicItem,
        undoable: boolean,
    ): Promise<"done" | "superseded"> {
        const playList = this.playList;
        const laterQueue = this.playLaterQueue;
        const targetIndex = this.getMusicIndexInPlayList(musicItem);
        if (targetIndex === -1) {
            // 不在队列里，或者后来的操作已经把它拿掉了
            return "done";
        }
        const editIntent = this.beginQueueEdit();
        const revision = this.queueRevision;
        const playbackIntent = this.queuePlaybackIntent;
        const newPlayList = playList.filter((_, index) => index !== targetIndex);
        let currentMusic = this.currentMusic;
        let shouldPlayCurrent: boolean | null = null;
        if (this.currentIndex === targetIndex) {
            currentMusic = newPlayList[targetIndex % newPlayList.length] ?? null;
            let state: PlayerBackendState = "idle";
            if (currentMusic) {
                state = await this.backend.getState().catch(() => "idle" as const);
            }
            if (editIntent !== this.queueEditIntent || revision !== this.queueRevision || playbackIntent !== this.queuePlaybackIntent) {
                return "superseded";
            }
            shouldPlayCurrent =
                !!currentMusic &&
                (state === "playing" ||
                    (state === "buffering" && this.playbackIntent.mayAutoPlay()));
            this.setCurrentMusic(currentMusic);
        }

        this.setPlayList(newPlayList);
        let completion: Promise<void>;
        if (shouldPlayCurrent === true) {
            completion = this.play(currentMusic, true);
        } else if (shouldPlayCurrent === false && (!currentMusic || newPlayList.length === 0)) {
            completion = this.backend.reset();
        } else if (shouldPlayCurrent === false && currentMusic) {
            this.musicVideo?.leaveForSongChange();
            const normalizedCurrent = getDefaultStore().get(currentMusicAtom) ?? currentMusic;
            this.setPersistedPlaybackProgress(0, Date.now(), true);
            PersistStatus.set("music.musicItem", stripEphemeralLocalArtwork(normalizedCurrent));
            setPlayerProgress(
                {
                    position: 0,
                    duration: Number(currentMusic.duration) || 0,
                    buffered: 0,
                },
                Number(currentMusic.duration) || 0,
            );
            completion = (async () => {
                await this.backend.stop().catch(() => undefined);
                await this.syncAdapterQueueRemove(musicItem).catch(error => {
                    errorLog("同步移除队列失败", error?.message ?? error);
                });
            })();
        } else {
            completion = this.syncAdapterQueueRemove(musicItem).catch(error => {
                errorLog("同步移除队列失败", error?.message ?? error);
            });
        }
        if (undoable && editIntent === this.queueEditIntent) {
            this.rememberQueueUndo("remove", 1, playList, laterQueue);
        }
        await completion;
        if (newPlayList.length === 0 && editIntent === this.queueEditIntent) {
            this.clearEmptyQueueSnapshot();
        }
        return "done";
    }

    isCurrentMusic(musicItem?: IMusic.IMusicItem | null) {
        return isSameMediaItem(musicItem, this.currentMusic);
    }

    async retryPlayback(musicItem: IMusic.IMusicItem, quality?: IMusic.IQualityKey) {
        await this.play(musicItem, true, null, quality);
    }

    /**
     * 播放：不传歌曲是接着放当前这首，传了就点这首。应用里、通知栏、锁屏的播放
     * 和点歌都走这里，算用户明确要播；切歌事务自己的装载（带 mpvTransitionOwner）
     * 不算，等待期间的暂停要留着。自动接着放（播完下一首、稍后播放、跳过不喜欢）
     * 用 startPlayback，不改用户意图。
     */
    async play(
        musicItem?: IMusic.IMusicItem | null,
        forcePlay?: boolean,
        mpvTransitionOwner?: IMpvManualSkipTransition | null,
        requestedQuality?: IMusic.IQualityKey,
    ): Promise<void> {
        perfMark("play-request", {
            key: musicItem ? getMediaUniqueKey(musicItem) : "current",
            skip: !!mpvTransitionOwner,
        });
        if (!mpvTransitionOwner && this.musicVideo && this.musicVideo.snapshot.phase !== "audio") {
            if (!musicItem && this.musicVideo.snapshot.phase === "returning") {
                this.notePlayByUser();
                this.musicVideo.playPendingReturn();
                return;
            }
            if (musicItem && this.isCurrentMusic(musicItem)) {
                if (this.musicVideo.checkpoint) {
                    await this.musicVideo.returnToAudio(true); return;
                }
                this.musicVideo.leaveForSongChange();
                forcePlay = true;
            } else if (!musicItem && this.musicVideo.blocksAudioTimeline) {
                // Native suspension can be physically idle but still owns a
                // checkpoint. Let the controller distinguish resume and replay.
                await this.musicVideo.resume(false, true);
                return;
            }
        }
        if (!mpvTransitionOwner) {
            this.notePlayByUser();
            const transition = this.mpvManualSkipTransition;
            if (
                !musicItem &&
                transition &&
                this.isMpvManualSkipTransitionActive(transition)
            ) {
                // 切歌还在等目标的地址时点了播放：接着等，不另起一次取源。新歌
                // 装好后接着放；等不到回到原来那首，也接着放
                this.beginQueuePlaybackIntent();
                transition.resumeOnRollback = true;
                transition.resumeWhenSettled = true;
                trace("切歌等待期间点了播放，收场后接着放", {
                    id: transition.token.id,
                });
                return;
            }
        }
        return this.startPlayback(
            musicItem,
            forcePlay,
            mpvTransitionOwner,
            requestedQuality,
        );
    }

    private async startPlayback(
        musicItem?: IMusic.IMusicItem | null,
        forcePlay?: boolean,
        mpvTransitionOwner?: IMpvManualSkipTransition | null,
        requestedQuality?: IMusic.IQualityKey,
    ): Promise<void> {
        this.beginQueuePlaybackIntent();
        let sourceToken = mpvTransitionOwner?.sourceToken;
        const leavingMvForSongChange = Boolean(musicItem && !this.isCurrentMusic(musicItem));
        const preLeaveMvCheckpoint = leavingMvForSongChange ? this.musicVideo?.checkpoint ?? null : null;
        const preLeaveWasVideo = leavingMvForSongChange && this.videoOwnsPlayback;
        if (leavingMvForSongChange) this.musicVideo?.leaveForSongChange();
        let resolvedSourceQuality: IMusic.IQualityKey | undefined;
        let playedAlternate: IMusic.IMusicItem | null = null;
        let loadingSource = false;
        let ownedMpvTransition: IMpvManualSkipTransition | null = null;
        let sourceResolutionFailure: MediaSourceFailure | null = null;
        let recoveryRequest = playbackRecovery.currentRequest();
        let isPlayRequestActive = () => false;
        if (this.audioTimelineAvailable) {
            this.crossfade.onPlay(); LastfmScrobbler.onResumed();
        }
        try {
            trace("TrackPlayer.play start", {
                backend: this.backend.name,
                musicId: musicItem?.id ?? this.currentMusic?.id,
                platform: musicItem?.platform ?? this.currentMusic?.platform,
                forcePlay,
            });
            // 如果不传参，默认是播放当前音乐
            if (!musicItem) {
                musicItem = this.currentMusic;
            }
            trace("TrackPlayer.play resolved music", {
                backend: this.backend.name,
                musicId: musicItem?.id,
                platform: musicItem?.platform,
                isCurrent: this.isCurrentMusic(musicItem),
            });
            if (!musicItem) {
                throw new Error(PlayFailReason.PLAY_LIST_IS_EMPTY);
            }
            const sourceMusicItem = musicItem;
            const rememberSourceFailure = (
                failure?: MediaSourceFailure | null,
                attemptType: MediaSourceAttemptType = "original",
            ) => {
                if (!failure) {
                    return;
                }
                sourceResolutionFailure = preferUserFacingMediaSourceFailure(
                    sourceResolutionFailure,
                    failure,
                    attemptType,
                );
            };
            const createInvalidSourceError = () => {
                const failure =
                    sourceResolutionFailure ??
                    createMediaSourceFailure("unavailable", {
                        mediaKey: getMediaUniqueKey(sourceMusicItem),
                        pluginName: sourceMusicItem.platform,
                    });
                return new MediaSourceResolutionError(
                    failure.code,
                    PlayFailReason.INVALID_SOURCE,
                    {
                        mediaKey: failure.mediaKey,
                        pluginName: failure.pluginName,
                        quality: failure.quality,
                    },
                    failure.retryable,
                );
            };
            if (!mpvTransitionOwner) {
                this.manualSkipGate.cancelPending();
            }
            const existingMpvTransition = this.mpvManualSkipTransition;
            if (
                existingMpvTransition &&
                this.isMpvManualSkipTransitionActive(
                    existingMpvTransition,
                ) &&
                existingMpvTransition.token.expectedKey ===
                    getMediaUniqueKey(musicItem) &&
                mpvTransitionOwner?.token.id !==
                    existingMpvTransition.token.id
            ) {
                await this.waitForMpvActiveMusic(
                    musicItem,
                    4300,
                    existingMpvTransition,
                );
                return;
            }
            sourceToken ??= this.qualityChangeCoordinator.begin();
            // 确认切歌超时后，confirmMpvManualSkip 会带着同一个事务重载目标歌曲。这次重载
            // 属于原来那次点歌，沿用它的请求：另起一个的话，原来那次点歌回到之前那首后
            // 报的失败会被当成过时的请求丢掉，用户什么提示都看不到
            recoveryRequest =
                mpvTransitionOwner?.recoveryRequest ??
                playbackRecovery.begin();
            const previousMusicBeforePlay = this.currentMusic;
            this.cancelMpvManualSkipTransitionForTarget(
                musicItem,
                "explicit-play",
            );
            if (
                !this.hasActiveMpvManualSkipTransition() &&
                (forcePlay ||
                    !isSameMediaItem(previousMusicBeforePlay, musicItem))
            ) {
                ownedMpvTransition = this.beginMpvManualSkipTransition(
                    musicItem,
                    previousMusicBeforePlay,
                    "explicit-play",
                    { checkpoint: preLeaveMvCheckpoint, wasVideo: preLeaveWasVideo },
                );
                ownedMpvTransition.recoveryRequest = recoveryRequest;
                await this.pauseMpvActiveTrackForTransition(
                    ownedMpvTransition,
                );
                if (
                    !this.isMpvManualSkipTransitionActive(
                        ownedMpvTransition,
                    )
                ) {
                    return;
                }
            }

            const resolvedMusicItem = musicItem;
            const seekToTime = this.resolveResumeSeekTime(resolvedMusicItem);
            const shouldDeferMpvCurrentCommit =
                !!(ownedMpvTransition || mpvTransitionOwner);
            isPlayRequestActive = () => {
                if (!this.qualityChangeCoordinator.isActive((ownedMpvTransition?.sourceToken ?? sourceToken)!)) return false;
                if (ownedMpvTransition) {
                    return this.isMpvManualSkipTransitionActive(
                        ownedMpvTransition,
                    );
                }
                if (mpvTransitionOwner) {
                    return this.isMpvManualSkipTransitionActive(
                        mpvTransitionOwner,
                    );
                }
                return this.isCurrentMusic(resolvedMusicItem);
            };
            const commitProposedMusic = () => {
                this.setCurrentMusic(resolvedMusicItem);
                const proposedProgress = setPlayerProgress(
                    {
                        position: seekToTime ?? 0,
                        duration: resolvedMusicItem.duration || 0,
                        buffered: seekToTime ?? 0,
                    },
                    resolvedMusicItem.duration || 0,
                );
                this.emit(
                    TrackPlayerEvents.ProgressChanged,
                    proposedProgress,
                );
            };

            // 1. 移动网络禁止播放
            const localPath = getLocalPath(musicItem);
            if (
                Network.isCellular &&
                !this.configService.getConfig("basic.useCelluarNetworkPlay") &&
                !LocalMusicSheet.isLocalMusic(musicItem) &&
                !localPath
            ) {
                await this.backend.reset();
                trace("TrackPlayer.play blocked by cellular policy", {
                    musicId: musicItem.id,
                    platform: musicItem.platform,
                });
                throw new Error(PlayFailReason.FORBID_CELLUAR_NETWORK_PLAY);
            }

            // 1.5 播放本地文件需要音频读取权限。
            // targetSdk 36 下 READ_MEDIA_AUDIO 是新的运行时权限，不会从旧版的
            // READ_EXTERNAL_STORAGE 自动继承；此前只有本地音乐页的「扫描」按钮
            // 申请过，所以从旧版升级的用户点播本地歌曲只会拿到一个没有任何解释的
            // Source error。这里在真正取源之前补一次授权检查。系统音乐库扫进来的
            // content://media URI 同样要这个权限（撤销后列表里的歌点了要能重新授权）。
            if (
                (await needsAudioReadPermissionToPlay(localPath)) &&
                !(await ensureAndroidAudioReadPermission())
            ) {
                await this.backend.reset();
                trace("TrackPlayer.play blocked by missing audio permission", {
                    musicId: musicItem.id,
                    platform: musicItem.platform,
                });
                throw new Error(PlayFailReason.MISSING_AUDIO_PERMISSION);
            }

            // 2. 如果是当前正在播放的音频
            const isCurrentMusic = this.isCurrentMusic(musicItem);
            const shouldUseCurrentFastPath = isCurrentMusic && !forcePlay;
            if (isCurrentMusic && !shouldUseCurrentFastPath) {
                trace("TrackPlayer.play bypass current fast path", {
                    backend: this.backend.name,
                    musicId: musicItem.id,
                    platform: musicItem.platform,
                    forcePlay,
                });
            }
            if (shouldUseCurrentFastPath) {
                // 获取底层播放器中的当前 track
                trace("TrackPlayer.play current branch getActiveTrack start", {
                    backend: this.backend.name,
                });
                const currentTrack = await this.backend.getActiveTrack?.();
                trace("TrackPlayer.play current branch getActiveTrack end", {
                    hasTrack: !!currentTrack,
                    trackUrl: currentTrack?.url,
                    trackId: currentTrack?.id,
                    trackPlatform: currentTrack?.platform,
                });
                // 2.1 如果当前有源
                if (
                    currentTrack?.url &&
                    isSameMediaItem(
                        musicItem,
                        currentTrack as IMusic.IMusicItem,
                    )
                ) {
                    if (forcePlay) {
                        // 2.1.1 强制重新开始
                        await this.seekTo(0);
                    } else if (seekToTime) {
                        const currentProgress = await this.backend
                            .getProgress()
                            .catch(() => null);
                        if (!currentProgress || currentProgress.position < 1) {
                            await this.seekTo(seekToTime);
                        }
                    }
                    const currentState = await this.backend.getState();
                    if (currentState === "stopped" || currentState === "idle") {
                        loadingSource = true;
                        await this.setTrackSource(
                            currentTrack,
                            true,
                            seekToTime, false, ownedMpvTransition?.sourceToken ?? sourceToken,
                        );
                        loadingSource = false;
                    }
                    if (
                        currentState !== "playing" &&
                        this.playbackIntent.mayAutoPlay()
                    ) {
                        // 2.1.2 恢复播放。自动接着放（单曲循环重播等）时用户
                        // 暂停着、或系统打断着就不放；用户点的播放已经记成要播
                        loadingSource = true;
                        await this.backend.play();
                        loadingSource = false;
                    }
                    // 这种情况下，播放队列和当前歌曲都不需要变化
                    return;
                }
                // 2.2 其他情况：重新获取源
            }

            // 3. 如果没有在播放列表中，添加到队尾；同时更新列表状态
            const inPlayList = this.isInPlayList(musicItem);
            if (!inPlayList) {
                this.add(musicItem);
            } else {
                this.replacePlayListMusicIfPresent(musicItem);
            }

            // 4. 更新列表状态和当前音乐
            if (!shouldDeferMpvCurrentCommit) {
                commitProposedMusic();
            }

            // 5. 获取音源
            let track: IMusic.IMusicItem;

            // 5.1 通过插件获取音源
            const plugin = this.pluginManagerService.getByName(
                musicItem.platform,
            );
            // 5.2 获取音质排序
            const qualityOrder = requestedQuality ? [requestedQuality] : getQualityOrder(
                this.configService.getConfig("basic.defaultPlayQuality") ??
                    "standard",
                this.configService.getConfig("basic.playQualityOrder") ?? "asc",
            );
            // 5.3 插件返回音源
            let source: IPlugin.IMediaSourceResult | null = null;
            // 切歌兜底：预取时已经超时的来源不再重问（见 TimedOutSources）
            const timedOutSources = (mpvTransitionOwner ?? ownedMpvTransition)
                ?.timedOutSources;
            for (let quality of qualityOrder) {
                if (isPlayRequestActive()) {
                    trace("TrackPlayer.play getMediaSource start", {
                        musicId: musicItem.id,
                        platform: musicItem.platform,
                        quality,
                    });
                    let candidate: IPlugin.IMediaSourceResult | null = null;
                    let timedOut = false;
                    try {
                        // 有期限地等插件（见 requestPluginMediaSource）。超时后走
                        // 下面的失败分支继续推进；迟到的结果由 isPlayRequestActive()
                        // 挡住，不会回写状态。
                        candidate = await this.sourceResolver.requestPluginMediaSource(
                            plugin,
                            musicItem,
                            quality,
                            timedOutSources,
                        );
                    } catch (error) {
                        timedOut = error instanceof MediaSourceTimeoutError;
                        rememberSourceFailure(
                            classifyMediaSourceFailure(error, {
                                mediaKey: getMediaUniqueKey(musicItem),
                                pluginName: plugin?.name ?? musicItem.platform,
                                quality,
                            }),
                        );
                    }
                    trace("TrackPlayer.play getMediaSource end", {
                        musicId: musicItem.id,
                        platform: musicItem.platform,
                        quality,
                        hasSource: !!candidate?.url,
                    });
                    if (!candidate?.url) {
                        rememberSourceFailure(
                            getMediaSourceResultFailure(
                                candidate,
                                {
                                    mediaKey: getMediaUniqueKey(musicItem),
                                    pluginName:
                                        plugin?.name ?? musicItem.platform,
                                    quality,
                                },
                                "unavailable",
                            ),
                        );
                    }
                    // Access rejection is shared by all qualities of this provider.
                    // 没回应也一样：不再逐个音质各等一遍。
                    if (
                        !candidate?.url &&
                        (timedOut || isProviderAccessFailure(sourceResolutionFailure))
                    ) {
                        break;
                    }
                    // 5.3.1 获取到真实源
                    if (candidate?.url) {
                        if (this.sourceResolver.isUnsupportedEncryptedSource(candidate)) {
                            rememberSourceFailure(
                                createMediaSourceFailure(
                                    "encrypted-unsupported",
                                    {
                                        mediaKey:
                                            getMediaUniqueKey(musicItem),
                                        pluginName:
                                            plugin?.name ??
                                            musicItem.platform,
                                        quality,
                                    },
                                ),
                            );
                            continue;
                        }
                        source = await this.sourceResolver.createPlayableSource(
                            candidate,
                            musicItem,
                            quality,
                            "plugin",
                        );
                        if (source?.url) {
                            resolvedSourceQuality = source.quality ?? quality;
                            break;
                        }
                        rememberSourceFailure(
                            getMediaSourceResultFailure(
                                source,
                                {
                                    mediaKey: getMediaUniqueKey(musicItem),
                                    pluginName:
                                        plugin?.name ?? musicItem.platform,
                                    quality,
                                },
                                "source-rejected",
                            ),
                        );
                    }
                } else {
                    // 5.3.2 已经切换到其他歌曲了，
                    return;
                }
            }

            if (!isPlayRequestActive()) {
                return;
            }
            if (!source) {
                // 如果有source
                if (musicItem.source) {
                    for (let quality of qualityOrder) {
                        const legacyQuality = convertToLegacyQuality(quality);
                        const directSource =
                            musicItem.source[quality] ??
                            (legacyQuality
                                ? musicItem.source[legacyQuality]
                                : undefined);
                        if (directSource?.url) {
                            if (
                                this.sourceResolver.isUnsupportedEncryptedSource(directSource)
                            ) {
                                rememberSourceFailure(
                                    createMediaSourceFailure(
                                        "encrypted-unsupported",
                                        {
                                            mediaKey:
                                                getMediaUniqueKey(musicItem),
                                            pluginName: musicItem.platform,
                                            quality,
                                        },
                                    ),
                                );
                                continue;
                            }
                            source = await this.sourceResolver.createPlayableSource(
                                directSource,
                                musicItem,
                                quality,
                                "embedded-cache",
                            );
                            if (source?.url) {
                                resolvedSourceQuality = source.quality ?? quality;
                                break;
                            }
                            rememberSourceFailure(
                                getMediaSourceResultFailure(
                                    source,
                                    {
                                        mediaKey:
                                            getMediaUniqueKey(musicItem),
                                        pluginName: musicItem.platform,
                                        quality,
                                    },
                                    "source-rejected",
                                ),
                            );
                        }
                    }
                }
                // 5.4 没有返回源：到其他来源找同一个录音（默认开启，可在基本设置里关掉）
                if (!source && !musicItem.url) {
                    if (
                        this.configService.getConfig(
                            "basic.tryChangeSourceWhenPlayFail",
                        ) ?? true
                    ) {
                        // 找其他来源出了问题也不能盖掉原来源的失败原因
                        const alternate = await this.sourceResolver.resolveAlternateSource(
                            musicItem,
                            qualityOrder,
                            isPlayRequestActive,
                            rememberSourceFailure,
                            timedOutSources,
                        ).catch(error => {
                            errorLog(
                                "查找其他来源失败",
                                error?.message ?? error,
                            );
                            return null;
                        });
                        if (alternate === "inactive") {
                            // 5.4.2 已经切换到其他歌曲了
                            return;
                        }
                        if (alternate) {
                            source = alternate.source;
                            resolvedSourceQuality = alternate.quality;
                            playedAlternate = alternate.musicItem;
                        }
                    }
                    if (!source) {
                        throw createInvalidSourceError();
                    }
                } else if (!source && musicItem.url) {
                    const directSource = {
                        url: musicItem.url,
                        ekey: musicItem.ekey,
                        cek: musicItem.cek,
                    };
                    if (this.sourceResolver.isUnsupportedEncryptedSource(directSource)) {
                        rememberSourceFailure(
                            createMediaSourceFailure(
                                "encrypted-unsupported",
                                {
                                    mediaKey: getMediaUniqueKey(musicItem),
                                    pluginName: musicItem.platform,
                                },
                            ),
                        );
                    } else {
                        source = await this.sourceResolver.createPlayableSource(
                            directSource,
                            musicItem,
                            undefined,
                            "direct",
                        );
                        if (!source?.url) {
                            rememberSourceFailure(
                                getMediaSourceResultFailure(
                                    source,
                                    {
                                        mediaKey:
                                            getMediaUniqueKey(musicItem),
                                        pluginName: musicItem.platform,
                                    },
                                    "source-rejected",
                                ),
                            );
                        }
                    }
                }
            }

            if (!source?.url) {
                throw createInvalidSourceError();
            }
            if (this.sourceResolver.isUnsupportedEncryptedSource(source)) {
                rememberSourceFailure(
                    createMediaSourceFailure("encrypted-unsupported", {
                        mediaKey: getMediaUniqueKey(musicItem),
                        pluginName: musicItem.platform,
                        quality: source.quality,
                    }),
                );
                throw createInvalidSourceError();
            }

            if (shouldDeferMpvCurrentCommit) {
                if (!isPlayRequestActive()) {
                    return;
                }
                commitProposedMusic();
            }

            // 6. 特殊类型源
            if (getUrlExt(source.url) === ".m3u8") {
                // @ts-ignore
                source.type = "hls";
            }
            // 7. 合并结果
            track = this.mergeTrackSource(
                musicItem,
                source,
            ) as IMusic.IMusicItem;

            track.userAgent = track.userAgent || getAppUserAgent();


            trace("获取音源成功", {
                sourceType: this.getDiagnosticUrlType(source.url),
                encrypted: Boolean(source.ekey && source.cek),
                backend: this.backend.name,
            });
            // 9. 设置音源。等待期间用户暂停过、或者系统打断着，装好不自动播
            //    （setTrackSource 里问 playbackIntent）
            loadingSource = true;
            await this.setTrackSource(
                track as MusicFreePlayerTrack,
                true,
                seekToTime,
                false,
                ownedMpvTransition?.sourceToken ?? sourceToken,
            );
            loadingSource = false;
            if (
                mpvTransitionOwner &&
                !this.isMpvManualSkipTransitionActive(mpvTransitionOwner)
            ) {
                return;
            }
            if (
                ownedMpvTransition &&
                this.isMpvManualSkipTransitionActive(ownedMpvTransition)
            ) {
                const confirmed = await this.confirmMpvManualSkip(
                    musicItem,
                    "explicit-play",
                    ownedMpvTransition,
                );
                if (confirmed) {
                    this.completeMpvManualSkipTransition(
                        ownedMpvTransition,
                        "explicit-play",
                    );
                } else {
                    await this.rollbackMpvManualSkipTransition(
                        ownedMpvTransition,
                        "explicit-play-timeout",
                    );
                    this.reportPlaybackFailure(recoveryRequest, musicItem, createMediaSourceFailure("backend-error", {
                        mediaKey: getMediaUniqueKey(musicItem),
                        pluginName: musicItem.platform,
                    }));
                    return;
                }
            }

            if (playbackRecovery.currentRequest() === recoveryRequest && this.isCurrentMusic(musicItem)) {
                const resolvedQuality = source.quality ?? resolvedSourceQuality;
                if (resolvedQuality) {
                    this.setQuality(resolvedQuality);
                } else {
                    getDefaultStore().set(resolvedQualityAtom, undefined);
                }
                this.noteAlternateInUse(musicItem, playedAlternate);
            }
            const supplementalInfoPromise = this.updateSupplementalMusicInfo(
                musicItem,
                track,
            );
            if (mpvTransitionOwner) {
                supplementalInfoPromise.catch(error => {
                    errorLog(
                        "切歌后补充歌曲信息失败",
                        error?.message ?? error,
                    );
                });
                return;
            }
            await supplementalInfoPromise;
        } catch (e: any) {
            const requestWasActive = isPlayRequestActive();
            const transitionToRollback =
                ownedMpvTransition &&
                this.isMpvManualSkipTransitionActive(ownedMpvTransition)
                    ? ownedMpvTransition
                    : mpvTransitionOwner &&
                        this.isMpvManualSkipTransitionActive(
                            mpvTransitionOwner,
                        )
                        ? mpvTransitionOwner
                        : null;
            if (transitionToRollback) {
                await this.rollbackMpvManualSkipTransition(
                    transitionToRollback,
                    "explicit-play-error",
                ).catch(() => undefined);
            }
            this.recordPlaybackError(e);
            const message = e?.message;
            trace(
                "TrackPlayer.play error",
                {
                    backend: this.backend.name,
                    message,
                    stack: e?.stack,
                },
                "error",
            );
            if (
                message ===
                "The player is not initialized. Call setupPlayer first."
            ) {
                await this.backend.setup();
                this.startPlayback(musicItem, forcePlay, null, requestedQuality);
            } else if (message === PlayFailReason.FORBID_CELLUAR_NETWORK_PLAY) {
                this.emit(TrackPlayerEvents.CellularPlayForbidden);
            } else if (message === PlayFailReason.MISSING_AUDIO_PERMISSION) {
                // 不要走 handlePlayFail：那会自动跳到下一首，而队列里的其他本地
                // 歌曲同样会因为缺权限失败，结果是把整个队列快速跳完。
                this.emit(TrackPlayerEvents.LocalAudioPermissionRequired);
            } else if (message === PlayFailReason.INVALID_SOURCE) {
                trace("音源为空，播放失败");
                this.lastInvalidSourceKey = musicItem
                    ? getMediaUniqueKey(musicItem)
                    : null;
                const failure = classifyMediaSourceFailure(e, {
                    mediaKey: musicItem ? getMediaUniqueKey(musicItem) : undefined,
                    pluginName: musicItem?.platform,
                });
                if (requestWasActive && musicItem) {
                    this.reportPlaybackFailure(recoveryRequest, musicItem, failure);
                }
                this.emit(TrackPlayerEvents.MediaSourceFailed, failure);
                await this.handlePlayFail();
            } else if (message === PlayFailReason.PLAY_LIST_IS_EMPTY) {
                // 队列是空的，不应该出现这种情况
            } else if (loadingSource && requestWasActive && musicItem) {
                this.reportPlaybackFailure(recoveryRequest, musicItem, createMediaSourceFailure("backend-error", {
                    mediaKey: getMediaUniqueKey(musicItem),
                    pluginName: musicItem.platform,
                    quality: requestedQuality,
                }));
            }
        }
    }

    private async updateSupplementalMusicInfo(
        musicItem: IMusic.IMusicItem,
        track: IMusic.IMusicItem,
    ) {
        const plugin = this.pluginManagerService.getByName(musicItem.platform);
        let info: Partial<IMusic.IMusicItem> | null = null;
        try {
            info =
                (await plugin?.methods?.getMusicInfo?.(musicItem)) ?? null;
            if (
                (typeof info?.url === "string" && info.url.trim() === "") ||
                (info?.url && typeof info.url !== "string")
            ) {
                delete info.url;
            }
        } catch {}

        if (!info || !this.isCurrentMusic(musicItem)) {
            return;
        }
        const metadataMusic = this.mergeTrackSource(
            musicItem,
            info,
        ) as IMusic.IMusicItem;
        const mergedTrack = this.mergeTrackSource(track, info);
        mergedTrack.userAgent = mergedTrack.userAgent || getAppUserAgent();
        this.replacePlayListMusicIfPresent(metadataMusic, false);
        getDefaultStore().set(
            currentMusicAtom,
            mergedTrack as IMusic.IMusicItem,
        );
        await this.backend.updateTrack({
            ...mergedTrack,
            musicItem: metadataMusic,
        } as unknown as MusicFreePlayerTrack);
    }

    async pause(): Promise<void> {
        this.notePauseByUser();
        Promise.resolve(this.backend?.holdPlayback?.()).catch(() =>
            errorLog("同步暂停意图失败", "Playback hold unavailable"),
        );
        this.crossfade.onPause();
        LastfmScrobbler.onPaused();
        await this.backend.pause();
    }

    /**
     * 记下用户主动暂停。切歌还在等目标的地址时，切歌开始时已经把原来那首暂停
     * 了，这次暂停后端看不出来：回滚回原来那首不再接着放，之前要求的“收场后
     * 接着放”也作废。新歌装好保持暂停由 playbackIntent 管。
     */
    private notePauseByUser() {
        this.beginQueuePlaybackIntent();
        this.playbackIntent.pause();
        const transition = this.mpvManualSkipTransition;
        if (transition && this.isMpvManualSkipTransitionActive(transition)) {
            transition.resumeOnRollback = false;
            transition.resumeWhenSettled = false;
        }
    }

    /**
     * 通知栏、锁屏、耳机、蓝牙上的暂停，拔耳机，系统永久收回音频焦点。原生已经
     * 先停下，并拦住了自动出声；这里同样记成用户主动暂停。没在放的话只记意图：
     * 闲置时再发暂停，会把已经关掉的播放通知拉回来。
     */
    async pauseByExternalRequest(reason: "remote" | "noisy" | "focus-loss") {
        this.notePauseByUser();
        const state = await this.backend.getState().catch(() => null);
        trace("外部暂停", { reason, state });
        if (
            !this.hasActiveMpvManualSkipTransition() &&
            (state === null ||
                state === "idle" ||
                state === "stopped" ||
                state === "ended" ||
                state === "error")
        ) {
            return;
        }
        this.crossfade.onPause();
        LastfmScrobbler.onPaused();
        await this.backend.pause();
    }

    /**
     * 系统临时收回音频焦点（来电、短视频等）。原生已经停下，打断期间拦住一切
     * 自动出声；这里记下来，自动播放、补偿、回滚都先问 playbackIntent。
     */
    handleSystemInterruptionBegan() {
        this.playbackIntent.interrupt();
        trace("系统临时打断开始", {
            pausedByUser: this.playbackIntent.isPausedByUser,
            skipping: this.hasActiveMpvManualSkipTransition(),
        });
    }

    /**
     * 系统还回音频焦点：打断前、打断期间都没有主动暂停的接着放。切歌还没收场
     * 的交给切歌：新歌装好，或者回滚回原来那首之后接着放。
     */
    async handleSystemInterruptionEnded() {
        if (!this.playbackIntent.endInterruption()) {
            trace("系统打断结束，保持暂停", {
                pausedByUser: this.playbackIntent.isPausedByUser,
            });
            return;
        }
        const transition = this.mpvManualSkipTransition;
        if (transition && this.isMpvManualSkipTransitionActive(transition)) {
            transition.resumeWhenSettled = true;
            trace("系统打断结束，切歌收场后接着放", {
                id: transition.token.id,
            });
            return;
        }
        if (!this.currentMusic) {
            return;
        }
        const state = await this.backend.getState().catch(() => null);
        if (
            (state !== "paused" && state !== "buffering" && state !== "ready") ||
            !this.playbackIntent.mayAutoPlay() ||
            this.hasActiveMpvManualSkipTransition()
        ) {
            trace("系统打断结束，不用接着放", { state });
            return;
        }
        trace("系统打断结束，接着放", { state });
        if (this.musicVideo?.blocksAudioTimeline) {
            await this.musicVideo.resume(false, false);
            return;
        }
        await this.backend.play();
    }

    /** 用户明确要播：记下意图，并让原生解除外部暂停、系统打断对自动出声的拦截 */
    private notePlayByUser() {
        this.playbackIntent.play();
        Promise.resolve(this.backend.claimPlayback?.()).catch(error => {
            errorLog("解除播放拦截失败", error?.message ?? error);
        });
    }

    async stopByExternalRequest() {
        this.notePauseByUser();
        Promise.resolve(this.backend?.holdPlayback?.()).catch(() => undefined);
        const checkpoint = this.musicVideo?.checkpoint ?? null;
        if (this.musicVideo && this.musicVideo.snapshot.phase !== "audio") {
            this.musicVideo.leaveForSongChange();
        }
        this.qualityChangeCoordinator.begin();
        this.manualSkipGate.cancelPending();
        this.cancelMpvManualSkipTransition("remote-stop");
        if (
            checkpoint &&
            this.currentMusic &&
            getMediaUniqueKey(this.currentMusic) === checkpoint.songKey
        ) {
            const restored = setPlayerProgress(
                {
                    position: checkpoint.positionSeconds,
                    duration: Number(this.currentMusic.duration) || 0,
                    buffered: checkpoint.positionSeconds,
                },
                Number(this.currentMusic.duration) || 0,
            );
            this.emit(TrackPlayerEvents.ProgressChanged, restored);
            this.setPersistedPlaybackProgress(
                checkpoint.positionSeconds,
                Date.now(),
                true,
            );
        }
        this.crossfade.onPause();
        LastfmScrobbler.onPaused();
        await this.backend.stop().catch(() => undefined);
    }

    /**
     * Android Auto 等在原生里直接点了歌（不经过 play()）：原生已经解除拦截，
     * 这里把意图也记成要播。
     */
    notePlayRequestedFromOutside() {
        this.playbackIntent.play();
    }

    async prepareForAppExit(): Promise<void> {
        if (this.isForceExiting) {
            return;
        }
        this.isForceExiting = true;
        this.qualityIntentSerial += 1;
        this.qualityReadinessWait?.cancel();
        const exitSongSerial = this.currentSongSerial;
        const exitVideoSerial = this.videoOwnershipSerial;
        this.crossfade.dispose();
        // 退出前把当前这首结算掉，够阈值的话至少能进离线队列，下次启动补交。
        LastfmScrobbler.onPlaybackStopped();

        const currentMusic = this.currentMusic;
        if (currentMusic && this.canReadAudioClockFor(currentMusic)) {
            const owner = this.backend.getRenditionOwner?.() ?? null;
            const active = this.backend.getActiveRendition?.() ?? null;
            const clockStillOwned = () =>
                exitSongSerial === this.currentSongSerial &&
                exitVideoSerial === this.videoOwnershipSerial &&
                this.canReadAudioClockFor(currentMusic) &&
                this.sameAudioRendition(owner, this.backend.getRenditionOwner?.() ?? null) &&
                this.sameAudioRendition(active, this.backend.getActiveRendition?.() ?? null);
            let progress = getDefaultStore().get(progressAtom);
            let sampleUsable = true;
            try {
                const sample = await this.backend.getProgress();
                sampleUsable = clockStillOwned() && sample.ready !== false;
                if (sampleUsable) {
                    progress = normalizeAdapterProgress(
                        sample,
                        currentMusic.duration ?? 0,
                    );
                    if (progress.position > 0) {
                        setPlayerProgress(progress, currentMusic.duration ?? 0);
                    }
                }
            } catch {
                // Use the last UI progress if the native player is already stopping.
            }

            if (sampleUsable && progress.position > 0 && clockStillOwned()) {
                PersistStatus.set(
                    "music.musicItem",
                    stripEphemeralLocalArtwork(currentMusic),
                );
                this.persistPlaybackProgress(progress.position, true);
            }
        }
        this.disposeServiceListeners();
    }

    toggleRepeatMode(): void {
        this.setRepeatMode(TrackPlayer.toggleRepeatMapping[this.repeatMode]);
    }

    // 清空播放队列
    private clearEmptyQueueSnapshot() {
        if (this.playList.length || this.playLaterQueue.length || this.currentMusic) return;
        PersistStatus.set("music.musicItem", undefined);
        this.setPersistedPlaybackProgress(0);
        this.backend.clearWidgetSnapshot?.().catch(() => undefined);
    }

    async clearPlayList(undoable = false): Promise<void> {
        const before = this.playList;
        const later = this.playLaterQueue;
        const editIntent = this.beginQueueEdit();
        this.beginQueuePlaybackIntent();
        playbackRecovery.begin();
        this.manualSkipGate.cancelPending();
        this.cancelMpvManualSkipTransition("clear-playlist");
        this.musicVideo?.leaveForSongChange();
        this.setPlayList([]);
        this.setPlayLaterQueue([]);
        this.setCurrentMusic(null);
        // setCurrentMusic(null) also records a track change when clearing a live queue.
        const clearedPlaybackIntent = this.queuePlaybackIntent;
        await this.backend.reset();
        if (editIntent !== this.queueEditIntent || clearedPlaybackIntent !== this.queuePlaybackIntent || this.playList.length || this.playLaterQueue.length) {
            return;
        }
        this.clearEmptyQueueSnapshot();
        if (undoable) {
            this.rememberQueueUndo("clear", before.length + later.length, before, later);
        }
    }

    async skipToNext(intentEnqueuedAt?: number): Promise<void> {
        this.beginQueuePlaybackIntent();
        // 上一首、下一首都是要播：暂停时按下一首会放下一首。按的时候就记下，
        // 排在后面的暂停照样作数
        this.notePlayByUser();
        return this.manualSkipGate.run(token => {
            if (this.shouldDropStaleSkipIntent(intentEnqueuedAt, "next")) {
                return Promise.resolve();
            }
            return this.skipToNextInternal(token);
        });
    }

    /**
     * 操作在串行队列里等太久就作废。远程命令送达时那一层拦的是「JS 被冻结、
     * 事件堆在桥上」；这一层拦的是「事件及时送到了，但操作排在一次挂死的取源
     * 后面」——真机上后者才是「点了没反应、回前台连跳好几首」的成因。
     */
    private shouldDropStaleSkipIntent(
        intentEnqueuedAt: number | undefined,
        label: string,
    ) {
        if (
            !isStaleManualSkipIntent({
                enqueuedAt: intentEnqueuedAt,
                now: Date.now(),
            })
        ) {
            return false;
        }
        trace("丢弃排队过久的手动切歌意图", {
            label,
            intentEnqueuedAt,
            waitedMs: Date.now() - (intentEnqueuedAt ?? 0),
        });
        return true;
    }

    private async skipToNextInternal(
        operationToken: IManualSkipOperationToken,
    ): Promise<void> {
        await this.alignMpvCurrentBeforeManualSkip("manual-next-start");
        if (!this.manualSkipGate.isActive(operationToken)) {
            return;
        }

        const playLaterTarget = this.playLaterQueue[0] ?? null;
        const playLaterTransition =
            playLaterTarget
                ? this.beginMpvManualSkipTransition(
                    playLaterTarget,
                    this.currentMusic,
                    "play-later-next",
                )
                : null;
        if (playLaterTransition) {
            await this.pauseMpvActiveTrackForTransition(
                playLaterTransition,
            );
            if (
                !this.isMpvManualSkipTransitionActive(
                    playLaterTransition,
                )
            ) {
                return;
            }
        }
        let playedLater = false;
        try {
            playedLater = await this.playNextLaterQueue(
                playLaterTransition,
            );
        } catch (error) {
            if (playLaterTransition) {
                await this.rollbackMpvManualSkipTransition(
                    playLaterTransition,
                    "play-later-next-error",
                );
            }
            throw error;
        }
        if (playedLater) {
            if (playLaterTarget) {
                const confirmed = await this.confirmMpvManualSkip(
                    playLaterTarget,
                    "play-later-next",
                    playLaterTransition,
                );
                if (confirmed && playLaterTransition) {
                    this.completeMpvManualSkipTransition(
                        playLaterTransition,
                        "play-later-next",
                    );
                } else if (playLaterTransition) {
                    await this.rollbackMpvManualSkipTransition(
                        playLaterTransition,
                        "play-later-next-timeout",
                    );
                }
            }
            return;
        }
        if (playLaterTransition) {
            await this.rollbackMpvManualSkipTransition(
                playLaterTransition,
                "play-later-next-missing",
            );
        }

        if (this.isPlayListEmpty()) {
            this.setCurrentMusic(null);
            return;
        }

        const previousMusic = this.currentMusic;
        let optimisticMpvNext: IMusic.IMusicItem | null = null;
        let mpvManualTransition: IMpvManualSkipTransition | null = null;
        let resolvedMpvNextTrack: MusicFreePlayerTrack | null = null;
        let mpvTemporaryNextTrack: Partial<IMusic.IMusicItem> | null = null;
        let mpvTemporaryNextMusic: IMusic.IMusicItem | null = null;
        if (previousMusic) {
            const playNextQueuePromise = this.backend.getPlayNextQueue
                ? this.backend.getPlayNextQueue().catch(() => [])
                : Promise.resolve([]);
            const upNextQueuePromise = this.backend.getUpNextQueue
                ? this.backend.getUpNextQueue().catch(() => [])
                : Promise.resolve([]);
            const [playNextQueue, upNextQueue] = await Promise.all([
                playNextQueuePromise,
                upNextQueuePromise,
            ]);
            if (!this.manualSkipGate.isActive(operationToken)) {
                return;
            }
            mpvTemporaryNextTrack =
                playNextQueue.find(Boolean) ??
                upNextQueue.find(Boolean) ??
                null;
            mpvTemporaryNextMusic = mpvTemporaryNextTrack
                ? this.resolveMusicFromAdapterTrack(mpvTemporaryNextTrack)
                : null;
            const currentIndex = this.getMusicIndexInPlayList(previousMusic);
            const nextIndex = this.getWrappedPlayListIndex(currentIndex + 1);
            const queueNextMusic =
                nextIndex >= 0 ? this.playList[nextIndex] ?? null : null;
            optimisticMpvNext = mpvTemporaryNextTrack
                ? mpvTemporaryNextMusic
                : queueNextMusic;
            if (
                optimisticMpvNext &&
                (!isSameMediaItem(previousMusic, optimisticMpvNext) ||
                    this.videoOwnsPlayback)
            ) {
                mpvManualTransition = this.beginMpvManualSkipTransition(
                    optimisticMpvNext,
                    previousMusic,
                    "manual-next",
                );
                await this.pauseMpvActiveTrackForTransition(
                    mpvManualTransition,
                );
                if (
                    !this.isMpvManualSkipTransitionActive(
                        mpvManualTransition,
                    )
                ) {
                    return;
                }
                resolvedMpvNextTrack =
                    await this.resolveMpvTransitionTrackSource(
                        optimisticMpvNext,
                        mpvManualTransition,
                    );
                if (
                    !this.isMpvManualSkipTransitionActive(
                        mpvManualTransition,
                    )
                ) {
                    return;
                }
                if (!resolvedMpvNextTrack) {
                    await this.playMpvTransitionTargetWithFallback(
                        optimisticMpvNext,
                        mpvManualTransition,
                        "manual-next-source-fallback",
                    );
                    return;
                }
                this.setCurrentMusic(optimisticMpvNext);
                setPlayerProgress({
                    position: 0,
                    duration: Number(optimisticMpvNext.duration) || 0,
                    buffered: 0,
                });
            }
        }

        let backendNextMusic: IMusic.IMusicItem | null = null;
        if (this.backend.getNextTracks && !mpvTemporaryNextTrack) {
            const nextTracks = await this.backend
                .getNextTracks(1)
                .catch(error => {
                    errorLog("后端下一首队列读取失败", error?.message ?? error);
                    return [];
                });
            if (!this.manualSkipGate.isActive(operationToken)) {
                return;
            }
            if (nextTracks.length > 0) {
                backendNextMusic = this.resolveMusicFromAdapterTrack(
                    nextTracks[0],
                );
                if (
                    !mpvManualTransition &&
                    previousMusic &&
                    backendNextMusic &&
                    (!isSameMediaItem(previousMusic, backendNextMusic) ||
                        this.videoOwnsPlayback)
                ) {
                    mpvManualTransition =
                        this.beginMpvManualSkipTransition(
                            backendNextMusic,
                            previousMusic,
                            "manual-next-backend",
                        );
                    await this.pauseMpvActiveTrackForTransition(
                        mpvManualTransition,
                    );
                    if (
                        !this.isMpvManualSkipTransitionActive(
                            mpvManualTransition,
                        )
                    ) {
                        return;
                    }
                    resolvedMpvNextTrack =
                        await this.resolveMpvTransitionTrackSource(
                            backendNextMusic,
                            mpvManualTransition,
                        );
                    if (
                        !this.isMpvManualSkipTransitionActive(
                            mpvManualTransition,
                        )
                    ) {
                        return;
                    }
                    if (!resolvedMpvNextTrack) {
                        await this.playMpvTransitionTargetWithFallback(
                            backendNextMusic,
                            mpvManualTransition,
                            "manual-next-backend-source-fallback",
                        );
                        return;
                    }
                    this.setCurrentMusic(backendNextMusic);
                    setPlayerProgress({
                        position: 0,
                        duration: Number(backendNextMusic.duration) || 0,
                        buffered: 0,
                    });
                }
                if (!mpvManualTransition) {
                    await this.resolveAdapterQueuedTracks(nextTracks).catch(
                        error => {
                            errorLog(
                                "后端下一首音源预解析失败",
                                error?.message ?? error,
                            );
                        },
                    );
                }
                if (
                    mpvManualTransition &&
                    !this.isMpvManualSkipTransitionActive(
                        mpvManualTransition,
                    )
                ) {
                    return;
                }
                if (!this.manualSkipGate.isActive(operationToken)) {
                    return;
                }
            }
        }
        if (!this.manualSkipGate.isActive(operationToken)) {
            return;
        }
        const expectedMpvNext = optimisticMpvNext ?? backendNextMusic;
        try {
            const commitToken = mpvManualTransition?.sourceToken ?? this.qualityChangeCoordinator.begin();
            const committed = await this.qualityChangeCoordinator.runLatest(commitToken, async () => {
                if (
                    mpvTemporaryNextTrack &&
                resolvedMpvNextTrack &&
                this.backend.playTrack
                ) {
                    const removedFromPlayNext =
                    (await this.backend.removeFromPlayNext?.(
                        mpvTemporaryNextTrack as PlayerAdapterTrack,
                    )) ?? false;
                    if (!removedFromPlayNext) {
                        await this.backend.removeFromUpNext?.(
                        mpvTemporaryNextTrack as PlayerAdapterTrack,
                        );
                    }
                    await this.backend.playTrack(resolvedMpvNextTrack);
                } else if (mpvManualTransition && expectedMpvNext) {
                    const expectedIndex =
                    this.getMusicIndexInPlayList(expectedMpvNext);
                    const started = await this.backend.skipToIndex(expectedIndex, {
                        autoPlay: this.playbackIntent.mayAutoPlay(),
                    });
                    if (!started) {
                        throw new Error("MPV_TARGET_INDEX_UNAVAILABLE");
                    }
                } else {
                    await this.backend.skipToNext();
                }
            });
            if (!committed.executed) return;
        } catch (error) {
            if (mpvManualTransition) {
                await this.rollbackMpvManualSkipTransition(
                    mpvManualTransition,
                    "manual-next-error",
                );
            }
            throw error;
        }
        await this.keepPausedAfterTransitionLoad(mpvManualTransition);
        if (expectedMpvNext) {
            const confirmed = await this.confirmMpvManualSkip(
                expectedMpvNext,
                "manual-next",
                mpvManualTransition,
            );
            if (confirmed && mpvManualTransition) {
                this.completeMpvManualSkipTransition(
                    mpvManualTransition,
                    "manual-next",
                );
            } else if (mpvManualTransition) {
                await this.rollbackMpvManualSkipTransition(
                    mpvManualTransition,
                    "manual-next-timeout",
                );
            }
            return;
        }
        const syncedMusic =
            await this.syncCurrentMusicFromBackendActiveTrack("manual");
        if (
            !syncedMusic &&
            optimisticMpvNext &&
            !isSameMediaItem(this.currentMusic, optimisticMpvNext)
        ) {
            this.setCurrentMusic(optimisticMpvNext);
        }
    }

    async skipToPrevious(intentEnqueuedAt?: number): Promise<void> {
        this.beginQueuePlaybackIntent();
        this.notePlayByUser();
        return this.manualSkipGate.run(token => {
            if (this.shouldDropStaleSkipIntent(intentEnqueuedAt, "previous")) {
                return Promise.resolve();
            }
            return this.skipToPreviousInternal(token);
        });
    }

    private async skipToPreviousInternal(
        operationToken: IManualSkipOperationToken,
    ): Promise<void> {
        await this.alignMpvCurrentBeforeManualSkip("manual-previous-start");
        if (!this.manualSkipGate.isActive(operationToken)) {
            return;
        }

        if (this.isPlayListEmpty()) {
            this.setCurrentMusic(null);
            return;
        }

        const currentIndex = this.getMusicIndexInPlayList(this.currentMusic);
        const previous = resolvePreviousQueueItem(this.playList, currentIndex);
        if (!previous) {
            return;
        }

        trace("统一上一首切歌", {
            backend: this.backend.name,
            fromIndex: currentIndex,
            toIndex: previous.index,
            musicId: previous.item.id,
            platform: previous.item.platform,
        });
        const previousItem = previous.item;
        const previousIndexForSkip = previous.index;
        const currentMusic = this.currentMusic;
        const mpvManualTransition =
            this.beginMpvManualSkipTransition(
                previousItem,
                currentMusic,
                "manual-previous",
            );
        await this.pauseMpvActiveTrackForTransition(
            mpvManualTransition,
        );
        if (
            !this.isMpvManualSkipTransitionActive(
                mpvManualTransition,
            )
        ) {
            return;
        }
        const resolvedTrack = await this.resolveMpvTransitionTrackSource(
            previousItem,
            mpvManualTransition,
        );
        if (
            !this.isMpvManualSkipTransitionActive(mpvManualTransition)
        ) {
            return;
        }
        if (!resolvedTrack) {
            await this.playMpvTransitionTargetWithFallback(
                previousItem,
                mpvManualTransition,
                "manual-previous-source-fallback",
            );
            return;
        }
        this.setCurrentMusic(previousItem);
        setPlayerProgress({
            position: 0,
            duration: Number(previousItem.duration) || 0,
            buffered: 0,
        });
        try {
            const committed = await this.qualityChangeCoordinator.runLatest(mpvManualTransition.sourceToken!,
                () => this.backend.skipToIndex(previousIndexForSkip, { autoPlay: this.playbackIntent.mayAutoPlay() }));
            if (!committed.executed) return;
            const started = committed.value;
            if (!started) {
                throw new Error("MPV_TARGET_INDEX_UNAVAILABLE");
            }
        } catch (error) {
            await this.rollbackMpvManualSkipTransition(
                mpvManualTransition,
                "manual-previous-error",
            );
            throw error;
        }
        await this.keepPausedAfterTransitionLoad(mpvManualTransition);
        const confirmed = await this.confirmMpvManualSkip(
            previousItem,
            "manual-previous",
            mpvManualTransition,
        );
        if (confirmed) {
            this.completeMpvManualSkipTransition(
                mpvManualTransition,
                "manual-previous",
            );
        } else {
            await this.rollbackMpvManualSkipTransition(
                mpvManualTransition,
                "manual-previous-timeout",
            );
        }
    }

    private async readMpvActiveMusic() {
        const activeTrack = await this.backend
            .getActiveTrack?.()
            .catch(() => null);
        if (!activeTrack) {
            return null;
        }
        const activeIndex = await this.backend
            .getActiveTrackIndex?.()
            .catch(() => null);
        return this.resolveMusicFromAdapterTrack(
            activeTrack as Partial<IMusic.IMusicItem>,
            typeof activeIndex === "number" ? activeIndex : undefined,
        );
    }

    private async alignMpvCurrentBeforeManualSkip(reason: string) {
        const requestedMusic = this.currentMusic;
        if (
            requestedMusic &&
            (await this.waitForMpvActiveMusic(requestedMusic, 700))
        ) {
            return requestedMusic;
        }
        return this.syncCurrentMusicFromBackendActiveTrack(reason);
    }

    private async waitForMpvActiveMusic(
        expectedMusic: IMusic.IMusicItem,
        timeoutMs: number,
        transition?: IMpvManualSkipTransition | null,
    ) {
        return waitForExpectedActive(
            () => this.readMpvActiveMusic(),
            activeMusic => isSameMediaItem(activeMusic, expectedMusic),
            {
                timeoutMs,
                pollIntervalMs: 32,
                // 通知栏、锁屏的上/下一首在 App 后台时执行。RN 的普通定时器在后台
                // 停摆，用它轮询会一直等到回前台；要用后台也走的定时器
                sleep: durationMs => delay(durationMs),
                isCancelled: transition
                    ? () =>
                        !this.isMpvManualSkipTransitionActive(transition)
                    : undefined,
            },
        );
    }

    private async confirmMpvManualSkip(
        expectedMusic: IMusic.IMusicItem,
        reason: string,
        transition?: IMpvManualSkipTransition | null,
    ) {
        if (
            transition &&
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return false;
        }
        let waitStartedAt = Date.now();
        let activeMusic = await this.waitForMpvActiveMusic(
            expectedMusic,
            1600,
            transition,
        );
        // 等待期间事务被取消（清空队列、新的切歌……）：现在的状态归后来的操作，
        // 不管等了多久都不再动它
        if (
            transition &&
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return false;
        }
        if (
            !activeMusic &&
            wasWaitSuspended({
                startedAt: waitStartedAt,
                timeoutMs: 1600,
                now: Date.now(),
            })
        ) {
            await this.settleMpvManualSkipAfterSuspension(transition, reason);
            return false;
        }
        if (!activeMusic) {
            trace(
                "MPV 手动切歌确认超时，显式重载目标歌曲",
                {
                    reason,
                    expectedId: expectedMusic.id,
                    expectedPlatform: expectedMusic.platform,
                },
                "error",
            );
            await this.play(expectedMusic, true, transition);
            waitStartedAt = Date.now();
            activeMusic = await this.waitForMpvActiveMusic(
                expectedMusic,
                2600,
                transition,
            );
            if (
                transition &&
                !this.isMpvManualSkipTransitionActive(transition)
            ) {
                return false;
            }
            if (
                !activeMusic &&
                wasWaitSuspended({
                    startedAt: waitStartedAt,
                    timeoutMs: 2600,
                    now: Date.now(),
                })
            ) {
                await this.settleMpvManualSkipAfterSuspension(
                    transition,
                    reason,
                );
                return false;
            }
        }
        if (!activeMusic) {
            trace(
                "MPV 手动切歌最终确认失败",
                {
                    reason,
                    expectedId: expectedMusic.id,
                    expectedPlatform: expectedMusic.platform,
                },
                "error",
            );
            return false;
        }
        if (
            transition &&
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return false;
        }
        const syncedMusic =
            await this.syncCurrentMusicFromBackendActiveTrack(reason);
        return !!syncedMusic && isSameMediaItem(syncedMusic, expectedMusic);
    }

    /**
     * 确认切歌的等待被挂起过（App 在后台、省电冻结）：原生早已按自己的队列往下
     * 放了好几首，这时再重载目标或回滚到切歌前，会把歌拽回好几首之前。改为以原生
     * 实际在放的为准：先结束这次切歌事务（事务没结束时，和目标不一致的曲目会被
     * 忽略），再按原生同步当前歌曲。事务已经结束，调用方接下来的回滚是空操作。
     *
     * 只处理仍归这次切歌所有的事务。事务已被清空队列、新的切歌等取消，或者
     * 根本没有事务时什么都不做：原生的切歌事件照常同步，用不着这里；这时再按
     * 原生同步，会把已经清掉的歌写回来。
     */
    private async settleMpvManualSkipAfterSuspension(
        transition: IMpvManualSkipTransition | null | undefined,
        reason: string,
    ) {
        if (
            !transition ||
            !this.completeMpvManualSkipTransition(
                transition,
                `${reason}-suspended`,
            )
        ) {
            trace("MPV 手动切歌确认期间 JS 被挂起，事务已不归本次操作，不再同步", {
                reason,
                transitionId: transition?.token.id ?? null,
            });
            return;
        }
        trace("MPV 手动切歌确认期间 JS 被挂起，改按原生当前曲目同步", {
            reason,
            transitionId: transition.token.id,
        });
        await this.syncCurrentMusicFromBackendActiveTrack(
            `${reason}-suspended`,
        );
    }

    private async playMpvTransitionTargetWithFallback(
        expectedMusic: IMusic.IMusicItem,
        transition: IMpvManualSkipTransition,
        reason: string,
    ) {
        await this.play(expectedMusic, true, transition);
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        const confirmed = await this.confirmMpvManualSkip(
            expectedMusic,
            reason,
            transition,
        );
        if (confirmed) {
            this.completeMpvManualSkipTransition(transition, reason);
            return true;
        }
        await this.rollbackMpvManualSkipTransition(
            transition,
            `${reason}-timeout`,
        );
        return false;
    }

    private beginMpvManualSkipTransition(
        expectedMusic: IMusic.IMusicItem,
        previousMusic: IMusic.IMusicItem | null,
        reason: string,
        mvFallback?: { checkpoint: MusicVideoAudioCheckpoint | null; wasVideo: boolean },
    ): IMpvManualSkipTransition {
        const checkpoint = this.musicVideo?.checkpoint ?? mvFallback?.checkpoint ?? null;
        const previousWasVideo = this.videoOwnsPlayback || Boolean(mvFallback?.wasVideo);
        this.musicVideo?.leaveForSongChange();
        const sourceToken = this.qualityChangeCoordinator.begin();
        const token = this.mpvTrackTransitionGate.begin(
            getMediaUniqueKey(expectedMusic),
        );
        this.mpvActiveTrackSyncSerial += 1;
        const transition = {
            token, sourceToken, previousWasVideo,
            expectedMusic,
            previousMusic,
            previousProgress: checkpoint ? { position: checkpoint.positionSeconds, duration: previousMusic?.duration ?? 0, buffered: checkpoint.positionSeconds } : {
                ...getDefaultStore().get(progressAtom),
            },
            resumeOnRollback: false,
            reason,
            timedOutSources: new TimedOutSources(),
        };
        this.mpvManualSkipTransition = transition;
        this.qualityReadinessWait?.check();
        trace("MPV 手动切歌事务开始", {
            id: token.id,
            reason,
            expectedKey: token.expectedKey,
            previousKey: previousMusic
                ? getMediaUniqueKey(previousMusic)
                : null,
        });
        return transition;
    }

    private async pauseMpvActiveTrackForTransition(
        transition: IMpvManualSkipTransition,
    ) {
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return;
        }
        const state = await this.backend.getState().catch(() => null);
        if (
            (state !== "playing" && state !== "buffering") ||
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return;
        }
        transition.resumeOnRollback = true;
        await this.backend.pause().catch(() => undefined);
    }

    /**
     * 新歌已经开始装载：等待期间用户暂停过、或者系统打断着，让它停在暂停（见
     * PlaybackIntent）。只对仍然有效的事务生效：装载迟到返回时事务可能已经被
     * 新的点歌取消，这时暂停的是别人的歌。
     */
    private async keepPausedAfterTransitionLoad(
        transition?: IMpvManualSkipTransition | null,
    ) {
        if (
            transition &&
            !this.playbackIntent.mayAutoPlay() &&
            this.isMpvManualSkipTransitionActive(transition)
        ) {
            await this.backend.pause().catch(() => undefined);
        }
    }

    private isMpvManualSkipTransitionActive(
        transition?: IMpvManualSkipTransition | null,
    ) {
        return (
            !!transition &&
            this.mpvManualSkipTransition?.token.id === transition.token.id &&
            this.mpvTrackTransitionGate.isActive(transition.token) &&
            (!transition.sourceToken || this.qualityChangeCoordinator.isActive(transition.sourceToken))
        );
    }

    private hasActiveMpvManualSkipTransition() {
        return this.isMpvManualSkipTransitionActive(
            this.mpvManualSkipTransition,
        );
    }

    private shouldSuppressMpvProgressDuringManualSkip() {
        return this.hasActiveMpvManualSkipTransition();
    }

    private cancelMpvManualSkipTransition(reason: string) {
        const transition = this.mpvManualSkipTransition;
        if (
            !transition ||
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return false;
        }
        this.mpvTrackTransitionGate.clear(transition.token);
        this.mpvManualSkipTransition = null;
        this.mpvActiveTrackSyncSerial += 1;
        this.manualSkipGate.cancelPending();
        this.qualityReadinessWait?.check();
        trace("MPV 手动切歌事务被新操作取消", {
            id: transition.token.id,
            reason,
            expectedKey: transition.token.expectedKey,
        });
        return true;
    }

    private cancelMpvManualSkipTransitionForTarget(
        musicItem: IMusic.IMusicItem,
        reason: string,
    ) {
        const transition = this.mpvManualSkipTransition;
        if (
            !transition ||
            !this.isMpvManualSkipTransitionActive(transition)
        ) {
            return false;
        }
        if (
            transition.token.expectedKey === getMediaUniqueKey(musicItem)
        ) {
            return false;
        }
        return this.cancelMpvManualSkipTransition(reason);
    }

    private completeMpvManualSkipTransition(
        transition: IMpvManualSkipTransition,
        reason: string,
    ) {
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        // 趁事务还有效时发出去：之后的点歌、切歌发的命令都排在它后面
        if (!this.playbackIntent.mayAutoPlay()) {
            // 确认切歌期间才暂停（或系统才打断）的，装载时没赶上，这里补一次
            this.backend.pause().catch(() => undefined);
        } else if (transition.resumeWhenSettled) {
            // 等待期间暂停后又点了播放，或者系统打断后还回了焦点：新歌可能是
            // 按暂停装好的，接着放
            this.backend.play().catch(error => {
                errorLog("MPV 切歌收场后接着放失败", error?.message ?? error);
            });
        }
        this.mpvTrackTransitionGate.clear(transition.token);
        this.mpvManualSkipTransition = null;
        this.mpvActiveTrackSyncSerial += 1;
        this.qualityReadinessWait?.check();
        trace("MPV 手动切歌事务完成", {
            id: transition.token.id,
            reason,
            expectedKey: transition.token.expectedKey,
        });
        return true;
    }

    private async rollbackMpvManualSkipTransition(
        transition: IMpvManualSkipTransition,
        reason: string,
    ) {
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }

        const activeMusic = await this.readMpvActiveMusic();
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        const mayReadAudio = activeMusic && !transition.previousWasVideo && this.canReadAudioClockFor(activeMusic);
        const clockOwner = mayReadAudio ? this.backend.getRenditionOwner?.() ?? null : null;
        const clockActive = mayReadAudio ? this.backend.getActiveRendition?.() ?? null : null;
        let backendProgress = mayReadAudio ? await this.backend.getProgress().catch(() => null) : null;
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        if (backendProgress && (backendProgress.ready === false || !activeMusic ||
            !this.canReadAudioClockFor(activeMusic) ||
            !this.sameAudioRendition(clockOwner, this.backend.getRenditionOwner?.() ?? null) ||
            !this.sameAudioRendition(clockActive, this.backend.getActiveRendition?.() ?? null))) {
            backendProgress = null;
        }

        const restoredMusic = activeMusic ?? transition.previousMusic;
        let restoredProgress: PlayerAdapterProgress | null = null;
        if (restoredMusic) {
            this.setCurrentMusic(restoredMusic);
            const progress =
                backendProgress ??
                (transition.previousMusic &&
                isSameMediaItem(restoredMusic, transition.previousMusic)
                    ? transition.previousProgress
                    : {
                        position: 0,
                        duration: Number(restoredMusic.duration) || 0,
                        buffered: 0,
                    });
            restoredProgress = setPlayerProgress(
                progress,
                restoredMusic.duration ?? 0,
            );
            this.emit(TrackPlayerEvents.ProgressChanged, restoredProgress);
            if (this.canReadAudioClockFor(restoredMusic)) {
                this.persistPlaybackProgress(restoredProgress.position, true);
            } else if (
                (!this.videoOwnsPlayback || transition.previousWasVideo) &&
                transition.previousMusic &&
                isSameMediaItem(restoredMusic, transition.previousMusic)
            ) {
                // The known checkpoint belongs to the original song even if its
                // audio clock has not become ready again yet. Write a safe pair
                // in order so a crash cannot attach it to the selected next song.
                this.setPersistedPlaybackProgress(0, Date.now(), true);
                PersistStatus.set("music.musicItem", stripEphemeralLocalArtwork(restoredMusic));
                this.setPersistedPlaybackProgress(restoredProgress.position, Date.now(), true);
            }
        }

        const targetAlreadyActive =
            !!activeMusic &&
            this.backend.getRenditionOwner?.()?.kind !== "mv" &&
            !(
                transition.previousWasVideo &&
                isSameMediaItem(
                    transition.previousMusic,
                    transition.expectedMusic,
                )
            ) &&
            isSameMediaItem(activeMusic, transition.expectedMusic);
        // 切歌前在放、而且现在用户没暂停、系统没打断，才接着放原来那首
        const autoPlayOnRestore =
            transition.resumeOnRollback && this.playbackIntent.mayAutoPlay();
        let backendRestored = false;
        if (transition.previousWasVideo && restoredMusic && !targetAlreadyActive) {
            let restoredTrack = {
                ...restoredMusic,
            } as MusicFreePlayerTrack;
            if (
                !(
                    typeof restoredTrack.url === "string" &&
                    restoredTrack.url.trim().length > 0
                )
            ) {
                const localPath = getLocalPath(restoredMusic);
                if (localPath) {
                    restoredTrack.url = localPath;
                } else {
                    const resolvedAudio = await this.sourceResolver
                        .resolveDirectMediaSource(
                            restoredMusic,
                            undefined,
                            this.quality,
                        )
                        .catch(() => null);
                    if (!this.isMpvManualSkipTransitionActive(transition)) {
                        return false;
                    }
                    if (resolvedAudio?.url) {
                        restoredTrack = this.mergeTrackSource(restoredMusic, resolvedAudio) as MusicFreePlayerTrack;
                    }
                }
            }
            await this.setTrackSource(
                restoredTrack,
                autoPlayOnRestore,
                restoredProgress?.position,
                (restoredProgress?.position ?? 0) > 0,
                transition.sourceToken,
            );
            if (!this.isMpvManualSkipTransitionActive(transition)) return false;
            backendRestored = true;
        }
        if (
            restoredMusic &&
            !targetAlreadyActive &&
            !backendRestored && this.backend.restoreActiveTrack
        ) {
            backendRestored = await this.backend
                .restoreActiveTrack({
                    autoPlay: autoPlayOnRestore,
                })
                .catch(error => {
                    errorLog(
                        "MPV 切歌回滚重新加载已确认曲目失败",
                        error?.message ?? error,
                    );
                    return false;
                });
            if (!this.isMpvManualSkipTransitionActive(transition)) {
                return false;
            }
            if (backendRestored && (restoredProgress?.position ?? 0) > 0) {
                await this.backend
                    .seekTo(restoredProgress!.position)
                    .catch(error => {
                        errorLog(
                            "MPV 切歌回滚恢复进度失败",
                            error?.message ?? error,
                        );
                    });
            }
        }
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        // 重新装载期间可能又暂停了，或者系统还回了焦点：按现在的意图收尾
        const resumeRestored =
            transition.resumeOnRollback && this.playbackIntent.mayAutoPlay();
        if (
            resumeRestored &&
            restoredMusic &&
            (!backendRestored || targetAlreadyActive || !autoPlayOnRestore)
        ) {
            await this.backend.play().catch(error => {
                errorLog(
                    "MPV 手动切歌回滚后恢复播放失败",
                    error?.message ?? error,
                );
            });
        } else if (!resumeRestored && restoredMusic) {
            await this.backend.pause().catch(() => undefined);
        }
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return false;
        }
        this.mpvTrackTransitionGate.clear(transition.token);
        this.mpvManualSkipTransition = null;
        this.mpvActiveTrackSyncSerial += 1;
        this.qualityReadinessWait?.check();
        trace("MPV 手动切歌事务回滚", {
            id: transition.token.id,
            reason,
            expectedKey: transition.token.expectedKey,
            activeKey: activeMusic ? getMediaUniqueKey(activeMusic) : null,
        });
        return true;
    }

    /**
     * 手动切歌事务期间，判断某个后端事件是否是「上一首的迟到事件」。
     *
     * 三类事件（trackChanged / playbackError / active-track 同步）适用同一条
     * 规则，因此共用一个入口；规则本身在 manualSkipCoordinator 里，可单测。
     */
    private shouldIgnoreStaleMpvEvent(
        eventKey: string | null,
        logLabel: string,
        extra?: Record<string, unknown>,
    ) {
        const expectedKey =
            this.mpvManualSkipTransition?.token.expectedKey ?? null;
        const ignore = shouldIgnoreDuringTransition({
            transitionActive: this.hasActiveMpvManualSkipTransition(),
            eventKey,
            expectedKey,
        });
        if (ignore) {
            trace(logLabel, { ...extra, activeKey: eventKey, expectedKey });
        }
        return ignore;
    }

    private shouldIgnoreMpvTrackChangeDuringManualSkip(evt: {
        track?: Partial<IMusic.IMusicItem> | null;
        index?: number;
        reason?: unknown;
    }) {
        const musicItem = this.resolveMusicFromAdapterTrack(
            evt.track,
            evt.index,
        );
        return this.shouldIgnoreStaleMpvEvent(
            musicItem ? getMediaUniqueKey(musicItem) : null,
            "MPV 手动切歌期间忽略旧 trackChanged",
            { reason: evt.reason },
        );
    }

    private shouldIgnoreMpvPlaybackErrorDuringManualSkip(
        track?: Partial<IMusic.IMusicItem> | null,
    ) {
        const musicItem = this.resolveMusicFromAdapterTrack(track);
        return this.shouldIgnoreStaleMpvEvent(
            musicItem ? getMediaUniqueKey(musicItem) : null,
            "MPV 手动切歌期间忽略旧 playbackError",
        );
    }

    private shouldIgnoreMpvActiveMusicDuringManualSkip(
        activeMusic: IMusic.IMusicItem,
        reason?: unknown,
    ) {
        return this.shouldIgnoreStaleMpvEvent(
            getMediaUniqueKey(activeMusic),
            "MPV 手动切歌期间忽略旧 active track 同步",
            { reason },
        );
    }

    private waitForQualityAudioReady(
        musicItem: IMusic.IMusicItem,
        isIntentCurrent: () => boolean,
        timeoutMs: number,
    ): Promise<"ready" | "cancelled" | "timeout"> {
        return new Promise(resolve => {
            let finished = false;
            let timer: ReturnType<typeof BackgroundTimer.setTimeout> | undefined;
            const subscriptions: PlayerAdapterSubscription[] = [];
            const finish = (result: "ready" | "cancelled" | "timeout") => {
                if (finished) return;
                finished = true;
                if (timer !== undefined) BackgroundTimer.clearTimeout(timer);
                // A backend callback can resolve this while its listener array
                // is being dispatched. Remove after that dispatch has finished.
                Promise.resolve().then(() => subscriptions.forEach(subscription => {
                    try {
                        subscription.remove();
                    } catch {}
                }));
                if (this.qualityReadinessWait === wait) this.qualityReadinessWait = null;
                resolve(result);
            };
            const wait = {
                check: () => {
                    if (!isIntentCurrent()) return finish("cancelled");
                    const transition = this.mpvManualSkipTransition;
                    if (this.isMpvManualSkipTransitionActive(transition) &&
                        transition!.token.expectedKey !== getMediaUniqueKey(musicItem)) {
                        return finish("cancelled");
                    }
                    if (this.qualityAudioClockReady && !this.hasActiveMpvManualSkipTransition()) finish("ready");
                },
                cancel: () => finish("cancelled"),
            };
            this.qualityReadinessWait = wait;
            for (const event of ["trackChanged", "renditionChanged"] as const) {
                if (finished) break;
                try {
                    const subscription = this.backend.addEventListener(event, () => wait.check());
                    subscriptions.push(subscription);
                } catch {}
            }
            if (!finished) {
                timer = BackgroundTimer.setTimeout(() => finish("timeout"), timeoutMs);
                wait.check();
            }
        });
    }

    private sameAudioRendition(a: PlayerRenditionIdentity | null, b: PlayerRenditionIdentity | null) {
        return a === null ? b === null : !!b && a.kind === b.kind &&
            a.mediaId === b.mediaId && a.loadGeneration === b.loadGeneration;
    }

    private canReadAudioClockFor(musicItem: IMusic.IMusicItem) {
        if (this.videoOwnsPlayback) return false;
        const owner = this.backend.getRenditionOwner?.() ?? null;
        const active = this.backend.getActiveRendition?.() ?? null;
        if (owner) return !!active && owner.kind === "audio" && active.kind === "audio" &&
            this.sameAudioRendition(owner, active) && active.ready !== false &&
            owner.mediaId === getMediaUniqueKey(musicItem);
        return !active || (active.kind === "audio" && active.ready !== false &&
            active.mediaId === getMediaUniqueKey(musicItem));
    }

    private get qualityAudioClockReady() {
        const music = this.currentMusic;
        return !!music && this.audioTimelineAvailable && this.canReadAudioClockFor(music);
    }

    async changeQualityWithResult(
        newQuality: IMusic.IQualityKey,
    ): Promise<IQualityChangeResult> {
        const intent = ++this.qualityIntentSerial;
        this.qualityReadinessWait?.cancel();
        if (this.videoOwnsPlayback) return { success: false, requestedQuality: newQuality, superseded: true };
        this.musicVideo?.cancelResolving();
        const superseded = (): IQualityChangeResult => ({
            success: false,
            requestedQuality: newQuality,
            superseded: true,
        });
        const musicItem = this.currentMusic;
        if (!musicItem) return { success: false, requestedQuality: newQuality,
            failure: createMediaSourceFailure("unavailable", { quality: newQuality }) };
        const songSerial = this.currentSongSerial;
        const videoSerial = this.videoOwnershipSerial;
        const isIntentCurrent = () => intent === this.qualityIntentSerial && !this.isForceExiting &&
            songSerial === this.currentSongSerial && videoSerial === this.videoOwnershipSerial &&
            !this.videoOwnsPlayback && this.isCurrentMusic(musicItem);
        const deadline = Date.now() + mediaSourceTimeoutMs;
        while (!this.qualityAudioClockReady || this.hasActiveMpvManualSkipTransition()) {
            if (!isIntentCurrent()) return superseded();
            const remaining = deadline - Date.now();
            const ready = remaining > 0
                ? await this.waitForQualityAudioReady(musicItem, isIntentCurrent, remaining)
                : "timeout";
            if (ready === "cancelled" || !isIntentCurrent()) return superseded();
            if (ready === "timeout") return { success: false, requestedQuality: newQuality,
                failure: createMediaSourceFailure("backend-error", {
                    mediaKey: getMediaUniqueKey(musicItem), quality: newQuality,
                }) };
        }
        if (!isIntentCurrent()) return superseded();
        const requestToken = this.qualityChangeCoordinator.begin();
        const isRequestActive = () => isIntentCurrent() && this.qualityChangeCoordinator.isActive(requestToken);
        const fail = (
            failure: MediaSourceFailure,
            targetMusic?: IMusic.IMusicItem | null,
        ): IQualityChangeResult => {
            if (
                !isRequestActive() ||
                (targetMusic && !this.isCurrentMusic(targetMusic))
            ) {
                return superseded();
            }
            this.recordPlaybackError({
                code: failure.code,
                message: `音质切换失败：${failure.code}`,
            });
            return {
                success: false,
                requestedQuality: newQuality,
                failure,
            };
        };

        // 获取当前的音乐和进度
        if (
            newQuality === this.quality &&
            !this.qualityChangeCoordinator.hasPendingCommit()
        ) {
            return {
                success: true,
                requestedQuality: newQuality,
                resolvedQuality: this.quality,
            };
        }

        // 获取当前歌曲
        // 正由其他来源播放时，换音质也在那个来源里换（原来源取不到地址）
        const alternatePlatform = getDefaultStore().get(alternateSourceInUseAtom)[
            getMediaUniqueKey(musicItem)
        ];
        const remembered = alternatePlatform
            ? getRememberedAlternate(musicItem)
            : null;
        const sourceItem =
            remembered && remembered.platform === alternatePlatform
                ? remembered
                : musicItem;
        const failureContext = {
            mediaKey: getMediaUniqueKey(sourceItem),
            pluginName: sourceItem.platform,
            quality: newQuality,
        };

        let progress: PlayerAdapterProgress;
        const clockOwner = this.backend.getRenditionOwner?.() ?? null;
        const clockStillCurrent = () => isRequestActive() && this.qualityAudioClockReady &&
            this.sameAudioRendition(clockOwner, this.backend.getRenditionOwner?.() ?? null);
        try {
            progress = await this.backend.getProgress();
        } catch {
            return fail(createMediaSourceFailure(
                "backend-error",
                failureContext,
            ), musicItem);
        }
        if (
            !clockStillCurrent() ||
            !this.isCurrentMusic(musicItem)
        ) {
            return superseded();
        }

        const plugin = this.pluginManagerService.getByMedia(sourceItem);
        let newSource: IPlugin.IMediaSourceResult | null = null;
        try {
            newSource = await this.sourceResolver.requestPluginMediaSource(
                plugin,
                sourceItem,
                newQuality,
            );
        } catch (error) {
            return fail(
                classifyMediaSourceFailure(error, failureContext),
                musicItem,
            );
        }
        if (
            !isRequestActive() ||
            !this.isCurrentMusic(musicItem)
        ) {
            return superseded();
        }
        if (!newSource?.url) {
            return fail(
                getMediaSourceResultFailure(
                    newSource,
                    failureContext,
                    "unavailable",
                ),
                musicItem,
            );
        }
        if (this.sourceResolver.isUnsupportedEncryptedSource(newSource)) {
            return fail(createMediaSourceFailure(
                "encrypted-unsupported",
                failureContext,
            ), musicItem);
        }

        try {
            const playableSource = await this.sourceResolver.createPlayableSource(
                newSource,
                sourceItem,
                newQuality,
                sourceItem === musicItem ? "plugin" : "similar-plugin",
            );
            if (
                !isRequestActive() ||
                !this.isCurrentMusic(musicItem)
            ) {
                return superseded();
            }
            if (!playableSource?.url) {
                return fail(
                    getMediaSourceResultFailure(
                        playableSource,
                        failureContext,
                        "source-rejected",
                    ),
                    musicItem,
                );
            }
            const resolvedQuality =
                playableSource.quality ?? newSource.quality ?? newQuality;
            const commit = await this.qualityChangeCoordinator.runLatest(
                requestToken,
                async (): Promise<IQualityChangeResult> => {
                    if (!this.isCurrentMusic(musicItem) || !clockStillCurrent()) {
                        return superseded();
                    }
                    const requestPosition = progress?.position;
                    let commitPosition = typeof requestPosition === "number" &&
                        Number.isFinite(requestPosition) && requestPosition >= 0
                        ? requestPosition
                        : 0;
                    try {
                        // Fetching and waiting for an earlier commit can take seconds.
                        // Read again inside the commit queue, before replacing the old source.
                        const latestPosition = (await this.backend.getProgress())?.position;
                        if (
                            clockStillCurrent() &&
                            typeof latestPosition === "number" &&
                            Number.isFinite(latestPosition) && latestPosition >= 0
                        ) {
                            commitPosition = latestPosition;
                        }
                    } catch {
                        // Keep the request-time position if the backend cannot read it now.
                    }
                    if (
                        !clockStillCurrent() ||
                        !this.isCurrentMusic(musicItem)
                    ) {
                        return superseded();
                    }
                    const playingState = await this.backend.getState();
                    if (
                        !clockStillCurrent() ||
                        !this.isCurrentMusic(musicItem)
                    ) {
                        return superseded();
                    }
                    const sourceAndQualityCommitted =
                        await commitQualitySourcePair({
                            resumePosition: commitPosition,
                            applySource: resumePosition =>
                                this.setTrackSource(
                                    this.mergeTrackSource(
                                        musicItem,
                                        playableSource,
                                    ) as unknown as MusicFreePlayerTrack,
                                    playingState === "playing",
                                    resumePosition,
                                    true, requestToken, true,
                                ),
                            isTargetCurrent: () =>
                                this.isCurrentMusic(musicItem),
                            isRequestActive: () =>
                                isRequestActive(),
                            applyQuality: () =>
                                this.setQuality(resolvedQuality),
                        });
                    if (!sourceAndQualityCommitted) {
                        return superseded();
                    }
                    return {
                        success: true,
                        requestedQuality: newQuality,
                        resolvedQuality,
                    };
                },
            );
            if (!commit.executed) {
                return superseded();
            }
            return commit.value;
        } catch {
            return fail(createMediaSourceFailure(
                "backend-error",
                failureContext,
            ), musicItem);
        }
    }

    async changeQuality(newQuality: IMusic.IQualityKey): Promise<boolean> {
        return (await this.changeQualityWithResult(newQuality)).success;
    }

    async playWithReplacePlayList(
        musicItem: IMusic.IMusicItem,
        newPlayList: IMusic.IMusicItem[],
    ): Promise<void> {
        try {
            trace("TrackPlayer.playWithReplacePlayList start", {
                musicId: musicItem?.id,
                platform: musicItem?.platform,
                inputLength: newPlayList?.length ?? 0,
                repeatMode: this.repeatMode,
            });
            if (!Array.isArray(newPlayList) || newPlayList.length === 0) {
                newPlayList = [musicItem];
            }
            if (newPlayList.length === 0) {
                return;
            }

            const now = Date.now();
            if (newPlayList.length > TrackPlayer.maxMusicQueueLength) {
                newPlayList = this.shrinkPlayListToSize(
                    newPlayList,
                    newPlayList.findIndex(it => isSameMediaItem(it, musicItem)),
                );
            }

            const writablePlayList = newPlayList.map((it, index) => ({
                ...it,
                [timeStampSymbol]: now,
                [sortIndexSymbol]: index,
            }));
            const targetMusic = writablePlayList.find(it =>
                isSameMediaItem(it, musicItem),
            ) ?? {
                ...musicItem,
                [timeStampSymbol]: now,
                [sortIndexSymbol]: 0,
            };

            this.setPlayList(
                this.repeatMode === MusicRepeatMode.SHUFFLE
                    ? shuffle(writablePlayList)
                    : writablePlayList,
            );
            trace("TrackPlayer.playWithReplacePlayList before play", {
                musicId: targetMusic.id,
                platform: targetMusic.platform,
                queuedLength: writablePlayList.length,
                currentIndex: this.currentIndex,
            });
            await this.play(targetMusic, true);
            trace("TrackPlayer.playWithReplacePlayList end", {
                musicId: targetMusic.id,
                platform: targetMusic.platform,
            });
        } catch (e: any) {
            trace(
                "TrackPlayer.playWithReplacePlayList error",
                {
                    musicId: musicItem?.id,
                    platform: musicItem?.platform,
                    message: e?.message ?? String(e ?? ""),
                    stack: e?.stack,
                },
                "error",
            );
        }
    }

    async seekTo(progress: number) {
        const mvState = this.musicVideo?.snapshot;
        if (
            mvState?.phase === "loading" ||
            mvState?.phase === "returning" ||
            (mvState?.phase === "video" && mvState.error === "network")
        ) {
            return;
        }
        this.userSeekSerial += 1;
        this.lastUserSeekPosition = this.normalizeProgress(progress) ?? 0;
        if (this.audioTimelineAvailable) this.setPersistedPlaybackProgress(progress);
        return this.backend.seekTo(progress);
    }

    getProgress = () => {
        if (this.shouldSuppressMpvProgressDuringManualSkip()) {
            const progress = getDefaultStore().get(progressAtom);
            return Promise.resolve({ ...progress });
        }
        return this.backend.getProgress();
    };
    getRate = () => this.backend.getRate();
    setRate = (rate: number) => this.backend.setRate(rate);
    setEqualizer = (config: EqualizerConfig) =>
        this.backend.setEqualizer?.(config) ?? Promise.reject(new Error("Equalizer not supported"));
    getEqualizerStatus = (): Promise<EqualizerStatus> =>
        this.backend.getEqualizerStatus?.() ?? Promise.resolve("unavailable");

    /** 音量平衡（ReplayGain）：设置里改了马上对正在放的歌生效 */
    setReplayGain = (mode: ReplayGainMode) =>
        this.backend.setReplayGain?.(mode) ?? Promise.resolve();
    reset = () => {
        this.musicVideo?.leaveForSongChange();
        this.qualityChangeCoordinator.begin();
        this.manualSkipGate.cancelPending();
        this.cancelMpvManualSkipTransition("reset");
        return this.backend.reset();
    };

    async getPlaybackDiagnosticSnapshot(): Promise<IPlaybackDiagnosticSnapshot> {
        const currentMusic = this.currentMusic;
        const [
            backendState,
            progress,
            activeTrack,
            activeTrackIndex,
            rate,
            backendRepeatMode,
            nativeDiagnostics,
            backendNextTracks,
            backendDiagnostics,
        ] = await Promise.all([
            this.backend.getState().catch(() => "error" as PlayerBackendState),
            this.backend
                .getProgress()
                .then(it =>
                    normalizeAdapterProgress(it, currentMusic?.duration ?? 0),
                )
                .catch(() => getDefaultStore().get(progressAtom)),
            this.backend.getActiveTrack
                ? this.backend.getActiveTrack().catch(() => null)
                : Promise.resolve(null),
            this.backend.getActiveTrackIndex
                ? this.backend.getActiveTrackIndex().catch(() => null)
                : Promise.resolve(null),
            this.backend.getRate().catch(() => 1),
            this.backend.getRepeatMode
                ? this.backend.getRepeatMode().catch(() => undefined)
                : Promise.resolve(undefined),
            NativeUtils.getPlaybackNativeDiagnostics
                ? NativeUtils.getPlaybackNativeDiagnostics().catch(error => ({
                    error: this.sanitizeDiagnosticText(
                        error?.message ?? String(error ?? ""),
                    ),
                }))
                : Promise.resolve(undefined),
            this.backend.getNextTracks
                ? this.backend.getNextTracks(3).catch(() => [])
                : Promise.resolve([]),
            this.backend.getPlaybackDiagnostics
                ? this.backend.getPlaybackDiagnostics().catch(() => undefined)
                : Promise.resolve(undefined),
        ]);

        const queueIndex = this.getMusicIndexInPlayList(currentMusic);
        const backendCapabilities = this.getBackendCapabilities();
        const preparedNextMusic = this.resolvePreparedNextMusic();
        const preparedNextTrack = preparedNextMusic
            ? this.createAdapterQueuedTrack(preparedNextMusic)
            : null;
        const activeTrackSummary = this.getDiagnosticTrackSummary(
            activeTrack as Partial<
                PlayerAdapterTrack & IMusic.IMusicItem
            > | null,
        );
        const backendNextTrackSummaries = backendNextTracks
            .map(track =>
                this.getDiagnosticTrackSummary(
                    track as Partial<
                        PlayerAdapterTrack & IMusic.IMusicItem
                    > | null,
                ),
            )
            .filter(
                (track): track is IPlaybackDiagnosticTrackSummary => !!track,
            );

        return {
            backendName: this.backend.name,
            backendState,
            backendRepeatMode,
            backendCapabilities,
            rate,
            currentMusic,
            queueIndex,
            queueLength: this.playList.length,
            queuePreview: {
                previous: this.getDiagnosticMusicIdentity(
                    queueIndex >= 0
                        ? this.getPlayListMusicAt(queueIndex - 1)
                        : null,
                ),
                next: this.getDiagnosticMusicIdentity(
                    queueIndex >= 0
                        ? this.getPlayListMusicAt(queueIndex + 1)
                        : null,
                ),
                playLaterLength: this.playLaterQueue.length,
                backendNextTracks: backendNextTrackSummaries,
            },
            preparedNext: {
                music: this.getDiagnosticMusicIdentity(preparedNextMusic),
                hasUrl: !!preparedNextTrack?.url,
                canUseNativePrepare: !!(
                    backendCapabilities.prepareNextTrack &&
                    preparedNextTrack?.url
                ),
                blockedByPlayLater: this.playLaterQueue.length > 0,
                repeatSingle: this.repeatMode === MusicRepeatMode.SINGLE,
            },
            quality: this.quality,
            repeatMode: this.repeatMode,
            progress,
            activeTrackIndex,
            activeTrack:
                activeTrack && activeTrackSummary
                    ? {
                        ...activeTrackSummary,
                        sourceQuality: activeTrack.playbackSource?.quality,
                        sourceOrigin: activeTrack.playbackSource?.origin,
                        sourceRecovered:
                              activeTrack.playbackSource?.recovered,
                        sourceCacheKey: activeTrack.playbackSource?.cacheKey,
                        sourceResolvedAt:
                              activeTrack.playbackSource?.resolvedAt,
                    }
                    : null,
            backendDiagnostics,
            crossfade: {
                gain: this.crossfade.getGain(),
                fading: this.crossfade.isFading(),
            },
            recentErrors: [...this.recentPlaybackErrors],
            recovery: {
                persistedMusic: this.getDiagnosticMusicIdentity(
                    PersistStatus.get("music.musicItem"),
                ),
                persistedProgress:
                    this.normalizeProgress(
                        PersistStatus.get("music.progress"),
                    ) ?? null,
                progressSavedAt:
                    PersistStatus.get("music.progressSavedAt") ?? null,
                lastPersistedProgress: this.lastProgressPersistedAt
                    ? this.lastProgressPersistedPosition
                    : null,
                lastPersistedAt: this.lastProgressPersistedAt || null,
                lastRestoredMusic: this.getDiagnosticMusicIdentity(
                    this.lastPlaybackRestoredMusic,
                ),
                lastRestoredProgress: this.lastPlaybackRestoredProgress,
                lastRestoredAt: this.lastPlaybackRestoredAt,
                lastRestoredQueueLength: this.lastPlaybackRestoredQueueLength,
            },
            native: nativeDiagnostics,
        };
    }

    /**************** 辅助函数 -- 设置内部状态 ****************/

    /**
     * 通知淡入淡出与 scrobble：当前曲目换人了。
     *
     * setCurrentMusic 会被乐观预切、原生确认、恢复播放等多条路径重复调到同一
     * 首歌上，所以这里按媒体唯一键去重——否则同一首歌会被反复「重新开始」，
     * scrobble 的收听计时永远归零，一条都攒不出来。
     */
    private notifyPlaybackTrackChanged(musicItem?: IMusic.IMusicItem | null) {
        const nextKey = musicItem ? getMediaUniqueKey(musicItem) : null;
        if (nextKey === this.lastPlaybackTrackKey) {
            return;
        }
        this.lastPlaybackTrackKey = nextKey;
        this.crossfade.onTrackStarted();
        LastfmScrobbler.onTrackStarted(musicItem ?? null);
    }

    private setCurrentMusic(musicItem?: IMusic.IMusicItem | null) {
        const songChanged = (musicItem ? getMediaUniqueKey(musicItem) : null) !==
            (this.currentMusic ? getMediaUniqueKey(this.currentMusic) : null);
        const wasVideo = this.videoOwnsPlayback ||
            (this.hasActiveMpvManualSkipTransition() && !!this.mpvManualSkipTransition?.previousWasVideo);
        if (songChanged) {
            this.currentSongSerial += 1;
            this.audioTimelineSerial += 1;
            this.mpvActiveTrackSyncSerial += 1;
            this.lastUserSeekPosition = null;
            this.musicVideo?.leaveForSongChange();
            this.beginQueuePlaybackIntent();
        }
        // 设置UI内部状态的musicitem
        getDefaultStore().set(resolvedQualityAtom, musicItem?.playbackSource?.quality);
        if (!musicItem) {
            this.currentIndex = -1;
            getDefaultStore().set(currentMusicAtom, null);
            PersistStatus.set("music.musicItem", undefined);
            this.setPersistedPlaybackProgress(0, Date.now(), true);

            this.notifyPlaybackTrackChanged(null);
            this.emit(TrackPlayerEvents.CurrentMusicChanged, null);
            this.qualityReadinessWait?.check();
            return;
        }
        const normalizedMusicItem =
            typeof musicItem.artwork === "string"
                ? musicItem
                : {
                    ...musicItem,
                    artwork: ImgAsset.albumDefault,
                };
        this.currentIndex = this.getMusicIndexInPlayList(normalizedMusicItem);
        getDefaultStore().set(currentMusicAtom, normalizedMusicItem);
        // CurrentMusicChanged itself tells consumers to reset for the new song.
        // Remember its readiness so a later native confirmation only publishes a
        // timeline change when that readiness has actually changed.
        this.lastPublishedAudioTimelineAvailable = this.audioTimelineAvailable;
        if (this.audioTimelineAvailable || (songChanged && !wasVideo && !this.videoOwnsPlayback)) {
            if (songChanged && !isSameMediaItem(PersistStatus.get("music.musicItem"), normalizedMusicItem)) {
                this.setPersistedPlaybackProgress(0, Date.now(), true);
            }
            PersistStatus.set("music.musicItem", stripEphemeralLocalArtwork(normalizedMusicItem));
        }

        this.notifyPlaybackTrackChanged(normalizedMusicItem);
        this.emit(TrackPlayerEvents.CurrentMusicChanged, normalizedMusicItem);
        this.qualityReadinessWait?.check();
        this.syncLocalMusicArtwork(normalizedMusicItem).catch(error => {
            errorLog("同步本地音乐封面失败", error?.message ?? error);
        });
    }


    private async syncLocalMusicArtwork(musicItem: IMusic.IMusicItem) {
        if (getDirectArtworkUri(musicItem.artwork)) {
            return musicItem;
        }

        const key = getMediaUniqueKey(musicItem);
        if (this.localArtworkSyncInFlight.has(key)) {
            return musicItem;
        }

        this.localArtworkSyncInFlight.add(key);
        try {
            const artwork = await resolveLocalMusicArtwork(musicItem);
            if (!artwork) {
                return musicItem;
            }

            const queueIndex = this.getMusicIndexInPlayList(musicItem);
            const queueMusic =
                queueIndex >= 0 ? this.playList[queueIndex] : null;
            const metadataMusic = {
                ...(queueMusic ?? musicItem),
                artwork,
            } as IMusic.IMusicItem;

            if (queueMusic) {
                this.replacePlayListMusicIfPresent(metadataMusic, false);
            }

            const isCurrent = isSameMediaItem(this.currentMusic, musicItem);
            const currentMusic = isCurrent
                ? ({ ...this.currentMusic!, artwork } as IMusic.IMusicItem)
                : metadataMusic;
            if (isCurrent) {
                getDefaultStore().set(currentMusicAtom, currentMusic);
            }

            await this.backend.updateTrack({
                ...currentMusic,
                musicItem: metadataMusic,
            } as unknown as MusicFreePlayerTrack);
            this.syncPreparedNextTrack("local-artwork");
            return currentMusic;
        } finally {
            this.localArtworkSyncInFlight.delete(key);
        }
    }

    private setRepeatMode(mode: MusicRepeatMode) {
        const playList = this.playList;
        let newPlayList: IMusic.IMusicItem[];
        const prevMode = getDefaultStore().get(repeatModeAtom);
        if (
            (prevMode === MusicRepeatMode.SHUFFLE &&
                mode !== MusicRepeatMode.SHUFFLE) ||
            (mode === MusicRepeatMode.SHUFFLE &&
                prevMode !== MusicRepeatMode.SHUFFLE)
        ) {
            if (mode === MusicRepeatMode.SHUFFLE) {
                newPlayList = shuffle(playList);
            } else {
                newPlayList = this.sortByTimestampAndIndex(playList, true);
            }
            this.setPlayList(newPlayList);
        }

        getDefaultStore().set(repeatModeAtom, mode);
        this.syncBackendRepeatMode().catch(error => {
            errorLog("同步播放循环模式失败", error?.message ?? error);
        });
        this.syncPreparedNextTrack("repeat-mode");
        // 记录
        PersistStatus.set("music.repeatMode", mode);
    }

    private setQuality(quality: IMusic.IQualityKey) {
        getDefaultStore().set(qualityAtom, quality);
        getDefaultStore().set(resolvedQualityAtom, quality);
        PersistStatus.set("music.quality", quality);
    }

    private normalizeProgress(progress?: number | null) {
        return typeof progress === "number" &&
            Number.isFinite(progress) &&
            progress > 0
            ? progress
            : undefined;
    }

    private persistPlaybackProgress(progress?: number | null, force = false) {
        if (!this.currentMusic || !this.audioTimelineAvailable) {
            return;
        }
        const normalizedProgress =
            typeof progress === "number" &&
            Number.isFinite(progress) &&
            progress >= 0
                ? progress
                : undefined;
        if (normalizedProgress === undefined) {
            return;
        }
        if (!force && normalizedProgress <= 0) {
            return;
        }

        const now = Date.now();
        const elapsed = now - this.lastProgressPersistedAt;
        if (!force && this.lastCheckpointTimeline === this.audioTimelineSerial &&
            elapsed >= 0 && elapsed < TrackPlayer.progressPersistIntervalMs) {
            return;
        }

        this.lastCheckpointTimeline = this.audioTimelineSerial;
        this.lastProgressPersistedAt = now;
        this.lastProgressPersistedPosition = normalizedProgress;
        if (!isSameMediaItem(PersistStatus.get("music.musicItem"), this.currentMusic)) {
            PersistStatus.set("music.musicItem", stripEphemeralLocalArtwork(this.currentMusic));
        }
        this.setPersistedPlaybackProgress(normalizedProgress, now, false, force);
    }

    private setPersistedPlaybackProgress(
        progress: number,
        savedAt = Date.now(),
        ownedAudioCheckpoint = false,
        flushAfterTurn = true,
    ) {
        if (!ownedAudioCheckpoint && !this.audioTimelineAvailable) return;
        PersistStatus.set("music.progress", progress);
        PersistStatus.set("music.progressSavedAt", savedAt, flushAfterTurn);
    }

    private getDiagnosticMusicIdentity(
        musicItem?: Partial<IMusic.IMusicItem> | null,
    ): IPlaybackDiagnosticMusicIdentity | null {
        if (!musicItem) {
            return null;
        }
        return {
            id: musicItem.id == null ? undefined : String(musicItem.id),
            title: musicItem.title,
            artist: musicItem.artist,
            platform: musicItem.platform,
        };
    }

    private getDiagnosticTrackSummary(
        track?: Partial<PlayerAdapterTrack & IMusic.IMusicItem> | null,
    ): IPlaybackDiagnosticTrackSummary | null {
        if (!track) {
            return null;
        }
        return {
            id: track.id == null ? undefined : String(track.id),
            title: track.title,
            artist: track.artist,
            album: track.album,
            platform: track.platform,
            duration: track.duration,
            urlType: this.getDiagnosticUrlType(track.url),
            hasHeaders: !!Object.keys(track.headers ?? {}).length,
        };
    }

    private getBackendCapabilities() {
        return {
            getNextTracks: !!this.backend.getNextTracks,
            prepareNextTrack: !!this.backend.prepareNextTrack,
            prepareNextTracks: !!this.backend.prepareNextTracks,
            syncQueueOrder: !!this.backend.syncQueueOrder,
            queueInfo: !!(
                this.backend.getCurrentQueueId ||
                this.backend.getQueueInfo ||
                this.backend.getAllQueueInfos
            ),
            temporaryQueue: !!(
                this.backend.playNext ||
                this.backend.addToUpNext ||
                this.backend.getPlayNextQueue ||
                this.backend.getUpNextQueue
            ),
            androidAuto: !!this.backend.isAndroidAutoConnected,
        };
    }

    private async ensureAdapterAutoPlay(targetKey: string) {
        const retryDelays = [180, 520, 1100];
        const serial = this.videoOwnershipSerial;
        for (let retryDelay of retryDelays) {
            await delay(retryDelay);

            if (!this.playbackIntent.mayAutoPlay()) {
                trace("自动播放补偿取消：用户暂停了或系统打断着", {
                    targetKey,
                    pausedByUser: this.playbackIntent.isPausedByUser,
                    interrupted: this.playbackIntent.isInterrupted,
                });
                return;
            }

            const currentMusic = this.currentMusic;
            if (
                !currentMusic ||
                getMediaUniqueKey(currentMusic) !== targetKey
            ) {
                trace("自动播放补偿取消", {
                    targetKey,
                    currentKey: currentMusic
                        ? getMediaUniqueKey(currentMusic)
                        : null,
                });
                return;
            }

            const activeTrack = await this.backend
                .getActiveTrack?.()
                .catch(() => null);
            const activeMusic = this.resolveMusicFromAdapterTrack(
                activeTrack as Partial<IMusic.IMusicItem> | null,
            );
            const activeKey = activeMusic
                ? getMediaUniqueKey(activeMusic)
                : null;
            if (activeKey && activeKey !== targetKey) {
                trace("自动播放补偿等待目标曲", {
                    targetKey,
                    activeKey,
                });
                continue;
            }

            const state = await this.backend.getState().catch(() => "idle");
            if (serial !== this.videoOwnershipSerial || this.videoOwnsPlayback ||
                !this.playbackIntent.mayAutoPlay() || !this.currentMusic ||
                getMediaUniqueKey(this.currentMusic) !== targetKey) return;
            if (state === "playing") {
                return;
            }

            trace("自动播放补偿", {
                targetKey,
                state,
                retryDelay,
            });
            await this.backend.play();
        }
    }

    private resolveResumeSeekTime(musicItem: IMusic.IMusicItem) {
        const itemCurrentTime = this.normalizeProgress(
            (musicItem as any)?._currentTime,
        );
        if (itemCurrentTime) {
            return itemCurrentTime;
        }

        const progress = this.normalizeProgress(
            PersistStatus.get("music.progress"),
        );
        if (!progress) {
            return undefined;
        }

        const persistedMusic = PersistStatus.get("music.musicItem");
        if (persistedMusic && !isSameMediaItem(musicItem, persistedMusic)) {
            return undefined;
        }

        return progress;
    }

    // 设置音源
    private async setTrackSource(
        track: MusicFreePlayerTrack,
        autoPlay = true,
        seekTo?: number,
        preservePosition = false,
        sourceToken?: IQualityChangeRequestToken,
        ownsCommit = false,
    ): Promise<void> {
        if (!ownsCommit) {
            const token = sourceToken ?? this.qualityChangeCoordinator.begin();
            await this.qualityChangeCoordinator.runLatest(token, () => this.setTrackSource(track, autoPlay, seekTo, preservePosition, token, true));
            return;
        }
        const current = () => !sourceToken || this.qualityChangeCoordinator.isActive(sourceToken);
        if (!current()) return;
        perfMark("track-load", {
            key: getMediaUniqueKey(track as unknown as IMusic.IMusicItem),
            autoPlay,
        });
        const queueIndex = this.getMusicIndexInPlayList(
            track as unknown as IMusic.IMusicItem,
        );
        const queueMusic =
            queueIndex >= 0 ? this.playList[queueIndex] : null;
        const trackWithCurrentArtwork = mergeResolvedArtwork(
            track,
            isSameMediaItem(
                this.currentMusic,
                track as unknown as IMusic.IMusicItem,
            )
                ? this.currentMusic?.artwork
                : undefined,
        );
        const trackWithArtwork = mergeResolvedArtwork(
            trackWithCurrentArtwork,
            queueMusic?.artwork,
        );
        const clonedTrack = this.patchMediaArtwork(trackWithArtwork);
        if (!clonedTrack) {
            return;
        }
        // 用户暂停着、或者系统打断着，按暂停装载（见 PlaybackIntent）
        const shouldAutoPlay = autoPlay && this.playbackIntent.mayAutoPlay();
        let initialProgress = this.normalizeProgress(seekTo) ?? 0;
        clonedTrack.userAgent = clonedTrack.userAgent || getAppUserAgent();
        const adapterTargetKey = getMediaUniqueKey(
            clonedTrack as unknown as IMusic.IMusicItem,
        );
        const adapterQueue = this.getAdapterQueue(
            clonedTrack as unknown as IMusic.IMusicItem,
        );
        const loadResult = await this.backend.loadQueue(adapterQueue.tracks, adapterQueue.startIndex, {
            autoPlay: shouldAutoPlay,
            ...(preservePosition ? { preservePositionFallback: initialProgress } : {}),
        });
        if (!current()) return;
        const nativeRestored = loadResult &&
            Number.isFinite(loadResult.restoredPosition) && loadResult.restoredPosition >= 0;
        if (nativeRestored) {
            initialProgress = loadResult.restoredPosition;
        }
        await this.syncBackendRepeatMode();
        if (!current()) return;
        const startIndex = adapterQueue.startIndex;
        const lookaheadTracks = adapterQueue.tracks.slice(
            startIndex + 1,
            startIndex + 6,
        );
        this.resolveAdapterQueuedTracks(lookaheadTracks).catch(error => {
            errorLog("预解析下一首失败", error?.message ?? error);
        });
        this.syncPreparedNextTrack("track-source");
        if (this.audioTimelineAvailable) PersistStatus.set(
            "music.musicItem",
            stripEphemeralLocalArtwork(track as IMusic.IMusicItem),
        );
        this.setPersistedPlaybackProgress(initialProgress);
        const currentProgress = setPlayerProgress({
            position: initialProgress,
            duration: Number(track.duration) || 0,
            buffered: initialProgress,
        });
        this.emit(TrackPlayerEvents.ProgressChanged, currentProgress);
        // 先恢复位置再播放，避免重启恢复时短暂从 0 秒出声。
        if (initialProgress > 0 && !nativeRestored) {
            await delay(100);
            if (!current()) return;
            await this.seekTo(initialProgress);
        }
        // 按装好时的意图：装载途中暂停了就不播；装载开始时系统打断着、途中还回了
        // 焦点（或用户又点了播放），照样接着播
        if (current() && autoPlay && this.playbackIntent.mayAutoPlay()) {
            await this.backend.play();
            if (adapterTargetKey) {
                this.ensureAdapterAutoPlay(adapterTargetKey).catch(error => {
                    errorLog("自动播放补偿失败", error?.message ?? error);
                });
            }
        }
    }

    private resolvePreparedNextMusic() {
        return resolvePreparedNextItem({
            currentItem: this.currentMusic,
            queue: this.playList,
            currentIndex: this.currentIndex,
            repeatMode: this.repeatMode,
            playLaterQueueLength: this.playLaterQueue.length,
            isSameItem: isSameMediaItem,
            isSkipped: item => DislikeMusic.isDisliked(item),
        });
    }

    /** resolvePreparedNextMusic 的多首版本，供支持批量预备的后端（如 mpv）使用。 */
    private resolvePreparedNextMusicItems(count: number) {
        return resolvePreparedNextItems({
            currentItem: this.currentMusic,
            queue: this.playList,
            currentIndex: this.currentIndex,
            repeatMode: this.repeatMode,
            playLaterQueueLength: this.playLaterQueue.length,
            isSameItem: isSameMediaItem,
            isSkipped: item => DislikeMusic.isDisliked(item),
            count,
        });
    }

    private syncPreparedNextTrack(reason: string) {
        if (this.backend.prepareNextTracks) {
            this.syncPreparedNextTrackBatch(reason);
            return;
        }
        if (!this.backend.prepareNextTrack) {
            return;
        }

        const serial = ++this.preparedNextSyncSerial;
        const nextMusic = this.resolvePreparedNextMusic();
        const nextTrack = nextMusic
            ? this.createAdapterQueuedTrack(nextMusic)
            : null;
        // 空 URL 会让 adapter 下发 prepareNext(null)，而原生的 prepareNext 在判空
        // 之前就已经 clearPreparedTrack(removeFromPlaylist=true)，且判空分支不打
        // 任何日志——于是唯一的 runway 被静默清掉，完全不可观测。这条 trace 就是
        // 为了让这种情况留下痕迹。
        if (nextMusic && !nextTrack?.url) {
            trace("预备下一首缺少音源，原生 runway 将被清空", {
                reason,
                serial,
                musicId: nextMusic.id,
                platform: nextMusic.platform,
            });
        }

        this.backend
            .prepareNextTrack(nextTrack as any)
            .then(() => {
                trace("同步预备下一首完成", {
                    reason,
                    serial,
                    musicId: nextMusic?.id,
                    platform: nextMusic?.platform,
                });
            })
            .catch(error => {
                if (serial !== this.preparedNextSyncSerial) {
                    return;
                }
                errorLog("同步预备下一首失败", error?.message ?? error);
            });
    }

    /**
     * prepareNextTracks 支持的后端（目前只有 mpv）专用：一次性把接下来
     * TrackPlayer.mpvSourceLookaheadSize 首依次交给原生，让原生自动接续
     * 播完这一批，不需要每首之间都等 JS 醒着再补一次 prepareNext。深度沿用
     * 现有的 JS 侧音源预解析窗口——超出这个窗口的曲目本来就还没解析出 URL，
     * adapter 自己会在 resolveNextCandidate 遇到未解析 URL 时提前截断。
     */
    private syncPreparedNextTrackBatch(reason: string) {
        const serial = ++this.preparedNextSyncSerial;
        const nextMusicItems = this.resolvePreparedNextMusicItems(
            TrackPlayer.mpvSourceLookaheadSize,
        );
        const nextTracks = nextMusicItems.map(item =>
            this.createAdapterQueuedTrack(item),
        );

        if (nextMusicItems.length && !nextTracks[0]?.url) {
            trace("批量预备下一首缺少音源，原生 runway 将被清空", {
                reason,
                serial,
                musicId: nextMusicItems[0].id,
                platform: nextMusicItems[0].platform,
            });
        }

        this.backend
            .prepareNextTracks!(nextTracks.length ? nextTracks : [null as any])
            .then(() => {
                trace("批量同步预备下一首完成", {
                    reason,
                    serial,
                    count: nextTracks.length,
                    musicIds: nextMusicItems.map(item => item.id),
                });
            })
            .catch(error => {
                if (serial !== this.preparedNextSyncSerial) {
                    return;
                }
                errorLog("批量同步预备下一首失败", error?.message ?? error);
            });
    }

    /**
     * 设置播放队列
     * @param newPlayList 播放队列
     * @param persist 是否持久化
     */
    private setPlayList(newPlayList: IMusic.IMusicItem[], persist = true) {
        if (!hasSameQueueOrder(this.playList, newPlayList, isSameMediaItem)) {
            ++this.queueRevision;
            this.invalidateQueueUndo();
        }
        getDefaultStore().set(playListAtom, newPlayList);

        this.playListIndexMap = createMediaIndexMap(newPlayList);

        if (persist) {
            PersistStatus.set(
                "music.playList",
                newPlayList.map(stripEphemeralLocalArtwork),
            );
        }

        this.currentIndex = this.getMusicIndexInPlayList(this.currentMusic);
        // 把最新队列顺序同步给后端：mpv 等「JS 维护队列」的后端据此在洗牌/增删/重排后
        // 重新对齐适配器队列与当前下标，避免下一首跳错。
        const activeKey = this.currentMusic
            ? getMediaUniqueKey(this.currentMusic)
            : null;
        this.backend
            .syncQueueOrder?.(newPlayList as any, activeKey)
            ?.catch(error => {
                errorLog("同步后端队列顺序失败", error?.message ?? error);
            });
        this.syncPreparedNextTrack("playlist");
    }

    private setPlayLaterQueue(queue: IMusic.IMusicItem[]) {
        if (!hasSameQueueOrder(this.playLaterQueue, queue, isSameMediaItem)) {
            ++this.queueRevision;
            this.invalidateQueueUndo();
        }
        getDefaultStore().set(playLaterQueueAtom, queue);
        PersistStatus.set(
            "music.playLaterQueue",
            queue.map(stripEphemeralLocalArtwork),
        );
        this.syncPreparedNextTrack("play-later");
    }

    private async playNextLaterQueue(
        mpvTransitionOwner?: IMpvManualSkipTransition | null,
    ) {
        const [nextMusic, ...restQueue] = this.playLaterQueue;
        if (!nextMusic) {
            return false;
        }

        this.setPlayLaterQueue(restQueue);
        if (!this.isInPlayList(nextMusic)) {
            this.add(
                nextMusic,
                this.currentIndex >= 0 ? this.currentIndex + 1 : undefined,
            );
        }
        await this.startPlayback(nextMusic, true, mpvTransitionOwner);
        return true;
    }

    private async handleMpvNaturalEnd(evt: {
        autoAdvanced?: boolean;
        endedMediaId?: string;
        endedRenditionKind?: "audio" | "mv";
        promotedMediaId?: string;
        queueRevision?: number;
    }) {
        if (this.handlingMpvNaturalEnd) {
            trace("忽略重复的 mpv 自然结束事件", evt);
            return;
        }
        this.handlingMpvNaturalEnd = true;
        const owner = ++this.mpvNaturalEndSequence;
        this.mpvNaturalEndOwner = owner;
        // play() 里的插件取源和原生 loadQueue 都没有超时，一旦挂起，这个重入标志
        // 就会永久为 true，之后所有自然结束都被静默丢弃、再也不会自动切歌。
        // 看门狗保证标志一定会被放开。
        // 定时器句柄用局部常量持有，不再放进实例字段：否则旧处理器的 finally
        // 会把新处理器刚装上的看门狗一起清掉。
        // 自然结束多半发生在后台，看门狗要用后台也走的定时器，否则回前台才触发
        const watchdog = BackgroundTimer.setTimeout(() => {
            if (this.mpvNaturalEndOwner === owner) {
                errorLog(
                    "mpv 自然结束处理超时，强制解除重入锁",
                    `${TrackPlayer.mpvNaturalEndTimeoutMs}ms`,
                );
                this.mpvNaturalEndOwner = 0;
                this.handlingMpvNaturalEnd = false;
            }
        }, TrackPlayer.mpvNaturalEndTimeoutMs);
        const mvCheckpointAtEnd =
            evt.endedRenditionKind === "mv"
                ? this.musicVideo?.checkpoint ?? null
                : null;
        const mvSongAtEnd =
            evt.endedRenditionKind === "mv" ? this.currentMusic : null;
        const mvSessionAtEnd =
            evt.endedRenditionKind === "mv" ? this.musicVideo?.activeSession ?? null : null;
        try {
            this.emit(TrackPlayerEvents.PlayEnd);
            trace("统一处理 mpv 自然结束", {
                ...evt,
                currentIndex: this.currentIndex,
                currentMusicId: this.currentMusic?.id,
                repeatMode: this.repeatMode,
                playLaterLength: this.playLaterQueue.length,
            });

            // 原生 prepared promotion 已经通过身份/token/revision 校验并激活。
            if (evt.autoAdvanced) {
                const syncedMusic =
                    await this.syncCurrentMusicFromBackendActiveTrack(
                        "mpv-natural-end",
                    );
                if (
                    evt.promotedMediaId &&
                    (!syncedMusic ||
                        getMediaUniqueKey(syncedMusic) !== evt.promotedMediaId)
                ) {
                    trace(
                        "mpv 自动提升后 UI 身份复核失败",
                        {
                            promotedMediaId: evt.promotedMediaId,
                            currentMusicId: syncedMusic?.id,
                            currentMusicPlatform: syncedMusic?.platform,
                            queueRevision: evt.queueRevision,
                        },
                        "error",
                    );
                }
                // 原生已经自己进了下一首，但「再下一首」的预载必须在这里无条件补。
                // 以前只靠 syncAdapterCurrentMusic 顺带补（它末尾会调
                // syncPreparedNextTrack("current-music")）：如果 trackChanged 先到
                // 并更新了 currentMusic，上面的 sync 就会在 isSameMediaItem 处直接
                // early-return，两条路都不补，原生手里就没有下一首了。
                // 后果是下一个曲尾只能靠 JS 实时响应；App 在后台时 JS 不一定跑得动，
                // 播放就卡死在曲尾（真机日志：14:09:58 和 14:19:17 两次切歌后都没有
                // prepareNext，随后 14:14 和 14:24 各出现一次 autoAdvanced=false，
                // 后者 JS 没响应，播放停止）。
                this.syncPreparedNextTrack("mpv-auto-advanced");
                // 不 await：取源要走网络，占住 handlingMpvNaturalEnd 重入锁会挡住
                // 后续的自然结束处理。
                this.replenishMpvSourceLookahead("mpv-auto-advanced").catch(
                    error => {
                        errorLog(
                            "补充 mpv 预载音源窗口失败",
                            error?.message ?? error,
                        );
                    },
                );
                return;
            }

            // 1. App“稍后播放”拥有最高优先级。
            if (await this.playNextLaterQueue()) {
                return;
            }

            // 2. 消费后端 play-next/up-next 临时队列，但不让后端决定主队列。
            if (await this.backend.consumeTemporaryNextTrack?.()) {
                return;
            }

            const currentMusic = this.currentMusic;
            if (!currentMusic) {
                await this.backend.stop().catch(() => undefined);
                return;
            }

            // 3. 单曲循环明确重载，禁止 prepared 同一首。
            if (this.repeatMode === MusicRepeatMode.SINGLE) {
                await this.startPlayback(currentMusic, true);
                return;
            }

            // 4/5. 主队列下一首，跳过不喜欢；到末尾时按队列模式回第一首。
            const candidate = findNextPlayableQueueItem(
                this.playList,
                this.currentIndex,
                currentMusic,
                {
                    isSameItem: isSameMediaItem,
                    isSkipped: item => DislikeMusic.isDisliked(item),
                },
            );
            if (candidate) {
                if (DislikeMusic.isDisliked(this.nextMusic)) {
                    this.emit(TrackPlayerEvents.AutoSkipDislikedMusic);
                }
                // play() 会吞掉取源失败，只发事件不再推进。以前一次网络抖动就
                // 让整个后台播放彻底停住，这里对「取不到音源」做有界续播。
                // 只处理 INVALID_SOURCE：缺权限/禁蜂窝仍然必须停下来提示用户，
                // 否则会把整条队列快速跳完。
                let nextCandidate: IMusic.IMusicItem | null = candidate;
                for (
                    let attempt = 0;
                    attempt < TrackPlayer.mpvNaturalEndMaxSourceRetries &&
                        nextCandidate;
                    attempt += 1
                ) {
                    const attemptKey = getMediaUniqueKey(nextCandidate);
                    this.lastInvalidSourceKey = null;
                    await this.startPlayback(nextCandidate, true);
                    if (this.lastInvalidSourceKey !== attemptKey) {
                        return;
                    }
                    const failedItem = nextCandidate;
                    nextCandidate = findNextPlayableQueueItem(
                        this.playList,
                        this.getMusicIndexInPlayList(failedItem),
                        failedItem,
                        {
                            isSameItem: isSameMediaItem,
                            isSkipped: item => DislikeMusic.isDisliked(item),
                        },
                    );
                    trace("自然结束续播取源失败，尝试下一首", {
                        failedMusicId: failedItem.id,
                        failedPlatform: failedItem.platform,
                        nextMusicId: nextCandidate?.id,
                        attempt: attempt + 1,
                    });
                }
                return;
            }

            // 6. 没有可播放项时保持 ended，并明确停止出声。
            await this.backend.stop().catch(() => undefined);
            this.emit(TrackPlayerEvents.NoPlayableMusic);
        } finally {
            BackgroundTimer.clearTimeout(watchdog);
            // 只有仍然持有令牌的处理器才有权释放重入锁；被看门狗放开过的旧处理器
            // 到这里已经不是 owner，必须什么都不做。
            if (this.mpvNaturalEndOwner === owner) {
                if (
                    mvSessionAtEnd !== null &&
                    this.musicVideo?.activeSession === mvSessionAtEnd &&
                    isSameMediaItem(this.currentMusic, mvSongAtEnd) &&
                    this.musicVideo.snapshot.phase !== "audio"
                ) {
                    const remainingCheckpoint =
                        this.musicVideo.checkpoint ?? mvCheckpointAtEnd;
                    this.musicVideo.leaveForSongChange();
                    if (
                        remainingCheckpoint &&
                        mvSongAtEnd &&
                        isSameMediaItem(this.currentMusic, mvSongAtEnd)
                    ) {
                        const restored = setPlayerProgress(
                            {
                                position: remainingCheckpoint.positionSeconds,
                                duration: Number(mvSongAtEnd.duration) || 0,
                                buffered: remainingCheckpoint.positionSeconds,
                            },
                            Number(mvSongAtEnd.duration) || 0,
                        );
                        this.emit(TrackPlayerEvents.ProgressChanged, restored);
                        this.setPersistedPlaybackProgress(
                            remainingCheckpoint.positionSeconds,
                            Date.now(),
                            true,
                        );
                    }
                }
                this.mpvNaturalEndOwner = 0;
                this.handlingMpvNaturalEnd = false;
            }
        }
    }

    private async skipAutoDislikedMusic() {
        const currentMusic = this.currentMusic;
        if (!currentMusic || !DislikeMusic.isDisliked(currentMusic)) {
            return false;
        }

        const candidate = findNextPlayableQueueItem(
            this.playList,
            this.currentIndex,
            currentMusic,
            {
                isSameItem: isSameMediaItem,
                isSkipped: item => DislikeMusic.isDisliked(item),
            },
        );
        if (candidate) {
            this.emit(TrackPlayerEvents.AutoSkipDislikedMusic);
            await this.startPlayback(candidate, true);
            return true;
        }

        await this.pause().catch(() => undefined);
        this.emit(TrackPlayerEvents.NoPlayableMusic);
        return false;
    }

    /**************** 辅助函数 -- 工具方法 ****************/
    private shrinkPlayListToSize = (
        queue: IMusic.IMusicItem[],
        targetIndex = this.currentIndex,
    ) => {
        // 播放列表上限，太多无法缓存状态
        if (queue.length > TrackPlayer.maxMusicQueueLength) {
            if (targetIndex < TrackPlayer.halfMaxMusicQueueLength) {
                queue = queue.slice(0, TrackPlayer.maxMusicQueueLength);
            } else {
                const right = Math.min(
                    queue.length,
                    targetIndex + TrackPlayer.halfMaxMusicQueueLength,
                );
                const left = Math.max(
                    0,
                    right - TrackPlayer.maxMusicQueueLength,
                );
                queue = queue.slice(left, right);
            }
        }
        return queue;
    };

    private mergeTrackSource(
        mediaItem: ICommon.IMediaBase,
        props: Record<string, any> | undefined,
    ): ICommon.IMediaBase & Record<string, any> {
        const merged = {
            ...mediaItem,
            ...(props ?? {}),
            id: mediaItem.id,
            platform: mediaItem.platform,
        } as ICommon.IMediaBase & Record<string, any>;
        merged.userAgent = merged.userAgent || getAppUserAgent();
        return merged;
    }

    private sortByTimestampAndIndex(array: any[], newArray = false) {
        if (newArray) {
            array = [...array];
        }
        return array.sort((a, b) => {
            const ts = a[timeStampSymbol] - b[timeStampSymbol];
            if (ts !== 0) {
                return ts;
            }
            return a[sortIndexSymbol] - b[sortIndexSymbol];
        });
    }

    private createAdapterQueuedTrack(musicItem: IMusic.IMusicItem) {
        return this.patchMediaArtwork({
            ...musicItem,
            // Remote sources enter the native queue only after createPlayableSource
            // has completed URL and DNS validation in resolveAdapterQueuedTracks.
            url: getSafeUnresolvedQueueUrl(musicItem.url),
            userAgent: getAppUserAgent(),
            musicItem,
        } as unknown as MusicFreePlayerTrack) as MusicFreePlayerTrack;
    }

    private async syncAdapterQueueInsert(
        musicItems: IMusic.IMusicItem[],
        index?: number,
    ) {
        if (!this.backend.addQueueTracks || musicItems.length === 0) {
            return;
        }
        await this.backend.addQueueTracks(
            musicItems.map(item => this.createAdapterQueuedTrack(item)),
            index,
        );
    }

    private async syncAdapterQueueRemove(musicItem: IMusic.IMusicItem) {
        if (!this.backend.removeQueueTrack) {
            return;
        }
        await this.backend.removeQueueTrack(
            this.createAdapterQueuedTrack(musicItem),
        );
    }

    private getAdapterQueue(currentTrack: IMusic.IMusicItem) {
        const fallbackTrack = this.patchMediaArtwork(
            currentTrack as unknown as MusicFreePlayerTrack,
        ) as MusicFreePlayerTrack;
        if (this.playList.length === 0) {
            return {
                tracks: [fallbackTrack],
                startIndex: 0,
            };
        }

        const currentIndex = this.getMusicIndexInPlayList(currentTrack);
        if (currentIndex < 0) {
            // 以前这里回落成 0，等于「让后端从队列第一首开始播」，
            // 重启恢复时身份对不上就会播成第一首。只加载这一首更符合调用语义。
            trace("当前歌曲不在播放列表中，仅加载单曲队列", {
                musicId: currentTrack.id,
                platform: currentTrack.platform,
                queueLength: this.playList.length,
            });
            return {
                tracks: [fallbackTrack],
                startIndex: 0,
            };
        }
        const startIndex = currentIndex;
        const currentKey = getMediaUniqueKey(currentTrack);
        const tracks = this.playList.map(musicItem => {
            if (getMediaUniqueKey(musicItem) === currentKey) {
                return fallbackTrack;
            }
            return this.createAdapterQueuedTrack(musicItem);
        });

        return {
            tracks,
            startIndex,
        };
    }

    private resolveMusicFromAdapterTrack(
        track?: Partial<IMusic.IMusicItem> | null,
        preferredIndex?: number | null,
    ) {
        if (
            typeof preferredIndex === "number" &&
            preferredIndex >= 0 &&
            preferredIndex < this.playList.length
        ) {
            const indexedMusic = this.playList[preferredIndex];
            if (
                indexedMusic &&
                (!track?.platform ||
                    !track.id ||
                    isSameMediaItem(
                        indexedMusic,
                        track as Partial<IMusic.IMusicItem> as IMusic.IMusicItem,
                    ))
            ) {
                return indexedMusic;
            }
        }
        const nestedMusicItem = (track as {musicItem?: IMusic.IMusicItem})
            ?.musicItem;
        if (nestedMusicItem?.platform && nestedMusicItem.id) {
            const nestedIndex = this.playListIndexMap.getIndex(
                nestedMusicItem as ICommon.IMediaBase,
            );
            if (nestedIndex >= 0) {
                return this.playList[nestedIndex];
            }
            return nestedMusicItem;
        }
        if (!track?.platform || !track.id) {
            return null;
        }
        const index = this.playListIndexMap.getIndex(
            track as ICommon.IMediaBase,
        );
        return index >= 0 ? this.playList[index] : null;
    }

    private async syncCurrentMusicFromBackendActiveTrack(reason?: unknown) {
        const syncSerial = ++this.mpvActiveTrackSyncSerial;
        const activeTrack = await this.backend
            .getActiveTrack?.()
            .catch(error => {
                errorLog(
                    "同步 mpv 当前曲目失败：读取 active track 失败",
                    error?.message ?? error,
                );
                return null;
            });
        if (syncSerial !== this.mpvActiveTrackSyncSerial) {
            return null;
        }
        if (!activeTrack) {
            return null;
        }
        const activeIndex = await this.backend
            .getActiveTrackIndex?.()
            .catch(() => null);
        if (syncSerial !== this.mpvActiveTrackSyncSerial) {
            return null;
        }
        const preferredIndex =
            typeof activeIndex === "number" ? activeIndex : undefined;
        const activeMusic = this.resolveMusicFromAdapterTrack(
            activeTrack as Partial<IMusic.IMusicItem>,
            preferredIndex,
        );
        if (
            activeMusic &&
            this.shouldIgnoreMpvActiveMusicDuringManualSkip(
                activeMusic,
                reason,
            )
        ) {
            return null;
        }
        if (activeMusic && isSameMediaItem(this.currentMusic, activeMusic)) {
            return this.currentMusic;
        }
        const syncedMusic = this.syncAdapterCurrentMusic(
            activeTrack as Partial<IMusic.IMusicItem>,
            reason,
            preferredIndex,
        );
        if (syncedMusic) {
            return syncedMusic;
        }
        const indexedMusic =
            typeof preferredIndex === "number"
                ? this.playList[preferredIndex]
                : null;
        if (indexedMusic) {
            const fallbackMusic = activeTrack?.url
                ? (this.mergeTrackSource(indexedMusic, {
                    url: activeTrack.url,
                    headers: activeTrack.headers,
                    userAgent: activeTrack.userAgent,
                    allowInsecureHttpPlayback:
                        activeTrack.allowInsecureHttpPlayback,
                    trustedLocalMediaProxy:
                        activeTrack.trustedLocalMediaProxy,
                    ekey: activeTrack.ekey,
                    cek: activeTrack.cek,
                    playbackSource: activeTrack.playbackSource,
                }) as IMusic.IMusicItem)
                : indexedMusic;
            this.setCurrentMusic(fallbackMusic);
            setPlayerProgress({
                position: 0,
                duration: Number(fallbackMusic.duration) || 0,
                buffered: 0,
            });
            this.syncPreparedNextTrack("mpv-active-index");
            return fallbackMusic;
        }
        if (activeTrack?.platform && activeTrack.id) {
            const fallbackMusic = activeTrack as IMusic.IMusicItem;
            this.setCurrentMusic(fallbackMusic);
            setPlayerProgress({
                position: 0,
                duration: Number(fallbackMusic.duration) || 0,
                buffered: 0,
            });
            this.syncPreparedNextTrack("mpv-active-track");
            return fallbackMusic;
        }
        return null;
    }

    private syncMpvActiveTrackFromProgress(reason?: unknown) {
        const now = Date.now();
        if (now - this.lastMpvActiveTrackSyncAt < 1000) {
            return;
        }
        this.lastMpvActiveTrackSyncAt = now;
        this.syncCurrentMusicFromBackendActiveTrack(reason).catch(error => {
            errorLog(
                "同步 mpv 当前曲目失败",
                error?.message ?? error,
            );
        });
    }

    private pruneSourceRecoveryAttempts(now = Date.now()) {
        const minAttemptAt =
            now - TrackPlayer.sourceRecoveryAttemptRetentionMs;
        for (const [key, attemptedAt] of this.sourceRecoveryAttemptedAt) {
            if (
                attemptedAt < minAttemptAt &&
                !this.sourceRecoveryInFlight.has(key)
            ) {
                this.sourceRecoveryAttemptedAt.delete(key);
            }
        }

        const overflow =
            this.sourceRecoveryAttemptedAt.size -
            TrackPlayer.sourceRecoveryAttemptMaxEntries;
        if (overflow <= 0) {
            return;
        }

        const evictableKeys = [...this.sourceRecoveryAttemptedAt.entries()]
            .filter(([key]) => !this.sourceRecoveryInFlight.has(key))
            .sort(([, leftAt], [, rightAt]) => leftAt - rightAt)
            .slice(0, overflow)
            .map(([key]) => key);

        evictableKeys.forEach(key => {
            this.sourceRecoveryAttemptedAt.delete(key);
        });
    }

    private async recoverCurrentSourceAfterPlaybackError(
        error: any,
        activeTrack?: MusicFreePlayerTrack | null,
    ) {
        const recoveryRequest = playbackRecovery.currentRequest();
        const activeMusic = this.resolveMusicFromAdapterTrack(activeTrack);
        // A failed next-song load can leave the previous file active. Resolve
        // the selected song instead of treating that old file as the target.
        const musicItem =
            this.currentMusic && activeMusic && !isSameMediaItem(this.currentMusic, activeMusic)
                ? this.currentMusic
                : activeMusic ?? this.currentMusic;
        if (!musicItem?.platform || !musicItem.id) {
            return false;
        }

        const key = getMediaUniqueKey(musicItem);
        if (this.sourceRecoveryInFlight.has(key)) {
            return true;
        }

        const now = Date.now();
        this.pruneSourceRecoveryAttempts(now);
        const lastAttemptAt = this.sourceRecoveryAttemptedAt.get(key) ?? 0;
        if (now - lastAttemptAt < TrackPlayer.sourceRecoveryCooldownMs) {
            if (this.shouldEvictRecoveredSourceCacheAfterFailure(error, musicItem, activeTrack)) {
                MediaCache.removeMediaCache(musicItem);
                trace("播放源恢复跳过：冷却中，已清理疑似坏缓存", {
                    musicId: musicItem.id,
                    platform: musicItem.platform,
                    errorMessage: error?.message,
                    errorCode: error?.code,
                    nativeCode: error?.nativeCode,
                    nativeMessage: error?.nativeMessage,
                });
            }
            trace("播放源恢复跳过：冷却中", {
                musicId: musicItem.id,
                platform: musicItem.platform,
            });
            return false;
        }

        if (this.videoOwnsPlayback) {
            return false;
        }
        const recoveryToken = this.qualityChangeCoordinator.begin();
        const videoSerial = this.videoOwnershipSerial;
        const progressSerial = this.audioTimelineSerial;
        const owner = this.backend.getRenditionOwner?.();
        const active = this.backend.getActiveRendition?.();
        const audioReady =
            this.audioTimelineAvailable &&
            ((!owner && !active) ||
                (!!owner &&
                    !!active &&
                    owner.mediaId === active.mediaId &&
                    owner.loadGeneration === active.loadGeneration));
        this.sourceRecoveryAttemptedAt.set(key, now);
        this.sourceRecoveryInFlight.add(key);
        try {
            const progress = audioReady
                ? await this.backend.getProgress().catch(() => getDefaultStore().get(progressAtom))
                : null;
            const seekTo =
                audioReady &&
                progressSerial === this.audioTimelineSerial &&
                this.audioTimelineAvailable
                    ? this.normalizeProgress(progress?.position) ?? 0
                    : 0;
            const source = await this.sourceResolver.resolveFreshMediaSource(musicItem);
            if (
                !this.qualityChangeCoordinator.isActive(recoveryToken) ||
                videoSerial !== this.videoOwnershipSerial ||
                this.videoOwnsPlayback ||
                playbackRecovery.currentRequest() !== recoveryRequest ||
                !source?.url ||
                !isSameMediaItem(this.currentMusic, musicItem)
            ) {
                return false;
            }

            const recoveredTrack = this.mergeTrackSource(musicItem, source) as MusicFreePlayerTrack;
            recoveredTrack.userAgent = recoveredTrack.userAgent || getAppUserAgent();
            trace("播放源恢复：重新解析成功", {
                backend: this.backend.name,
                musicId: musicItem.id,
                platform: musicItem.platform,
                errorMessage: error?.message,
            });
            await this.setTrackSource(recoveredTrack, true, seekTo, false, recoveryToken);
            if (
                !this.qualityChangeCoordinator.isActive(recoveryToken) ||
                videoSerial !== this.videoOwnershipSerial ||
                this.videoOwnsPlayback ||
                playbackRecovery.currentRequest() !== recoveryRequest ||
                !this.isCurrentMusic(musicItem)
            ) {
                return false;
            }
            this.setCurrentMusic(recoveredTrack as IMusic.IMusicItem);
            const resolvedQuality = source.quality ?? recoveredTrack.playbackSource?.quality;
            if (resolvedQuality) {
                this.setQuality(resolvedQuality);
            }
            return true;
        } catch (recoveryError: any) {
            errorLog("播放源恢复失败", recoveryError?.message ?? recoveryError);
            return false;
        } finally {
            this.sourceRecoveryInFlight.delete(key);
        }
    }

    private shouldEvictRecoveredSourceCacheAfterFailure(
        error: any,
        musicItem: IMusic.IMusicItem,
        activeTrack?: MusicFreePlayerTrack | null,
    ) {
        return shouldEvictRecoveredRemoteSourceCacheAfterFailure({
            error,
            isLocalSource:
                !!getLocalPath(musicItem) ||
                !!LocalMusicSheet.isLocalMusic(musicItem),
            wasRecoveredSource:
                !!activeTrack?.playbackSource?.recovered ||
                !!musicItem.playbackSource?.recovered,
        });
    }

    private async resolveMpvTransitionTrackSource(
        musicItem: IMusic.IMusicItem,
        transition: IMpvManualSkipTransition,
    ) {
        if (!this.isMpvManualSkipTransitionActive(transition)) {
            return null;
        }
        try {
            const [source, artwork] = await Promise.all([
                this.sourceResolver.resolveDirectMediaSource(
                    musicItem,
                    transition.timedOutSources,
                ),
                resolveLocalMusicArtwork(musicItem).catch(() => ""),
            ]);
            if (!this.isMpvManualSkipTransitionActive(transition)) {
                return null;
            }
            if (!source?.url) {
                trace(
                    "MPV 切歌目标未获得可播放 URL",
                    {
                        reason: transition.reason,
                        musicId: musicItem.id,
                        platform: musicItem.platform,
                    },
                    "error",
                );
                return null;
            }

            const resolvedMusic =
                artwork && !getDirectArtworkUri(musicItem.artwork)
                    ? ({ ...musicItem, artwork } as IMusic.IMusicItem)
                    : musicItem;
            if (resolvedMusic !== musicItem) {
                this.replacePlayListMusicIfPresent(resolvedMusic, false);
            }
            const updatedTrack = this.patchMediaArtwork(
                this.mergeTrackSource(
                    resolvedMusic,
                    source,
                ) as unknown as MusicFreePlayerTrack,
            );
            if (!updatedTrack?.url) {
                return null;
            }
            const queueIndex = this.getMusicIndexInPlayList(resolvedMusic);
            await this.backend.updateTrack(
                updatedTrack,
                queueIndex >= 0 ? queueIndex : undefined,
            );
            return this.isMpvManualSkipTransitionActive(transition)
                ? updatedTrack
                : null;
        } catch (error: any) {
            errorLog(
                "MPV 切歌目标音源解析失败",
                error?.message ?? error,
            );
            return null;
        }
    }

    private async resolveAdapterQueuedTracks(
        tracks: Array<Partial<IMusic.IMusicItem>>,
        transitionToken?: IMpvTrackTransitionToken,
    ) {
        for (let track of tracks) {
            if (
                transitionToken &&
                !this.mpvTrackTransitionGate.isActive(transitionToken)
            ) {
                return;
            }
            const musicItem = this.resolveMusicFromAdapterTrack(track);
            if (!musicItem) {
                continue;
            }

            const key = getMediaUniqueKey(musicItem);
            if (this.pendingQueueSourceRequests.has(key)) {
                continue;
            }

            this.pendingQueueSourceRequests.add(key);
            try {
                const [source, artwork] = await Promise.all([
                    this.sourceResolver.resolveDirectMediaSource(musicItem),
                    resolveLocalMusicArtwork(musicItem).catch(() => ""),
                ]);
                if (
                    transitionToken &&
                    !this.mpvTrackTransitionGate.isActive(transitionToken)
                ) {
                    return;
                }
                const resolvedMusic =
                    artwork && !getDirectArtworkUri(musicItem.artwork)
                        ? ({ ...musicItem, artwork } as IMusic.IMusicItem)
                        : musicItem;
                if (resolvedMusic !== musicItem) {
                    this.replacePlayListMusicIfPresent(resolvedMusic, false);
                }
                if (!source?.url) {
                    continue;
                }
                const updatedTrack = this.patchMediaArtwork(
                    this.mergeTrackSource(
                        resolvedMusic,
                        source,
                    ) as unknown as MusicFreePlayerTrack,
                );
                if (updatedTrack) {
                    if (
                        transitionToken &&
                        !this.mpvTrackTransitionGate.isActive(
                            transitionToken,
                        )
                    ) {
                        return;
                    }
                    trace("预解析音源成功", {
                        musicId: musicItem.id,
                        platform: musicItem.platform,
                    });
                    await this.backend.updateTrack(updatedTrack);
                }
            } catch (error: any) {
                errorLog("预解析音源失败", error?.message ?? error);
            } finally {
                this.pendingQueueSourceRequests.delete(key);
            }
        }
        this.syncPreparedNextTrack("source-resolved");
    }

    private syncAdapterCurrentMusic(
        track?: Partial<IMusic.IMusicItem> | null,
        reason?: unknown,
        preferredIndex?: number | null,
    ) {
        const musicItem = this.resolveMusicFromAdapterTrack(
            track,
            preferredIndex,
        );
        if (!musicItem) {
            return null;
        }
        const adapterArtwork = getDirectArtworkUri(track?.artwork);
        const syncedMusic = this.mergeTrackSource(musicItem, {
            ...(track?.url
                ? {
                    url: track.url,
                    headers: track.headers,
                    userAgent: track.userAgent,
                    allowInsecureHttpPlayback:
                        track.allowInsecureHttpPlayback,
                    trustedLocalMediaProxy: track.trustedLocalMediaProxy,
                    ekey: track.ekey,
                    cek: track.cek,
                    playbackSource: track.playbackSource,
                }
                : {}),
            ...(adapterArtwork ? { artwork: adapterArtwork } : {}),
        }) as IMusic.IMusicItem;
        const shouldResetProgress =
            !isSameMediaItem(this.currentMusic, syncedMusic) ||
            reason === "repeat";
        this.setCurrentMusic(syncedMusic);
        if (shouldResetProgress) {
            this.setPersistedPlaybackProgress(0);
            setPlayerProgress({
                position: 0,
                duration: Number(syncedMusic.duration) || 0,
                buffered: 0,
            });
        }
        this.syncPreparedNextTrack("current-music");
        return syncedMusic;
    }

    /**
     * 原生 prepared-next 只能预载「已经解析出 URL」的曲目：URL 为空时 adapter 会
     * 下发 prepareNext(null)，原生随即清空 runway。而音源预解析窗口原先只在显式
     * 加载（setTrackSource）时铺一次、覆盖之后 5 首，原生自动切歌会消耗窗口却不会
     * 补充。真机日志两轮都精确复现：显式加载后正好 5 次 autoAdvanced=true，第 6 个
     * 曲尾就变成 autoAdvanced=false，此后每个曲尾都要靠 JS 实时取源；App 在后台时
     * JS 迟到一次，播放就停在曲尾。所以每次自动切歌后都要把窗口向前补齐。
     */
    private async replenishMpvSourceLookahead(reason: string) {
        if (!this.backend.getTracksNeedingUrls) {
            return;
        }
        const startIndex = this.currentIndex;
        if (startIndex < 0) {
            return;
        }
        // 窗口必须和推进逻辑一样回绕：列表循环走到队尾时，下一首就是队首，
        // 而队首的 URL 可能是很久以前解析的。以前这里用 slice 不回绕，队尾时
        // 窗口为空直接 return，首曲的音源永远得不到刷新——回绕预载就会拿到
        // 一个过期 URL。offset 上限取 length-1，保证不会把当前曲自己算进来。
        const lookahead = Math.min(
            TrackPlayer.mpvSourceLookaheadSize,
            Math.max(this.playList.length - 1, 0),
        );
        const window: IMusic.IMusicItem[] = [];
        for (let offset = 1; offset <= lookahead; offset += 1) {
            const item = getWrappedQueueItem(this.playList, startIndex + offset);
            if (item) {
                window.push(item);
            }
        }
        if (!window.length) {
            return;
        }
        const needingUrls = await this.backend
            .getTracksNeedingUrls()
            .catch(() => [] as Array<Partial<IMusic.IMusicItem> | null | undefined>);
        const needingKeys = new Set(
            needingUrls
                .filter(Boolean)
                .map(track =>
                    getMediaUniqueKey(track as IMusic.IMusicItem),
                ),
        );
        const pending = window.filter(item =>
            needingKeys.has(getMediaUniqueKey(item)),
        );
        if (!pending.length) {
            return;
        }
        trace("补充 mpv 预载音源窗口", {
            reason,
            count: pending.length,
            startIndex,
        });
        // resolveAdapterQueuedTracks 末尾会调 syncPreparedNextTrack("source-resolved")，
        // URL 落地后 runway 会自动重新武装。
        await this.resolveAdapterQueuedTracks(pending);
    }

    private getBackendRepeatMode(
        mode: MusicRepeatMode = this.repeatMode,
    ): PlayerAdapterRepeatMode {
        if (mode === MusicRepeatMode.SINGLE) {
            return "track";
        }
        return "queue";
    }

    private async syncBackendRepeatMode() {
        await this.backend.setRepeatMode?.(this.getBackendRepeatMode());
    }

    private handlePlayFail() {
        trace("播放失败，不执行 JS 自动下一曲");
    }

    private recordPlaybackError(error: any) {
        const message = this.sanitizeDiagnosticText(
            error?.message ?? String(error ?? ""),
        );
        if (!message) {
            return;
        }
        this.recentPlaybackErrors = [
            {
                message,
                code: error?.code,
                createdAt: Date.now(),
            },
            ...this.recentPlaybackErrors,
        ].slice(0, 5);
    }

    private sanitizeDiagnosticText(value: string) {
        return value
            .replace(
                /(authorization|cookie|token|password)=([^&\s]+)/gi,
                "$1=***",
            )
            .replace(
                /(authorization|cookie|token|password):\s*([^\n]+)/gi,
                "$1: ***",
            );
    }

    private getDiagnosticUrlType(url?: string | null) {
        if (!url) {
            return "none";
        }
        const lowerUrl = url.toLowerCase();
        if (lowerUrl.includes(".m3u8")) {
            return "hls";
        }
        if (lowerUrl.startsWith("http://") || lowerUrl.startsWith("https://")) {
            return "http";
        }
        if (lowerUrl.startsWith("file://")) {
            return "file";
        }
        if (lowerUrl.startsWith("content://")) {
            return "content";
        }
        return "other";
    }

    /** 用户看得到的播放失败：留下失败提示，并记进播放统计 */
    private reportPlaybackFailure(
        request: number,
        musicItem: IMusic.IMusicItem,
        failure: MediaSourceFailure,
    ) {
        if (!playbackRecovery.report(request, musicItem, failure)) {
            return false;
        }
        if (musicItem.platform && musicItem.platform !== localPluginPlatform) {
            this.playedAttemptRun = null;
            recordPlayAttempt({
                at: Date.now(),
                platform: musicItem.platform,
                outcome: "failed",
                code: failure.code,
                quality: failure.quality,
            });
        }
        return true;
    }

    /**
     * 每一遍从头放出来 2 秒记一次“播放了”（换源播放的记为 alternate）。暂停后继续、
     * 往后拖进度还是同一遍；重播、单曲循环、拖回开头算新的一遍。
     */
    private notePlayedAttempt(position: number, state: PlayerBackendState) {
        const musicItem = this.currentMusic;
        if (!musicItem?.platform || musicItem.platform === localPluginPlatform) {
            return;
        }
        const key = getMediaUniqueKey(musicItem);
        const run = this.playedAttemptRun;
        if (!run || run.key !== key || (position < 3 && position + 3 < run.position)) {
            this.playedAttemptRun = { key, position, recorded: false };
        } else {
            run.position = position;
        }
        const current = this.playedAttemptRun!;
        if (current.recorded || position < 2 || state !== "playing") {
            return;
        }
        current.recorded = true;
        const via = getDefaultStore().get(alternateSourceInUseAtom)[key];
        recordPlayAttempt({
            at: Date.now(),
            platform: musicItem.platform,
            outcome: via ? "alternate" : "played",
            via,
            quality: getDefaultStore().get(resolvedQualityAtom),
        });
    }

    /** 记下这首歌现在是不是由其他来源在播，播放页据此显示来源 */
    private noteAlternateInUse(
        musicItem: IMusic.IMusicItem,
        alternate: IMusic.IMusicItem | null,
    ) {
        const key = getMediaUniqueKey(musicItem);
        const store = getDefaultStore();
        const current = store.get(alternateSourceInUseAtom);
        if (alternate) {
            if (current[key] !== alternate.platform) {
                store.set(alternateSourceInUseAtom, {
                    ...current,
                    [key]: alternate.platform,
                });
            }
        } else if (key in current) {
            const next = { ...current };
            delete next[key];
            store.set(alternateSourceInUseAtom, next);
        }
    }

    private patchMediaArtwork(track: MusicFreePlayerTrack) {
        if (!track) {
            return null;
        }
        const artwork = getNativeArtworkUri(track.artwork);

        return {
            ...track,
            // System media notifications can only resolve real URIs. The RN
            // bundled default artwork is still applied by UI image components.
            artwork: artwork || undefined,
        };
    }
}

export function useHasMusicVideo() {
    usePluginRuntimeRevision();
    const current = useAtomValue(currentMusicAtom);
    const known = useAtomValue(knownMusicVideoAtom);
    return (
        !!current &&
        known?.key === getMediaUniqueKey(current) &&
        known.available &&
        known.revision === getPluginRuntimeRevision() &&
        trackPlayer.supportsMusicVideo()
    );
}


export const useMusicVideoState = () => useAtomValue(musicVideoAtom);
export function useMusicVideoView() {
    const state = useMusicVideoState();
    return useMemo(() => describeMusicVideoView(state), [state]);
}
export const usePlayList = () => useAtomValue(playListAtom);
export const usePlayLaterQueue = () => useAtomValue(playLaterQueueAtom);
export const useQueueUndo = () => useAtomValue(queueUndoAtom);
export const getQueueUndoNotice = () => getDefaultStore().get(queueUndoAtom);
export const useCurrentMusic = () => useAtomValue(currentMusicAtom);
export const useRepeatMode = () => useAtomValue(repeatModeAtom);
export const useMusicQuality = () => useAtomValue(resolvedQualityAtom);
/** 当前这首歌正由哪个其他来源播放；用的是原来源时为 null */
export function useAlternateSourceInUse() {
    const currentMusic = useAtomValue(currentMusicAtom);
    const inUse = useAtomValue(alternateSourceInUseAtom);
    return currentMusic ? inUse[getMediaUniqueKey(currentMusic)] ?? null : null;
}
export function useMusicState() {
    const musicState = useAtomValue(musicStateAtom);
    const playerReady = useAtomValue(playerReadyAtom);

    useEffect(() => {
        if (!shouldHydratePlayerHooks(playerReady)) {
            return;
        }
        let cancelled = false;
        trackPlayer.playerAdapter
            .getState()
            .then(state => {
                if (!cancelled) {
                    getDefaultStore().set(musicStateAtom, state);
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [playerReady]);

    return musicState;
}

const foregroundProgress = createForegroundProgressStore(
    () => getDefaultStore().get(progressAtom),
    listener => getDefaultStore().sub(progressAtom, listener),
    () => AppState.currentState !== "background" && AppState.currentState !== "inactive",
    listener => {
        const subscription = AppState.addEventListener("change", listener);
        return () => subscription.remove();
    },
);

export function useProgress(_updateInterval?: number) {
    const progress = useSyncExternalStore(foregroundProgress.subscribe, foregroundProgress.getSnapshot);
    const playerReady = useAtomValue(playerReadyAtom);

    useEffect(() => {
        if (!shouldHydratePlayerHooks(playerReady)) {
            return;
        }
        let cancelled = false;
        const serial = trackPlayer.timelineSerial;
        trackPlayer
            .getProgress()
            .then(currentProgress => {
                if (!cancelled && serial === trackPlayer.timelineSerial) {
                    setPlayerProgress(
                        currentProgress,
                        trackPlayer.audioTimelineAvailable ? trackPlayer.currentMusic?.duration ?? 0 : 0,
                    );
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [playerReady]);

    return progress;
}
export type { PlayerBackendState as MusicState };

enum PlayFailReason {
    /** 禁止移动网络播放 */
    FORBID_CELLUAR_NETWORK_PLAY = "FORBID_CELLUAR_NETWORK_PLAY",
    /** 播放列表为空 */
    PLAY_LIST_IS_EMPTY = "PLAY_LIST_IS_EMPTY",
    /** 无效源 */
    INVALID_SOURCE = "INVALID_SOURCE",
    /** 缺少本地音频读取权限 */
    MISSING_AUDIO_PERMISSION = "MISSING_AUDIO_PERMISSION",
    /** 非当前音乐 */
}

const trackPlayer = new TrackPlayer();
export default trackPlayer;
