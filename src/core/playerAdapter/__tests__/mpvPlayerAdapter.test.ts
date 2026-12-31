const mockListeners: Record<string, ((event: any) => void) | undefined> = {};

const mockNativeMpvPlayer = {
    isAvailable: jest.fn(() => true),
    initialize: jest.fn(async () => undefined),
    destroy: jest.fn(async () => undefined),
    loadAndPlay: jest.fn(async (): Promise<number | null | undefined> => undefined),
    prepareNext: jest.fn(async () => undefined),
    prepareNextBatch: jest.fn(async () => undefined),
    pause: jest.fn(async () => undefined),
    resume: jest.fn(async () => undefined),
    claimPlayback: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    seekTo: jest.fn(async () => undefined),
    setVolume: jest.fn(async () => undefined),
    setRate: jest.fn(async () => undefined),
    setEqualizer: jest.fn(async () => undefined),
    setReplayGain: jest.fn(async () => undefined),
    getIsPlaying: jest.fn(async () => true),
    getPosition: jest.fn(async () => 0),
    getDuration: jest.fn(async () => 180),
    getRenditionProgress: jest.fn(async (): Promise<any> => null),
    getAudioInfo: jest.fn(async (): Promise<any> => null),
    isAndroidAutoConnected: jest.fn(async () => false),
    updateQueueSnapshot: jest.fn(async () => undefined),
    updateMetadata: jest.fn(async () => undefined),
    addStateChangedListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.state = cb;
        return { remove: jest.fn() };
    }),
    addProgressListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.progress = cb;
        return { remove: jest.fn() };
    }),
    addActiveTrackChangedListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.active = cb;
        return { remove: jest.fn() };
    }),
    addEndedListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.ended = cb;
        return { remove: jest.fn() };
    }),
    addErrorListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.error = cb;
        return { remove: jest.fn() };
    }),
    addRemoteCommandListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.remote = cb;
        return { remove: jest.fn() };
    }),
    addAndroidAutoConnectionChangedListener: jest.fn(
        (cb: (event: any) => void) => {
            mockListeners.auto = cb;
            return { remove: jest.fn() };
        },
    ),
    addBrowseRequestListener: jest.fn((cb: (event: any) => void) => {
        mockListeners.browse = cb;
        return { remove: jest.fn() };
    }),
    provideBrowseChildren: jest.fn(async () => undefined),
};

jest.mock("../nativeMpvPlayer", () => ({
    __esModule: true,
    ...mockNativeMpvPlayer,
    default: mockNativeMpvPlayer,
}));
jest.mock("@/utils/mediaUtils", () => ({
    getMediaUniqueKey: (item: {platform?: string; id: string}) =>
        item.platform ? `${item.platform}@${item.id}` : item.id,
}));
jest.mock("@/utils/log", () => ({
    trace: jest.fn(),
    errorLog: jest.fn(),
}));
jest.mock("react-native-background-timer", () => ({
    __esModule: true,
    default: { setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms), clearTimeout: (timer: any) => clearTimeout(timer) },
}));

import type { MpvTrack } from "../mpvPlayerAdapter";

const { MpvPlayerAdapter } = require("../mpvPlayerAdapter") as typeof import("../mpvPlayerAdapter");

const track = (id: string): MpvTrack => ({
    id,
    title: id.toUpperCase(),
    url: `https://example.test/${id}.mp3`,
});

async function createAdapter() {
    const adapter = new MpvPlayerAdapter();
    await adapter.setup();
    return adapter;
}

function lastLoadPayload() {
    return (mockNativeMpvPlayer.loadAndPlay.mock.calls as any[]).at(-1)?.[0] as any;
}

function lastPreparePayload() {
    return (mockNativeMpvPlayer.prepareNext.mock.calls as any[]).at(-1)?.[0] as any;
}

function lastBatchPayload() {
    return (mockNativeMpvPlayer.prepareNextBatch.mock.calls as any[]).at(-1)?.[0] as any[];
}

async function confirmLastExplicitLoad() {
    const payload = lastLoadPayload();
    expect(payload).toBeTruthy();
    mockListeners.active?.({
        mediaId: payload.mediaId,
        loadGeneration: payload.loadGeneration,
        prepareToken: 0,
        queueRevision: payload.queueRevision,
        source: "loaded",
    });
    await Promise.resolve();
}

async function flushAsyncEvents() {
    await new Promise(resolve => setTimeout(resolve, 0));
}

