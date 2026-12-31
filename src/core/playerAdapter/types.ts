import type { EqualizerConfig, EqualizerStatus } from "./equalizer";
import type { ReplayGainMode } from "./replayGain";

export type PlayerBackendName = "mpv";

export type PlayerBackendState =
    | "idle"
    | "ready"
    | "playing"
    | "paused"
    | "buffering"
    | "stopped"
    | "ended"
    | "error";

export type PlayerAdapterRepeatMode = "off" | "queue" | "track";

export type PlayerAdapterRemoteControlMode = "native-session";

export type PlayerAdapterQueueOperation = "add" | "remove" | "clear" | "update";

export type PlayerAdapterTrackRef<TTrack = PlayerAdapterTrack> =
    | TTrack
    | string;

export type PlayerAdapterEvent =
    | "trackChanged"
    | "playbackStateChanged"
    | "progress"
    | "playbackSeeked"
    | "playbackError"
    | "playEnd"
    | "tracksNeedUpdate"
    | "temporaryQueueChanged"
    | "queuesChanged"
    | "queueChanged"
    | "renditionChanged"
    | "videoNetworkBlocked"
    | "androidAutoConnectionChanged"
    | "remotePlay"
    | "remotePause"
    | "remoteNext"
    | "remotePrevious"
    | "remoteSeek"
    | "remoteStop"
    | "remoteDuck"
    | "remoteInterruption"
    | "remotePlayFromId"
    /** Android Auto 上点了“我喜欢”“最近播放”里的一首（媒体 ID 以 library/ 开头） */
    | "remotePlayFromLibrary"
    /** Android Auto 打开“我喜欢”“最近播放”，要列表内容 */
    | "libraryBrowseRequest";

export interface PlayerAdapterSubscription {
    remove(): void;
}

export interface PlayerAdapterProgress {
    position: number;
    duration: number;
    buffered: number;
    /** Native playback-restart/clock readiness, only needed by rendition consumers. */
    ready?: boolean;
}

/** The actual native load, separately from the logical song in the queue. */
export interface PlayerRenditionIdentity {
    mediaId: string;
    loadGeneration: number;
    kind: "audio" | "mv";
}

/** Public read model: no temporary media URL, headers or original-song mutation. */
export interface PlayerActiveRendition extends PlayerRenditionIdentity {
    ready?: boolean;
    videoId?: string;
    providerKey?: string;
    qualityId?: string;
    qualityLabel?: string;
    timelineId?: string;
}

export interface PlayerRenditionSource {
    url: string;
    headers?: Record<string, string>;
    userAgent?: string;
    allowInsecureHttpPlayback?: boolean;
    trustedLocalMediaProxy?: boolean;
}

export type PlayerRenditionRequest = {
    expected: PlayerRenditionIdentity;
    source: PlayerRenditionSource;
    autoPlay: boolean;
    /** Internal host callback as soon as native schedules the load, before FILE_LOADED. */
    onScheduled?: (receipt: PlayerRenditionReceipt) => void;
    /** Host policy only; never copied from a plugin result. */
    videoNetworkPolicy?: "unmetered" | "allow-metered";
    requireForeground?: boolean;
} & (
    | {
        kind: "mv";
        video: Pick<PlayerActiveRendition,
            "videoId" | "providerKey" | "qualityId" | "qualityLabel" | "timelineId">;
        position: { mode: "start-zero" } | { mode: "preserve-mv" | "resume-suspended-mv"; timelineId: string };
    }
    | {
        kind: "audio";
        position: { mode: "restore-audio"; positionSeconds: number };
    }
);

export interface PlayerRenditionReceipt {
    rendition: PlayerActiveRendition;
    /** Native pause/capture result; never a JS fallback or the new MV's position. */
    outgoingPosition: number | null;
    /** Exact native ready sample that passed the audio-return check, not a later reread. */
    readyProgress?: PlayerAdapterProgress;
}

/** A generation-scoped snapshot of the decoded file, not the device/DAC output. */
export interface PlayerAudioInfo {
    mediaId: string;
    loadGeneration: number;
    codec: string | null;
    sampleRate: number | null;
    channelCount: number | null;
    /** Estimated bits/second; never inferred from a plugin quality label. */
    bitrate: number | null;
}

