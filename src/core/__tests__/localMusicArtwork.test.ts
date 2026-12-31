import {
    createLocalMusicArtworkResolver,
    getDirectArtworkUri,
    mergeResolvedArtwork,
    stripEphemeralLocalArtwork,
} from "../localMusicArtwork";

async function flushPromises() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
}

describe("createLocalMusicArtworkResolver", () => {
    it("deduplicates in-flight requests and caches resolved artwork", async () => {
        let resolveLoader!: (value: string) => void;
        const loader = jest.fn(
            () =>
                new Promise<string>(resolve => {
                    resolveLoader = resolve;
                }),
        );
        const resolver = createLocalMusicArtworkResolver(loader, 2);

        const first = resolver.resolve("/music/song.flac");
        const second = resolver.resolve("/music/song.flac");
        await flushPromises();

        expect(loader).toHaveBeenCalledTimes(1);
        resolveLoader(" file:///cache/cover.jpg ");
        await expect(first).resolves.toBe("file:///cache/cover.jpg");
        await expect(second).resolves.toBe("file:///cache/cover.jpg");
        await expect(resolver.resolve("/music/song.flac")).resolves.toBe(
            "file:///cache/cover.jpg",
        );
        expect(loader).toHaveBeenCalledTimes(1);
    });

    it("peeking during render does not refresh TTL, start reads or evict another row", async () => {
        let now = 1;
        const loader = jest.fn(async (path: string) => "cover:" + path);
        const resolver = createLocalMusicArtworkResolver(loader, 3, {
            now: () => now, maxEntries: 2, successTtlMs: 10,
        });
        await resolver.resolve("a");
        await resolver.resolve("b");
        expect(resolver.peek("a")).toBe("cover:a");
        await resolver.resolve("c");
        expect(resolver.peek("a")).toBeUndefined();
        expect(resolver.peek("b")).toBe("cover:b");
        now += 10;
        expect(resolver.peek("c")).toBeUndefined();
        expect(loader).toHaveBeenCalledTimes(3);
    });

    it("limits concurrent native artwork extraction", async () => {
        let activeCount = 0;
        let maxActiveCount = 0;
        const loader = jest.fn(async (path: string) => {
            activeCount += 1;
            maxActiveCount = Math.max(maxActiveCount, activeCount);
            await new Promise(resolve => setTimeout(resolve, 5));
            activeCount -= 1;
            return `file:///cache/${path}.jpg`;
        });
        const resolver = createLocalMusicArtworkResolver(loader, 2);

        await expect(
            Promise.all([
                resolver.resolve("a"),
                resolver.resolve("b"),
                resolver.resolve("c"),
            ]),
        ).resolves.toHaveLength(3);
        expect(loader).toHaveBeenCalledTimes(3);
        expect(maxActiveCount).toBe(2);
    });

    it("uses and caches the empty fallback when extraction fails", async () => {
        let now = 100;
        const loader = jest.fn().mockRejectedValue(new Error("unsupported"));
        const resolver = createLocalMusicArtworkResolver(loader, 3, {
            failureTtlMs: 10,
            now: () => now,
        });

        await expect(resolver.resolve("/music/no-cover.dsf")).resolves.toBe("");
        await expect(resolver.resolve("/music/no-cover.dsf")).resolves.toBe("");
        expect(loader).toHaveBeenCalledTimes(1);

        now += 11;
        await expect(resolver.resolve("/music/no-cover.dsf")).resolves.toBe("");
        expect(loader).toHaveBeenCalledTimes(2);
    });

    it("evicts least recently used artwork and supports path invalidation", async () => {
        const loader = jest.fn(async path => `file:///cache/${path}.jpg`);
        const resolver = createLocalMusicArtworkResolver(loader, 2, {
            maxEntries: 2,
        });

        await resolver.resolve("a");
        await resolver.resolve("b");
        await resolver.resolve("a");
        await resolver.resolve("c");
        await resolver.resolve("b");
        expect(loader).toHaveBeenCalledTimes(4);

        resolver.invalidate("a");
        await resolver.resolve("a");
        expect(loader).toHaveBeenCalledTimes(5);
    });

    it("settles active and queued requests when the resolver is cleared", async () => {
        let resolveLoader!: (value: string) => void;
        const loader = jest.fn(
            () =>
                new Promise<string>(resolve => {
                    resolveLoader = resolve;
                }),
        );
        const resolver = createLocalMusicArtworkResolver(loader, 1);
        const active = resolver.resolve("active");
        const queued = resolver.resolve("queued");
        await flushPromises();
        expect(loader).toHaveBeenCalledTimes(1);

        resolver.clear();
        await expect(active).resolves.toBe("");
        await expect(queued).resolves.toBe("");
        expect(loader).toHaveBeenCalledTimes(1);

        resolveLoader("file:///stale.jpg");
        await flushPromises();
        const next = resolver.resolve("queued");
        await flushPromises();
        expect(loader).toHaveBeenCalledTimes(2);
        resolver.clear();
        await expect(next).resolves.toBe("");
    });

    it("does not let an invalidated active result populate the cache", async () => {
        const loaders: Array<(value: string) => void> = [];
        const loader = jest.fn(
            () =>
                new Promise<string>(resolve => {
                    loaders.push(resolve);
                }),
        );
        const resolver = createLocalMusicArtworkResolver(loader, 1);
        const staleRequest = resolver.resolve("song");
        await flushPromises();

        resolver.invalidate("song");
        await expect(staleRequest).resolves.toBe("");
        const freshRequest = resolver.resolve("song");
        loaders[0]("file:///stale.jpg");
        await flushPromises();
        await flushPromises();
        expect(loader).toHaveBeenCalledTimes(2);
        loaders[1]("file:///fresh.jpg");

        await expect(freshRequest).resolves.toBe("file:///fresh.jpg");
        await expect(resolver.resolve("song")).resolves.toBe(
            "file:///fresh.jpg",
        );
    });
});