describe("MpvPlayerAdapter identity state machine", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        for (const key of Object.keys(mockListeners)) {
            delete mockListeners[key];
        }
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValue(undefined);
        mockNativeMpvPlayer.prepareNext.mockResolvedValue(undefined);
        mockNativeMpvPlayer.prepareNextBatch.mockResolvedValue(undefined);
    });

    it("applies a cover without replacing the active source or re-preparing the next", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();
        await adapter.prepareNextTrack(track("b"));
        jest.clearAllMocks();
        await adapter.updateTrackArtwork(track("a"), "file:///a.jpg");
        await adapter.updateTrackArtwork(track("b"), "file:///b.jpg");
        expect(await adapter.getActiveTrack()).toMatchObject({ ...track("a"), artwork: "file:///a.jpg" });
        expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.prepareNext).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.updateMetadata).toHaveBeenCalledTimes(1);
        expect(mockNativeMpvPlayer.updateMetadata).toHaveBeenCalledWith(
            expect.objectContaining({ artwork: "file:///a.jpg" }),
        );
    });

    it.each([0, 30.4])("returns native-restored position %p for same-song replacement", async position => {
        const adapter = await createAdapter();
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValueOnce(position);
        const result = await adapter.loadQueue([track("a")], 0, {
            autoPlay: false,
            preservePositionFallback: 30,
        });
        expect(lastLoadPayload()).toMatchObject({ autoPlay: false, preservePositionFallback: 30 });
        expect(result).toEqual({ restoredPosition: position });
    });

    it.each([null, NaN, -1])("does not report an invalid native-restored position %p", async position => {
        const adapter = await createAdapter();
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValueOnce(position);
        expect(await adapter.loadQueue([track("a")], 0, { preservePositionFallback: 30 })).toBeUndefined();
    });

    it("ordinary song loads do not request position preservation", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")]);
        expect(lastLoadPayload()).not.toHaveProperty("preservePositionFallback");
    });

    it("commits B and prepared C only after native identity confirmation", async () => {
        const adapter = await createAdapter();
        const changes: any[] = [];
        adapter.addEventListener("trackChanged", event => changes.push(event));

        await adapter.loadQueue([track("a"), track("b"), track("c")], 1);
        expect(await adapter.getActiveTrack()).toBeNull();
        expect(changes).toHaveLength(0);

        await confirmLastExplicitLoad();
        expect((await adapter.getActiveTrack())?.id).toBe("b");
        expect(changes.map(item => item.track.id)).toEqual(["b"]);
        const loaded = lastLoadPayload();
        mockListeners.active?.({
            mediaId: loaded.mediaId,
            loadGeneration: loaded.loadGeneration,
            prepareToken: 0,
            queueRevision: loaded.queueRevision,
            source: "loaded",
        });
        await Promise.resolve();
        expect(changes).toHaveLength(1);

        await adapter.prepareNextTrack(track("c"));
        const prepared = lastPreparePayload();
        expect(prepared.mediaId).toBe("c");
        expect(prepared.prepareToken).toBeGreaterThan(0);

        mockListeners.active?.({
            mediaId: prepared.mediaId,
            loadGeneration: prepared.loadGeneration,
            prepareToken: prepared.prepareToken,
            queueRevision: prepared.queueRevision,
            source: "prepared",
        });
        await Promise.resolve();
        expect((await adapter.getActiveTrack())?.id).toBe("c");
        expect(changes.at(-1)?.reason).toBe("end");

        mockListeners.ended?.({
            reason: "end",
            autoAdvanced: true,
            endedMediaId: "b",
            promotedMediaId: prepared.mediaId,
            loadGeneration: prepared.loadGeneration,
            prepareToken: prepared.prepareToken,
            queueRevision: prepared.queueRevision,
        });
        await Promise.resolve();
        expect(mockNativeMpvPlayer.loadAndPlay).toHaveBeenCalledTimes(1);
    });

    it("passes native media transport trust flags for explicit and prepared loads", async () => {
        const adapter = await createAdapter();
        const cleartextTrack: MpvTrack = {
            ...track("a"),
            url: "http://media.example.test/a.mp3",
            allowInsecureHttpPlayback: true,
        };
        const loopbackTrack: MpvTrack = {
            ...track("b"),
            url: "http://127.0.0.1:1234/l/b.m4a",
            trustedLocalMediaProxy: true,
        };

        await adapter.loadQueue([cleartextTrack, loopbackTrack], 0);

        expect(lastLoadPayload()).toMatchObject({
            url: "http://media.example.test/a.mp3",
            allowInsecureHttpPlayback: true,
            trustedLocalMediaProxy: false,
        });

        await confirmLastExplicitLoad();
        await adapter.prepareNextTrack(loopbackTrack);

        expect(lastPreparePayload()).toMatchObject({
            url: "http://127.0.0.1:1234/l/b.m4a",
            allowInsecureHttpPlayback: false,
            trustedLocalMediaProxy: true,
        });
    });

    it("keeps an accepted promotion when the next prepare starts before ended arrives", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue(
            [track("a"), track("b"), track("c"), track("d")],
            1,
        );
        await confirmLastExplicitLoad();
        await adapter.prepareNextTrack(track("c"));
        const promoted = lastPreparePayload();
        mockNativeMpvPlayer.stop.mockClear();

        adapter.addEventListener("trackChanged", event => {
            if (event.reason === "end" && event.track?.id === "c") {
                adapter.prepareNextTrack(track("d")).catch(() => undefined);
            }
        });

        mockListeners.active?.({
            mediaId: promoted.mediaId,
            loadGeneration: promoted.loadGeneration,
            prepareToken: promoted.prepareToken,
            queueRevision: promoted.queueRevision,
            source: "prepared",
        });
        await flushAsyncEvents();
        expect(lastPreparePayload().mediaId).toBe("d");
        expect((adapter as any).confirmedPromotion?.mediaId).toBe("c");

        mockListeners.ended?.({
            reason: "end",
            autoAdvanced: true,
            endedMediaId: "b",
            promotedMediaId: promoted.mediaId,
            loadGeneration: promoted.loadGeneration,
            prepareToken: promoted.prepareToken,
            queueRevision: promoted.queueRevision,
        });
        await flushAsyncEvents();

        expect(mockNativeMpvPlayer.stop).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.loadAndPlay).toHaveBeenCalledTimes(1);
        expect((await adapter.getActiveTrack())?.id).toBe("c");
    });

    it("commits the promoted item when ended arrives before activeTrackChanged", async () => {
        const adapter = await createAdapter();
        const changes: any[] = [];
        adapter.addEventListener("trackChanged", event => changes.push(event));
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();
        await adapter.prepareNextTrack(track("b"));
        const prepared = lastPreparePayload();

        mockListeners.ended?.({
            reason: "end",
            autoAdvanced: true,
            endedMediaId: "a",
            promotedMediaId: prepared.mediaId,
            loadGeneration: prepared.loadGeneration,
            prepareToken: prepared.prepareToken,
            queueRevision: prepared.queueRevision,
        });
        await flushAsyncEvents();

        expect((await adapter.getActiveTrack())?.id).toBe("b");
        expect(changes.map(item => item.track.id)).toEqual(["a", "b"]);

        mockListeners.active?.({
            mediaId: prepared.mediaId,
            loadGeneration: prepared.loadGeneration,
            prepareToken: prepared.prepareToken,
            queueRevision: prepared.queueRevision,
            source: "prepared",
        });
        await flushAsyncEvents();
        expect(changes.map(item => item.track.id)).toEqual(["a", "b"]);
    });

    it("keeps repeated preparation of the same adjacent item idempotent", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();

        await adapter.prepareNextTrack(track("b"));
        const firstPrepared = lastPreparePayload();
        await adapter.prepareNextTrack(track("b"));

        expect(mockNativeMpvPlayer.prepareNext).toHaveBeenCalledTimes(1);
        expect(lastPreparePayload()).toEqual(firstPrepared);
    });

    it("does not prepare the wrapped first item from the last queue item", async () => {
        const adapter = await createAdapter();
        const playEnds: any[] = [];
        adapter.addEventListener("playEnd", event => playEnds.push(event));
        await adapter.loadQueue([track("a"), track("b"), track("c")], 2);
        await confirmLastExplicitLoad();

        await adapter.prepareNextTrack(track("a"));
        // 没有可预载项时提交的是「带原因的空 url 载荷」，原生据此走跳过分支并
        // 打结构化日志；断言语义（没建立 runway）而不是线格式。
        expect(lastPreparePayload()?.url).toBeFalsy();
        expect(lastPreparePayload()?.skipReason).toBe("index-not-adjacent");

        mockListeners.ended?.({
            reason: "end",
            autoAdvanced: false,
            endedMediaId: "c",
        });
        await Promise.resolve();
        expect((await adapter.getActiveTrack())?.id).toBe("c");
        expect(playEnds).toHaveLength(1);
        expect(mockNativeMpvPlayer.loadAndPlay).toHaveBeenCalledTimes(1);
    });

    it("rejects a late prepared identity after queue revision changes", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b"), track("c")], 1);
        await confirmLastExplicitLoad();
        await adapter.prepareNextTrack(track("c"));
        const stale = lastPreparePayload();

        await adapter.syncQueueOrder([track("a"), track("b"), track("d")]);
        mockListeners.active?.({
            mediaId: stale.mediaId,
            loadGeneration: stale.loadGeneration,
            prepareToken: stale.prepareToken,
            queueRevision: stale.queueRevision,
            source: "prepared",
        });
        await flushAsyncEvents();

        expect(mockNativeMpvPlayer.stop).toHaveBeenCalled();
        expect(lastLoadPayload().mediaId).toBe("b");
    });

    it("does not create a prepared track in single repeat mode", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();
        await adapter.setRepeatMode("track");
        await adapter.prepareNextTrack(track("b"));
        expect(lastPreparePayload()?.url).toBeFalsy();
        expect(lastPreparePayload()?.skipReason).toBe("repeat-track");
    });

    it("does not silently play item zero for an invalid start index", async () => {
        const adapter = await createAdapter();
        const errors: any[] = [];
        adapter.addEventListener("playbackError", event => errors.push(event));
        await adapter.loadQueue([track("a"), track("b")], 9);
        expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
        expect(errors.at(-1)?.code).toBe("mpv-invalid-start-index");
    });

    it("never commits an older native activation after a newer skip target", async () => {
        const adapter = await createAdapter();
        const changes: any[] = [];
        adapter.addEventListener("trackChanged", event => changes.push(event));

        await adapter.loadQueue([track("a"), track("b"), track("c")], 0);
        const staleLoad = lastLoadPayload();
        await adapter.skipToNext();
        const requestedNext = lastLoadPayload();
        expect(requestedNext.mediaId).toBe("b");

        mockListeners.active?.({
            mediaId: staleLoad.mediaId,
            loadGeneration: staleLoad.loadGeneration,
            prepareToken: 0,
            queueRevision: staleLoad.queueRevision,
            source: "loaded",
        });
        await flushAsyncEvents();

        expect(await adapter.getActiveTrack()).toBeNull();
        expect(changes).toHaveLength(0);
        expect(mockNativeMpvPlayer.stop).toHaveBeenCalled();
        const recoveredNext = lastLoadPayload();
        expect(recoveredNext.mediaId).toBe("b");
        expect(recoveredNext.loadGeneration).not.toBe(
            staleLoad.loadGeneration,
        );

        mockListeners.active?.({
            mediaId: recoveredNext.mediaId,
            loadGeneration: recoveredNext.loadGeneration,
            prepareToken: 0,
            queueRevision: recoveredNext.queueRevision,
            source: "loaded",
        });
        await flushAsyncEvents();

        expect((await adapter.getActiveTrack())?.id).toBe("b");
        expect(changes.map(item => item.track.id)).toEqual(["b"]);
    });

    it("restores the last confirmed item and resets next navigation after rollback", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b"), track("c")], 0);
        await confirmLastExplicitLoad();

        await adapter.skipToNext();
        expect(lastLoadPayload().mediaId).toBe("b");

        const restorePromise = adapter.restoreActiveTrack({
            autoPlay: false,
        });
        await flushAsyncEvents();
        const restored = lastLoadPayload();
        expect(restored.mediaId).toBe("a");
        expect(restored.autoPlay).toBe(false);
        mockListeners.active?.({
            mediaId: restored.mediaId,
            loadGeneration: restored.loadGeneration,
            prepareToken: 0,
            queueRevision: restored.queueRevision,
            source: "loaded",
        });
        await expect(restorePromise).resolves.toBe(true);
        expect((await adapter.getActiveTrack())?.id).toBe("a");

        await adapter.skipToNext();
        expect(lastLoadPayload().mediaId).toBe("b");
    });

    it("follows a recovery reload when a stale activation arrives during rollback", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();

        await adapter.skipToNext();
        const staleTarget = lastLoadPayload();
        const restorePromise = adapter.restoreActiveTrack({
            autoPlay: true,
        });
        await flushAsyncEvents();
        const firstRestore = lastLoadPayload();
        expect(firstRestore.mediaId).toBe("a");

        mockListeners.active?.({
            mediaId: staleTarget.mediaId,
            loadGeneration: staleTarget.loadGeneration,
            prepareToken: 0,
            queueRevision: staleTarget.queueRevision,
            source: "loaded",
        });
        await flushAsyncEvents();
        const recoveryRestore = lastLoadPayload();
        expect(recoveryRestore.mediaId).toBe("a");
        expect(recoveryRestore.loadGeneration).not.toBe(
            firstRestore.loadGeneration,
        );

        mockListeners.active?.({
            mediaId: recoveryRestore.mediaId,
            loadGeneration: recoveryRestore.loadGeneration,
            prepareToken: 0,
            queueRevision: recoveryRestore.queueRevision,
            source: "loaded",
        });

        await expect(restorePromise).resolves.toBe(true);
        expect((await adapter.getActiveTrack())?.id).toBe("a");
    });

    it("realigns from an unresolved URL target before the next intent", async () => {
        const adapter = await createAdapter();
        const unresolved = { ...track("b"), url: "" };
        const requestedUpdates: any[] = [];
        adapter.addEventListener("tracksNeedUpdate", event =>
            requestedUpdates.push(event),
        );
        await adapter.loadQueue([track("a"), unresolved, track("c")], 0);
        await confirmLastExplicitLoad();
        mockNativeMpvPlayer.loadAndPlay.mockClear();

        await adapter.skipToNext();
        expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
        expect(requestedUpdates.at(-1)?.tracks?.[0]?.id).toBe("b");

        const restorePromise = adapter.restoreActiveTrack({
            autoPlay: false,
        });
        await flushAsyncEvents();
        const restored = lastLoadPayload();
        expect(restored.mediaId).toBe("a");
        mockListeners.active?.({
            mediaId: restored.mediaId,
            loadGeneration: restored.loadGeneration,
            prepareToken: 0,
            queueRevision: restored.queueRevision,
            source: "loaded",
        });
        await expect(restorePromise).resolves.toBe(true);

        await adapter.updateTrack(track("b"), 1);
        await adapter.skipToNext();
        expect(lastLoadPayload().mediaId).toBe("b");
    });

    it("keeps the confirmed active item when the next load command fails", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();
        mockNativeMpvPlayer.loadAndPlay.mockRejectedValueOnce(
            new Error("load failed"),
        );

        await adapter.skipToNext();
        expect((await adapter.getActiveTrack())?.id).toBe("a");
        expect(await adapter.getActiveTrackIndex()).toBe(0);
    });

    it("keeps confirmed active identity when replacing the queue load fails", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();
        mockNativeMpvPlayer.loadAndPlay.mockRejectedValueOnce(
            new Error("replace failed"),
        );

        await adapter.loadQueue([track("a"), track("b")], 1);
        expect((await adapter.getActiveTrack())?.id).toBe("a");
        expect(await adapter.getActiveTrackIndex()).toBe(0);
    });

    it("relocates the active index by confirmed media id after reorder", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b"), track("c")], 1);
        await confirmLastExplicitLoad();

        await adapter.syncQueueOrder([track("c"), track("a"), track("b")]);
        expect((await adapter.getActiveTrack())?.id).toBe("b");
        expect(await adapter.getActiveTrackIndex()).toBe(2);
    });

    it("explicitly clears native notification artwork when current artwork is absent", async () => {
        const adapter = await createAdapter();
        const withArtwork = {
            ...track("a"),
            artwork: "file:///cache/old-cover.jpg",
        };
        await adapter.loadQueue([withArtwork], 0);
        await confirmLastExplicitLoad();

        await adapter.updateTrack({ ...withArtwork, artwork: null } as any, 0);
        expect(mockNativeMpvPlayer.updateMetadata).toHaveBeenLastCalledWith(
            expect.objectContaining({ artwork: null }),
        );
    });
});