export interface PlayerAdapterSeekedEvent {
    position: number;
    duration: number;
}

export interface PlayerAdapterPlaybackError {
    code?: string;
    message: string;
    backend?: PlayerBackendName;
    reason?: unknown;
    state?: unknown;
    nativeCode?: string | number;
    nativeMessage?: string;
    raw?: unknown;
}

export interface PlayerAdapterQueueMetadata {
    name?: string;
    description?: string | null;
    artwork?: string | null;
}

export interface PlayerAdapterQueueInfo<TTrack = PlayerAdapterTrack> {
    id: string;
    name: string;
    description?: string | null;
    artwork?: string | null;
    tracks: TTrack[];
}

export interface PlayerAdapterQueuesChangedEvent<TTrack = PlayerAdapterTrack> {
    queues: Array<PlayerAdapterQueueInfo<TTrack>>;
    operation?: PlayerAdapterQueueOperation;
}

export interface PlayerAdapterQueueChangedEvent<TTrack = PlayerAdapterTrack> {
    queueId: string;
    queue: PlayerAdapterQueueInfo<TTrack>;
    operation?: PlayerAdapterQueueOperation;
}

export type PlayerAdapterRemoteCapability =
    | "play"
    | "pause"
    | "next"
    | "previous"
    | "stop"
    | "seek";

export type PlayerAdapterTrackSourceOrigin =
    | "plugin"
    | "direct"
    | "embedded-cache"
    | "similar-plugin"
    | "recovery";

export interface PlayerAdapterTrackSourceMeta {
    quality?: IMusic.IQualityKey;
    origin?: PlayerAdapterTrackSourceOrigin;
    cacheKey?: string;
    recovered?: boolean;
    resolvedAt?: number;
}

export interface PlayerAdapterTrack {
    id: string;
    title: string;
    artist?: string;
    album?: string;
    duration?: number;
    url: string;
    artwork?: string | null;
    headers?: Record<string, string>;
    userAgent?: string;
    ekey?: string;
    cek?: string;
    /** Internal: this remote media URL was accepted under the explicit Android
     * mpv cleartext compatibility switch. Native mpv must still route it
     * through the bounded media proxy instead of loading it directly. */
    allowInsecureHttpPlayback?: boolean;
    /** Internal: the URL is a loopback stream generated by MusicFree itself
     * (for example the CENC proxy). Native players may consume it directly. */
    trustedLocalMediaProxy?: boolean;
    playbackSource?: PlayerAdapterTrackSourceMeta;
    musicItem?: IMusic.IMusicItem;
}

/** Android Auto 列表里的一首 */
export interface PlayerAdapterBrowseItem {
    id: string;
    title: string;
    artist: string;
    album: string;
    artwork?: string | null;
}

export interface PlayerAdapterConfig {
    maxCacheSize?: number;
    progressUpdateEventInterval?: number;
    userAgent?: string;
    showInNotification?: boolean;
    stopWithApp?: boolean;
    notificationIcon?: unknown;
    alwaysPauseOnInterruption?: boolean;
    continuePlaybackOnAppKilled?: boolean;
    capabilities?: PlayerAdapterRemoteCapability[];
    compactCapabilities?: PlayerAdapterRemoteCapability[];
    notificationCapabilities?: PlayerAdapterRemoteCapability[];
    remoteDuckMode?: "pause" | "lowerVolume";
    remoteDuckVolume?: number;
    /** 音量平衡（ReplayGain），见 replayGain.ts */
    equalizer?: EqualizerConfig;
    replayGain?: ReplayGainMode;
}

export interface PlayerAdapterLoadQueueOptions {
    autoPlay?: boolean;
    /** Same-song source replacement: capture the stopped native position, with this fallback. */
    preservePositionFallback?: number;
}

export interface PlayerAdapterLoadQueueResult {
    /** The backend has scheduled restoration; the caller must not seek to an older position. */
    restoredPosition: number;
}

export interface PlayerAdapter<TTrack = PlayerAdapterTrack> {
    readonly name: PlayerBackendName;

    readonly remoteControlMode: PlayerAdapterRemoteControlMode;

    setup(config?: PlayerAdapterConfig): Promise<void>;

