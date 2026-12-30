type LocalMusicArtworkLoader = (
    localPath: string,
) => Promise<string | null | undefined>;

export interface ILocalMusicArtworkResolver {
    resolve(localPath: string): Promise<string>;
    clear(): void;
    invalidate(localPath: string): void;
}

interface ILocalMusicArtworkResolverOptions {
    failureTtlMs?: number;
    maxEntries?: number;
    now?: () => number;
    successTtlMs?: number;
}

export function createLocalMusicArtworkResolver(
    loader: LocalMusicArtworkLoader,
    maxConcurrent = 3,
    options: ILocalMusicArtworkResolverOptions = {},
): ILocalMusicArtworkResolver {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
        throw new Error("maxConcurrent must be a positive integer");
    }

    const maxEntries = options.maxEntries ?? 300;
    const failureTtlMs = options.failureTtlMs ?? 30_000;
    const successTtlMs = options.successTtlMs ?? Number.POSITIVE_INFINITY;
    const now = options.now ?? Date.now;
    const cache = new Map<string, { artwork: string; expiresAt: number }>();
    interface IArtworkTask {
        localPath: string;
        promise: Promise<string>;
        settle(value: string): void;
    }
    // Only the live task owns its key. Invalidating an unseen path retains nothing.
    const inFlight = new Map<string, IArtworkTask>();
    const pending = new Set<IArtworkTask>();
    let activeCount = 0;
    // A live iterator skips cancellations and sees new arrivals in FIFO order.
    // Restarting at the beginning on every completion rescans deleted slots.
    let cursor: ReturnType<typeof pending.values> | undefined;

    function removePending(task: IArtworkTask) {
        pending.delete(task);
        if (!pending.size) cursor = undefined;
    }

    function trimCache() {
        while (cache.size > maxEntries) {
            const oldestKey = cache.keys().next().value;
            if (typeof oldestKey !== "string") {
                break;
            }
            cache.delete(oldestKey);
        }
    }

    function drain() {
        while (activeCount < maxConcurrent && pending.size) {
            cursor ??= pending.values();
            const task = cursor.next().value!;
            removePending(task);
            const { localPath } = task;
            activeCount += 1;
            Promise.resolve()
                .then(() => inFlight.get(localPath) === task ? loader(localPath) : "")
                .then(
                    artwork =>
                        typeof artwork === "string" ? artwork.trim() : "",
                    () => "",
                )
                .then(artwork => {
                    if (inFlight.get(localPath) !== task) return;
                    cache.delete(localPath);
                    cache.set(localPath, {
                        artwork,
                        expiresAt: now() + (artwork ? successTtlMs : failureTtlMs),
                    });
                    trimCache();
                    task.settle(artwork);
                })
                .finally(() => {
                    activeCount -= 1;
                    if (inFlight.get(localPath) === task) {
                        inFlight.delete(localPath);
                    }
                    drain();
                });
        }
    }

    return {
        resolve(localPath) {
            const normalizedPath = localPath.trim();
            if (!normalizedPath) {
                return Promise.resolve("");
            }
            const cached = cache.get(normalizedPath);
            if (cached) {
                if (cached.expiresAt > now()) {
                    cache.delete(normalizedPath);
                    cache.set(normalizedPath, cached);
                    return Promise.resolve(cached.artwork);
                }
                cache.delete(normalizedPath);
            }
            const existingRequest = inFlight.get(normalizedPath);
            if (existingRequest) {
                return existingRequest.promise;
            }

            let settle!: (value: string) => void;
            const promise = new Promise<string>(resolve => {
                settle = resolve;
            });
            const task = { localPath: normalizedPath, promise, settle };
            inFlight.set(normalizedPath, task);
            pending.add(task);
            drain();
            return promise;
        },
        clear() {
            cache.clear();
            for (const task of inFlight.values()) task.settle("");
            inFlight.clear();
            pending.clear();
            cursor = undefined;
        },
        invalidate(localPath) {
            const key = localPath.trim();
            cache.delete(key);
            const task = inFlight.get(key);
            if (task) {
                inFlight.delete(key);
                removePending(task);
                task.settle("");
            }
        },
    };
}
export function getDirectArtworkUri(artwork: unknown) {
    if (typeof artwork === "string") {
        return artwork.trim();
    }
    if (
        artwork &&
        typeof artwork === "object" &&
        "uri" in artwork &&
        typeof artwork.uri === "string"
    ) {
        return artwork.uri.trim();
    }
    return "";
}

export function mergeResolvedArtwork<T extends {artwork?: unknown}>(
    musicItem: T,
    artwork: unknown,
): T {
    const resolvedArtwork = getDirectArtworkUri(artwork);
    if (!resolvedArtwork || getDirectArtworkUri(musicItem.artwork)) {
        return musicItem;
    }
    return {
        ...musicItem,
        artwork: resolvedArtwork,
    };
}

export function stripEphemeralLocalArtwork<T extends {artwork?: unknown}>(
    musicItem: T,
): T {
    const artwork = getDirectArtworkUri(musicItem.artwork);
    if (
        !/^file:/i.test(artwork) &&
        !/[/\\]cache[/\\]image_manager_disk_cache[/\\]/i.test(artwork)
    ) {
        return musicItem;
    }
    return {
        ...musicItem,
        artwork: "",
    };
}