describe("local artwork metadata helpers", () => {
    it("normalizes string and React Native uri artwork", () => {
        expect(getDirectArtworkUri(" file:///cover.jpg ")).toBe(
            "file:///cover.jpg",
        );
        expect(getDirectArtworkUri({ uri: " content://cover/1 " })).toBe(
            "content://cover/1",
        );
        expect(getDirectArtworkUri(undefined)).toBe("");
    });

    it("fills missing artwork without overwriting an existing cover", () => {
        const musicItem = { id: "1", artwork: "" };
        expect(
            mergeResolvedArtwork(musicItem, " file:///embedded.jpg "),
        ).toEqual({ id: "1", artwork: "file:///embedded.jpg" });

        const existing = { id: "2", artwork: "https://cover/existing.jpg" };
        expect(mergeResolvedArtwork(existing, "file:///embedded.jpg")).toBe(
            existing,
        );
    });

    it("removes cache-backed artwork before persistence", () => {
        expect(
            stripEphemeralLocalArtwork({
                id: "local",
                artwork:
                    "file:///data/user/0/app/cache/image_manager_disk_cache/a.jpg",
            }),
        ).toEqual({ id: "local", artwork: "" });
        const remote = { id: "remote", artwork: "https://cover/a.jpg" };
        expect(stripEphemeralLocalArtwork(remote)).toBe(remote);
    });
});

it("cancels only the queued artwork request and keeps replacement order", async () => {
    const calls: string[] = [];
    const resolver = createLocalMusicArtworkResolver(async path => {
        calls.push(path);
        return "cover:" + path;
    }, 1);
    const first = resolver.resolve("a");
    const obsolete = resolver.resolve(" b ");
    const next = resolver.resolve("c");
    resolver.invalidate("b");
    const retry = resolver.resolve("b");
    expect(resolver.resolve(" b ")).toBe(retry);
    await expect(Promise.all([first, obsolete, next, retry])).resolves.toEqual(
        ["cover:a", "", "cover:c", "cover:b"],
    );
    expect(calls).toEqual(["a", "c", "b"]);
});

it("does not start a native extraction invalidated before the worker runs", async () => {
    const loader = jest.fn(async () => "stale");
    const resolver = createLocalMusicArtworkResolver(loader);
    const old = resolver.resolve("song");
    resolver.invalidate("song");
    await expect(old).resolves.toBe("");
    expect(loader).not.toHaveBeenCalled();
});

it("keeps FIFO across removal, appends during a drain, and a fresh queue after clear", async () => {
    const calls: string[] = [];
    let late: Promise<string> | undefined;
    const resolver = createLocalMusicArtworkResolver(async path => {
        calls.push(path);
        if (path === "b") {
            resolver.invalidate("c");
            late = resolver.resolve("after");
        }
        return path;
    }, 1);
    const results = await Promise.all(["a", "b", "c", "d"].map(resolver.resolve));
    expect(results).toEqual(["a", "b", "", "d"]);
    await expect(late).resolves.toBe("after");
    resolver.clear();
    await expect(resolver.resolve("fresh")).resolves.toBe("fresh");
    expect(calls).toEqual(["a", "b", "d", "after", "fresh"]);
});

it("shares visible covers and makes each release idempotent", async () => {
    const calls: string[] = [];
    const resolver = createLocalMusicArtworkResolver(async path => {
        calls.push(path);
        return path;
    }, 1);
    const first = resolver.acquireForRow("a");
    const same = resolver.acquireForRow(" a ");
    const gone = resolver.acquireForRow("b");
    first.release();
    first.release();
    gone.release();
    await expect(Promise.all([first.promise, same.promise, gone.promise])).resolves.toEqual(["a", "a", ""]);
    expect(calls).toEqual(["a"]);
    same.release();
    await expect(resolver.resolve("a")).resolves.toBe("a");
    expect(calls).toEqual(["a"]);
});

it("promotes a queued player request once and keeps FIFO inside both groups", async () => {
    const calls: string[] = [];
    const resolver = createLocalMusicArtworkResolver(async path => {
        calls.push(path);
        return path;
    }, 1);
    const visible = ["busy", "a", "b", "c"].map(resolver.acquireForRow);
    const b = resolver.resolve("b");
    expect(resolver.resolve("busy")).toBe(visible[0].promise);
    expect(b).toBe(visible[2].promise);
    visible[2].release();
    await Promise.all([b, resolver.resolve("extra"), ...visible.map(item => item.promise)]);
    expect(calls).toEqual(["busy", "b", "extra", "a", "c"]);
});

it("cannot cancel a replacement from an old row or duplicate a running read", async () => {
    const loader = jest.fn(async (path: string) => path);
    const resolver = createLocalMusicArtworkResolver(loader);
    const old = resolver.acquireForRow("a");
    resolver.invalidate("a");
    const fresh = resolver.acquireForRow("a");
    old.release();
    await Promise.resolve();
    fresh.release();
    const shared = resolver.acquireForRow("a");
    expect(shared.promise).toBe(fresh.promise);
    await expect(Promise.all([old.promise, shared.promise])).resolves.toEqual(["", "a"]);
    expect(loader).toHaveBeenCalledTimes(1);
});