describe("MpvPlayerAdapter batch runway (prepareNextTracks)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        for (const key of Object.keys(mockListeners)) {
            delete mockListeners[key];
        }
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValue(undefined);
        mockNativeMpvPlayer.prepareNext.mockResolvedValue(undefined);
        mockNativeMpvPlayer.prepareNextBatch.mockResolvedValue(undefined);
    });

    /**
     * 模拟原生「自动接续」为某一条 batch 里的曲目发出的事件顺序：先
     * active(prepared)，再 ended(autoAdvanced)。曲目本身由调用方从
     * lastBatchPayload() 里按顺序取出——原生自动接续时 JS 不会再收到新的
     * prepareNextBatch 调用，所以不能反复读 lastBatchPayload()[0]。
     */
    async function promoteEntry(promoted: any, endedMediaId: string) {
        mockListeners.active?.({
            mediaId: promoted.mediaId,
            loadGeneration: promoted.loadGeneration,
            prepareToken: promoted.prepareToken,
            queueRevision: promoted.queueRevision,
            source: "prepared",
        });
        await Promise.resolve();
        mockListeners.ended?.({
            reason: "end",
            autoAdvanced: true,
            endedMediaId,
            promotedMediaId: promoted.mediaId,
            loadGeneration: promoted.loadGeneration,
            prepareToken: promoted.prepareToken,
            queueRevision: promoted.queueRevision,
        });
        await Promise.resolve();
    }

    it("chains consecutive resolvable tracks into one prepareNextBatch call with linked sourceMediaId", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue(
            [track("a"), track("b"), track("c"), track("d")],
            0,
        );
        await confirmLastExplicitLoad();

        await adapter.prepareNextTracks([
            track("b"),
            track("c"),
            track("d"),
        ]);

        expect(mockNativeMpvPlayer.prepareNext).not.toHaveBeenCalled();
        const batch = lastBatchPayload();
        expect(batch).toHaveLength(3);
        expect(batch.map((p: any) => p.mediaId)).toEqual(["b", "c", "d"]);
        // token/generation 必须逐条递增且互不相同，否则原生身份匹配会串号。
        expect(new Set(batch.map((p: any) => p.prepareToken)).size).toBe(3);
        expect(new Set(batch.map((p: any) => p.loadGeneration)).size).toBe(3);
    });

    it("stops collecting at the first non-adjacent or unresolved track", async () => {
        const adapter = await createAdapter();
        // c 在队列和候选参数里都还没解析出播放地址（音源尚未 resolve）；
        // resolveNextCandidate 在队列没有可用 URL 时会退回候选参数本身，
        // 所以两处都要是未解析状态，测试才能真正命中「断档」分支。
        const unresolvedC = { ...track("c"), url: "" };
        await adapter.loadQueue(
            [track("a"), track("b"), unresolvedC, track("d")],
            0,
        );
        await confirmLastExplicitLoad();

        await adapter.prepareNextTracks([track("b"), unresolvedC, track("d")]);

        // c 断档：只有 b 可以链上，批量退化为单曲路径。
        expect(mockNativeMpvPlayer.prepareNextBatch).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.prepareNext).toHaveBeenCalledTimes(1);
        expect(lastPreparePayload().mediaId).toBe("b");
    });

    it("falls back to the single-track path when only one track is given", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b")], 0);
        await confirmLastExplicitLoad();

        await adapter.prepareNextTracks([track("b")]);

        expect(mockNativeMpvPlayer.prepareNextBatch).not.toHaveBeenCalled();
        expect(lastPreparePayload().mediaId).toBe("b");
    });

    it("delegates to the single-track path (with its diagnostics) when the first track cannot be prepared", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b"), track("c")], 0);
        await confirmLastExplicitLoad();

        // c is not adjacent to the active index (a=0), so batching is pointless.
        await adapter.prepareNextTracks([track("c"), track("b")]);

        expect(mockNativeMpvPlayer.prepareNextBatch).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.prepareNext).toHaveBeenCalledTimes(1);
        const skipped = lastPreparePayload();
        expect(skipped.skipReason).toBe("index-not-adjacent");
    });

    it("promotes every batched track in turn without triggering identity-mismatch recovery", async () => {
        const adapter = await createAdapter();
        const changes: any[] = [];
        adapter.addEventListener("trackChanged", event => changes.push(event));
        await adapter.loadQueue(
            [track("a"), track("b"), track("c"), track("d")],
            0,
        );
        await confirmLastExplicitLoad();
        mockNativeMpvPlayer.stop.mockClear();

        await adapter.prepareNextTracks([
            track("b"),
            track("c"),
            track("d"),
        ]);
        const [preparedB, preparedC, preparedD] = lastBatchPayload();

        await promoteEntry(preparedB, "a");
        expect((await adapter.getActiveTrack())?.id).toBe("b");

        await promoteEntry(preparedC, "b");
        expect((await adapter.getActiveTrack())?.id).toBe("c");

        await promoteEntry(preparedD, "c");
        expect((await adapter.getActiveTrack())?.id).toBe("d");

        // 三次自动接续全程不需要 JS 再调一次 prepareNext，也不应该触发任何
        // 因为身份对不上而 stop() 重载的恢复路径。
        expect(mockNativeMpvPlayer.stop).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.prepareNext).not.toHaveBeenCalled();
        expect(changes.map(item => item.track.id)).toEqual(["a", "b", "c", "d"]);
    });

    it("clears the whole runway when a reorder breaks the adjacency chain", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue(
            [track("a"), track("b"), track("c"), track("d")],
            0,
        );
        await confirmLastExplicitLoad();
        await adapter.prepareNextTracks([track("b"), track("c")]);
        expect(lastBatchPayload()).toHaveLength(2);
        mockNativeMpvPlayer.prepareNext.mockClear();

        // 把 c 挪到 b 前面：b 不再紧邻 active(a)，整条链失效。
        await adapter.syncQueueOrder(
            [track("a"), track("c"), track("b"), track("d")],
        );

        expect(mockNativeMpvPlayer.prepareNext).toHaveBeenCalledWith(null);
    });
});