    configure(config?: PlayerAdapterConfig): Promise<void>;

    loadQueue(
        tracks: TTrack[],
        startIndex?: number,
        options?: PlayerAdapterLoadQueueOptions,
    ): Promise<void | PlayerAdapterLoadQueueResult>;

    play(): Promise<void>;

    pause(): Promise<void>;

    stop(): Promise<void>;

    reset(): Promise<void>;

    skipToNext(): Promise<void>;

    skipToPrevious(): Promise<void>;

    /** autoPlay 默认 true；用户暂停着、或者系统打断着时传 false，装好不自动播 */
    skipToIndex(
        index: number,
        options?: { autoPlay?: boolean },
    ): Promise<boolean>;

    /**
     * 放弃尚未确认的切歌目标，并重新加载最后一次原生确认的 active track。
     * 仅供拥有“目标/已确认 active”双状态的后端实现失败回滚。
     */
    restoreActiveTrack?(options?: {autoPlay?: boolean}): Promise<boolean>;

    /**
     * 用户明确要播（点播放、点歌、上一首、下一首）。外部暂停（通知栏、锁屏、
     * 耳机、拔耳机）和系统收回音频焦点之后，原生会拦住一切自动出声，只有这里
     * 能解除。
     */
    claimPlayback?(): Promise<void>;
    holdPlayback?(): Promise<void>;

    seekTo(position: number): Promise<void>;

    getProgress(): Promise<PlayerAdapterProgress>;

    getActiveRendition?(): PlayerActiveRendition | null;

    /** Transition ownership, which may still be loading; not an active-file assertion. */
    getRenditionOwner?(): PlayerRenditionIdentity | null;

    replaceRendition?(request: PlayerRenditionRequest): Promise<PlayerRenditionReceipt>;

    cancelRenditionTransition?(): void;
    waitForRenditionScheduling?(): Promise<void>;
    setVideoNetworkPermission?(allowed: boolean): Promise<void>;
    getVideoInfo?(): Promise<{ mediaId: string | null; loadGeneration: number; kind: string; outgoingAudioPosition?: number;
        suspended?: boolean; suspendedPositionAvailable?: boolean; failed?: boolean; positionPreservable?: boolean }>;
    resumeVideo?(policy: "unmetered" | "allow-metered"): Promise<void>;

    getState(): Promise<PlayerBackendState>;

    getTrack?(index: number): Promise<TTrack | null | undefined>;

    getActiveTrack?(): Promise<TTrack | null | undefined>;

    getActiveTrackIndex?(): Promise<number | null | undefined>;

    getRate(): Promise<number>;

    setRate(rate: number): Promise<void>;

    setVolume(volume: number): Promise<void>;

    /** 音量平衡（ReplayGain），改了立刻对正在放的歌生效 */
    setEqualizer?(config: EqualizerConfig): Promise<void>;
    getEqualizerStatus?(): Promise<EqualizerStatus>;
    setReplayGain?(mode: ReplayGainMode): Promise<void>;

    /** 答复 Android Auto 要的列表内容（见 libraryBrowseRequest） */
    clearWidgetSnapshot?(): Promise<void>;
    refreshBrowseChildren?(parentId: string): Promise<void>;
    provideBrowseChildren?(
        parentId: string,
        requestId: string,
        items: PlayerAdapterBrowseItem[],
    ): Promise<void>;

    /** Metadata only. Never resolves a pending load or alters the prepared queue. */
    updateTrackArtwork?(track: TTrack, artwork: string): Promise<void>;

    updateTrack(track: TTrack, index?: number): Promise<void>;

    setRepeatMode?(mode: PlayerAdapterRepeatMode): Promise<void>;

    getRepeatMode?(): Promise<PlayerAdapterRepeatMode>;

    getQueue?(): Promise<Array<TTrack | null | undefined>>;

    getNextTracks?(count: number): Promise<Array<TTrack | null | undefined>>;

    getTracksNeedingUrls?(): Promise<Array<TTrack | null | undefined>>;

    getTracksById?(
        trackIds: string[],
    ): Promise<Array<TTrack | null | undefined>>;

    updateTracks?(tracks: TTrack[]): Promise<void>;