// 外部播放／暂停统一交给 TrackPlayer：适配器只按来源把原生命令分好类往上送
describe("MpvPlayerAdapter external play and pause commands", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    async function listen(event: any) {
        const adapter = await createAdapter();
        const received: any[] = [];
        adapter.addEventListener(event, payload => received.push(payload));
        return { adapter, received };
    }

    it("hands a lock-screen pause to the upper layer instead of pausing itself", async () => {
        const { received } = await listen("remotePause");
        mockListeners.remote?.({ command: "pause", enqueuedAt: Date.now() });

        expect(received).toEqual([expect.objectContaining({ reason: "remote" })]);
        expect(mockNativeMpvPlayer.pause).not.toHaveBeenCalled();
    });

    it("tells unplugged headphones and a permanent focus loss apart from a user pause", async () => {
        const { received } = await listen("remotePause");
        mockListeners.remote?.({ command: "noisy", enqueuedAt: Date.now() });
        mockListeners.remote?.({ command: "focusLoss", enqueuedAt: Date.now() });

        expect(received.map(payload => payload.reason)).toEqual([
            "noisy",
            "focus-loss",
        ]);
    });

    it("reports when a temporary interruption begins and ends", async () => {
        const { received } = await listen("remoteInterruption");
        mockListeners.remote?.({
            command: "interruptionBegan",
            enqueuedAt: Date.now(),
        });
        mockListeners.remote?.({
            command: "interruptionEnded",
            enqueuedAt: Date.now(),
        });

        expect(received.map(payload => payload.phase)).toEqual([
            "began",
            "ended",
        ]);
        expect(mockNativeMpvPlayer.resume).not.toHaveBeenCalled();
    });

    it("keeps an interruption end that arrives late", async () => {
        // JS 被冻结后迟到的“打断结束”不能当过期命令丢掉，否则音乐再也不会接着放
        const { received } = await listen("remoteInterruption");
        mockListeners.remote?.({
            command: "interruptionEnded",
            enqueuedAt: Date.now() - 60_000,
        });

        expect(received).toHaveLength(1);
    });

    it("records a song picked in Android Auto as a request to play before loading it", async () => {
        const { adapter, received } = await listen("remotePlayFromId");
        await adapter.loadQueue([track("a"), track("b")], 0);
        const mediaId = lastLoadPayload()?.mediaId;
        expect(mediaId).toEqual(expect.any(String));

        mockListeners.remote?.({
            command: "playFromId",
            mediaId,
            enqueuedAt: Date.now(),
        });

        expect(received).toEqual([expect.objectContaining({ mediaId })]);
    });

    it("hands a song picked from an Android Auto library list to the layer above instead of the queue", async () => {
        const { adapter, received } = await listen("remotePlayFromLibrary");
        const queuePicks: any[] = [];
        adapter.addEventListener("remotePlayFromId", event => queuePicks.push(event));
        await adapter.loadQueue([track("a"), track("b")], 0);
        mockNativeMpvPlayer.loadAndPlay.mockClear();

        mockListeners.remote?.({
            command: "playFromId",
            mediaId: "library/favorite/%E6%B5%8B%40b",
            enqueuedAt: Date.now(),
        });

        expect(received).toEqual([
            expect.objectContaining({ mediaId: "library/favorite/%E6%B5%8B%40b" }),
        ]);
        expect(queuePicks).toEqual([]);
        expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
    });

    it("passes Android Auto list requests up and the answers back down", async () => {
        const { adapter, received } = await listen("libraryBrowseRequest");

        mockListeners.browse?.({ parentId: "library/recent", requestId: "request-7" });
        mockListeners.browse?.({ parentId: "" });
        mockListeners.browse?.({ parentId: "library/recent" });
        mockListeners.browse?.({ parentId: "library/recent", requestId: "" });
        await adapter.provideBrowseChildren("library/recent", "request-7", [
            { id: "library/recent/x", title: "X", artist: "A", album: "B" },
        ]);

        expect(received).toEqual([{ parentId: "library/recent", requestId: "request-7" }]);
        expect(mockNativeMpvPlayer.provideBrowseChildren).toHaveBeenCalledWith(
            "library/recent",
            "request-7",
            [{ id: "library/recent/x", title: "X", artist: "A", album: "B" }],
        );
    });

    it("lifts the native hold when the user asks to play", async () => {
        const adapter = await createAdapter();
        await adapter.claimPlayback();

        expect(mockNativeMpvPlayer.claimPlayback).toHaveBeenCalledTimes(1);
    });
});

// 复核 62c468b0（P2）：装载还没完成时，只有原生还在按自动播放缓冲，才能省掉恢复请求
describe("MpvPlayerAdapter play() while a load is still pending", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("leaves a load that is still buffering to start by itself", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")], 0);
        mockListeners.state?.({ state: "buffering" });

        await adapter.play();

        expect(mockNativeMpvPlayer.resume).not.toHaveBeenCalled();
    });

    it("asks the native player to resume once the pending load was paused", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")], 0);
        mockListeners.state?.({ state: "buffering" });
        // 装载途中被暂停或被系统打断：原生撤销了装好后的自动出声，报了 paused
        mockListeners.state?.({ state: "paused" });

        await adapter.play();

        expect(mockNativeMpvPlayer.resume).toHaveBeenCalledTimes(1);
    });

    it("resumes a load that was started paused", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")], 0, { autoPlay: false });
        mockListeners.state?.({ state: "paused" });

        await adapter.play();

        expect(mockNativeMpvPlayer.resume).toHaveBeenCalledTimes(1);
    });
});

it("applies sanitized session EQ separately from ReplayGain, volume and queue", async () => {
    jest.clearAllMocks();
    const adapter = new MpvPlayerAdapter();
    await adapter.setup({ replayGain: "album", equalizer: { enabled: true, gains: [99] } });
    expect(mockNativeMpvPlayer.initialize).toHaveBeenCalledWith(expect.objectContaining({
        replayGain: "album", equalizer: { enabled: false, gains: [0, 0, 0, 0, 0] },
    }));
    const eq = { enabled: true, gains: [5, 2, 0, -1, -3] };
    await adapter.setEqualizer(eq);
    expect(mockNativeMpvPlayer.setEqualizer).toHaveBeenCalledWith(eq);
    expect(mockNativeMpvPlayer.setReplayGain).not.toHaveBeenCalled();
    expect(mockNativeMpvPlayer.setVolume).not.toHaveBeenCalled();
    expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
});