    /**
     * 提前把应用层已经确认的下一首交给后端准备。
     * 仅用于支持 gapless / 预载；传 null 表示撤销预备下一首。
     * 后端不能据此改变应用层队列真相。
     */
    prepareNextTrack?(track?: TTrack | null): Promise<void>;

    /**
     * 批量版 prepareNextTrack：一次性把「未来会依次自然播放的几首」都交给
     * 后端，让后端在每首成功切换后自己往下接续，不需要应用层在每首之间
     * 都醒着再调用一次。仅 mpv 这类「后端自己维护有限 runway」的后端需要
     * 实现；以原生队列为准的后端（如 nitro）不需要，也不应该实现——它们
     * 的「下一首」概念本就不是由这里的单槽预备机制决定的。
     * 数组顺序即为预期的自然播放顺序；后端可以在任意一项失败校验时提前
     * 截断，只预备它能确认连续的那一段前缀。
     */
    prepareNextTracks?(tracks: ReadonlyArray<TTrack | null | undefined>): Promise<void>;

    /** 消费后端自己的 play-next/up-next 临时队列，不触碰主队列。 */
    consumeTemporaryNextTrack?(): Promise<boolean>;

    /** 后端内部一致性诊断；不得用 UI 镜像伪装原生 active 身份。 */
    getPlaybackDiagnostics?(): Promise<Record<string, unknown>>;

    getAudioInfo?(): Promise<PlayerAudioInfo | null>;

    /**
     * 把后端队列整体重排为最新的播放列表顺序（上层在每次 setPlayList 时调用）。
     * 用于像 mpv 这种由 JS 维护队列的后端，在洗牌/增删/重排后重新对齐内部队列与当前下标；
     * nitro 等以原生队列为准的后端无需实现。
     */
    syncQueueOrder?(tracks: TTrack[], activeKey?: string | null): Promise<void>;

    getCurrentQueueId?(): Promise<string | null | undefined>;

    getQueueInfo?(
        queueId?: string | null,
    ): Promise<PlayerAdapterQueueInfo<TTrack> | null | undefined>;

    getAllQueueInfos?(): Promise<Array<PlayerAdapterQueueInfo<TTrack>>>;

    createQueueInfo?(metadata?: PlayerAdapterQueueMetadata): Promise<string>;

    deleteQueueInfo?(queueId: string): Promise<void>;

    loadQueueInfo?(queueId: string, index?: number): Promise<void>;

    updateQueueInfo?(
        queueId: string,
        metadata: PlayerAdapterQueueMetadata,
    ): Promise<void>;

    playTrack?(
        track: PlayerAdapterTrackRef<TTrack>,
        queueId?: string | null,
    ): Promise<void>;

    addQueueTrack?(
        queueId: string,
        track: TTrack,
        index?: number,
    ): Promise<void>;

    addQueueTracks?(tracks: TTrack[], index?: number): Promise<void>;

    removeQueueTrack?(track: PlayerAdapterTrackRef<TTrack>): Promise<void>;

    reorderQueueTrack?(
        track: PlayerAdapterTrackRef<TTrack>,
        newIndex: number,
    ): Promise<void>;

    playNext?(track: PlayerAdapterTrackRef<TTrack>): Promise<void>;

    addToUpNext?(track: PlayerAdapterTrackRef<TTrack>): Promise<void>;

    removeFromPlayNext?(
        track: PlayerAdapterTrackRef<TTrack>,
    ): Promise<boolean>;

    removeFromUpNext?(
        track: PlayerAdapterTrackRef<TTrack>,
    ): Promise<boolean>;

    clearPlayNext?(): Promise<void>;

    clearUpNext?(): Promise<void>;

    reorderTemporaryTrack?(
        track: PlayerAdapterTrackRef<TTrack>,
        newIndex: number,
    ): Promise<boolean>;

    getPlayNextQueue?(): Promise<Array<TTrack | null | undefined>>;

    getUpNextQueue?(): Promise<Array<TTrack | null | undefined>>;

    isAndroidAutoConnected?(): Promise<boolean>;

    addEventListener(
        event: PlayerAdapterEvent,
        listener: (...args: any[]) => void,
    ): PlayerAdapterSubscription;
}