describe("MpvPlayerAdapter volume levelling (ReplayGain)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("starts mpv with the saved mode and treats anything unknown as off", async () => {
        await new MpvPlayerAdapter().setup({ replayGain: "album" });
        expect(mockNativeMpvPlayer.initialize).toHaveBeenLastCalledWith(
            expect.objectContaining({ replayGain: "album" }),
        );

        await new MpvPlayerAdapter().setup();
        expect(mockNativeMpvPlayer.initialize).toHaveBeenLastCalledWith(
            expect.objectContaining({ replayGain: "off" }),
        );

        await new MpvPlayerAdapter().setup({ replayGain: "loud" as any });
        expect(mockNativeMpvPlayer.initialize).toHaveBeenLastCalledWith(
            expect.objectContaining({ replayGain: "off" }),
        );
    });

    it("changes the mode on the running engine without touching volume or the queue", async () => {
        const adapter = await createAdapter();

        await adapter.setReplayGain("track");
        await adapter.setReplayGain("bogus" as any);

        expect(mockNativeMpvPlayer.setReplayGain.mock.calls).toEqual([["track"], ["off"]]);
        expect(mockNativeMpvPlayer.setVolume).not.toHaveBeenCalled();
        expect(mockNativeMpvPlayer.loadAndPlay).not.toHaveBeenCalled();
    });
});

describe("read-only decoded audio snapshots", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        for (const key of Object.keys(mockListeners)) delete mockListeners[key];
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValue(undefined);
        mockNativeMpvPlayer.getAudioInfo.mockResolvedValue(null);
    });
    const decoded = (payload: any) => ({
        mediaId: payload.mediaId, loadGeneration: payload.loadGeneration,
        codec: "mp3", sampleRate: 16000, channelCount: 1, bitrate: 16000,
    });
    it("does not read an unloaded/pending file or change playback to obtain its information", async () => {
        const adapter = await createAdapter();
        expect(await adapter.getAudioInfo()).toBeNull();
        await adapter.loadQueue([track("a")], 0, { autoPlay: false });
        expect(await adapter.getAudioInfo()).toBeNull();
        expect(mockNativeMpvPlayer.getAudioInfo).not.toHaveBeenCalled();
        await confirmLastExplicitLoad();
        const payload = lastLoadPayload();
        mockNativeMpvPlayer.getAudioInfo.mockResolvedValue({ ...decoded(payload), url: "https://secret.test/?token=private" });
        const before = [mockNativeMpvPlayer.loadAndPlay.mock.calls.length, mockNativeMpvPlayer.pause.mock.calls.length,
            mockNativeMpvPlayer.resume.mock.calls.length, mockNativeMpvPlayer.claimPlayback.mock.calls.length, mockNativeMpvPlayer.seekTo.mock.calls.length];
        expect(await adapter.getAudioInfo()).toEqual(decoded(payload));
        expect([mockNativeMpvPlayer.loadAndPlay.mock.calls.length, mockNativeMpvPlayer.pause.mock.calls.length,
            mockNativeMpvPlayer.resume.mock.calls.length, mockNativeMpvPlayer.claimPlayback.mock.calls.length, mockNativeMpvPlayer.seekTo.mock.calls.length]).toEqual(before);
    });
    it.each(["media", "generation"])("rejects a native snapshot with mismatched %s identity", async field => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")]); await confirmLastExplicitLoad();
        const info = decoded(lastLoadPayload());
        if (field === "media") info.mediaId = "other";
        else info.loadGeneration--;
        mockNativeMpvPlayer.getAudioInfo.mockResolvedValue(info);
        expect(await adapter.getAudioInfo()).toBeNull();
    });
    it("rejects a late reply after the same song is reloaded at a different quality", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a")]); await confirmLastExplicitLoad();
        const old = decoded(lastLoadPayload());
        let done!: (info: any) => void;
        mockNativeMpvPlayer.getAudioInfo.mockReturnValueOnce(new Promise(resolve => {
            done = resolve;
        }));
        const result = adapter.getAudioInfo();
        await adapter.loadQueue([{ ...track("a"), url: "https://example.test/new-quality.mp3" }]);
        await confirmLastExplicitLoad();
        expect(lastLoadPayload().loadGeneration).not.toBe(old.loadGeneration);
        done(old);
        expect(await result).toBeNull();
    });
});

describe("MpvPlayerAdapter Phase 2 stop, reset, preservePosition and queue sync", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        for (const key of Object.keys(mockListeners)) delete mockListeners[key];
        mockNativeMpvPlayer.loadAndPlay.mockResolvedValue(undefined);
    });

    it("emits stopped/idle and renditionChanged(null) on stop and reset", async () => {
        const adapter = await createAdapter();
        const states: string[] = [];
        const renditions: any[] = [];
        adapter.addEventListener("playbackStateChanged", s => states.push(s));
        adapter.addEventListener("renditionChanged", r => renditions.push(r));

        await adapter.loadQueue([track("a")]);
        await confirmLastExplicitLoad();
        expect(adapter.getActiveRendition()).not.toBeNull();

        await adapter.stop();
        expect(states.at(-1)).toBe("stopped");
        expect(renditions.at(-1)).toBeNull();

        await adapter.loadQueue([track("b")]);
        await confirmLastExplicitLoad();
        await adapter.reset();
        expect(states.at(-1)).toBe("idle");
        expect(renditions.at(-1)).toBeNull();
    });

    it("preserves preservePositionFallback across tracksNeedUpdate URL hydration", async () => {
        const adapter = await createAdapter();
        const needUpdate = jest.fn();
        adapter.addEventListener("tracksNeedUpdate", needUpdate);

        await adapter.loadQueue([{ id: "a", title: "A", url: "" }], 0, {
            autoPlay: false,
            preservePositionFallback: 45,
        });
        expect(needUpdate).toHaveBeenCalledTimes(1);

        await adapter.updateTrack({
            id: "a",
            title: "A",
            url: "https://example.test/a.mp3",
        });
        expect(lastLoadPayload()).toMatchObject({
            autoPlay: false,
            preservePositionFallback: 45,
        });
    });

    it("aligns desiredIndex to activeKey in syncQueueOrder when old track was removed", async () => {
        const adapter = await createAdapter();
        await adapter.loadQueue([track("a"), track("b"), track("c")], 1);
        await confirmLastExplicitLoad();
        await adapter.stop();
        await adapter.syncQueueOrder([track("a"), track("c")], "c");

        await adapter.skipToNext();
        expect(lastLoadPayload().mediaId).toBe("a");
    });
});
