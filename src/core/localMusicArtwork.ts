type LocalMusicArtworkLoader = (
    localPath: string,
) => Promise<string | null | undefined>;

export interface ILocalMusicArtworkResolver {
    peek(localPath: string): string | undefined;
    resolve(localPath: string): Promise<string>;
    acquireForRow(localPath: string): { promise: Promise<string>; release(): void };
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
        rows: number;
        pinned: boolean;
        started: boolean;
        promise: Promise<string>;
        settle(value: string): void;
    }
    // Only the live task owns its key. Invalidating an unseen path retains nothing.
    const inFlight = new Map<string, IArtworkTask>();
    // Visible rows are speculative. Playback and explicit consumers must
    // not wait for an entire screen of thumbnails after a fast scroll.
    function createQueue() {
        const tasks = new Set<IArtworkTask>();
        let cursor: ReturnType<typeof tasks.values> | undefined;
        function remove(task: IArtworkTask) {
            const removed = tasks.delete(task);
            if (!tasks.size) cursor = undefined;
            return removed;
        }
        return {
            add(task: IArtworkTask) {
                tasks.add(task);
            },
            remove,
            take() {
                if (!tasks.size) return;
                cursor ??= tasks.values();
                const task = cursor.next().value!;
                remove(task);
                return task;
            },
            clear() {
                tasks.clear();
                cursor = undefined;
            },
        };
    }
    let activeCount = 0;
    const primary = createQueue();
    const rows = createQueue();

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
        while (activeCount < maxConcurrent) {
            const task = primary.take() ?? rows.take();
            if (!task) return;
            const { localPath } = task;
            activeCount += 1;
            Promise.resolve()
                .then(() => {
                    if (inFlight.get(localPath) !== task) return "";
                    task.started = true;
                    return loader(localPath);
                })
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

    function request(localPath: string, pinned: boolean) {
        const cached = cache.get(localPath);
        if (cached) {
            cache.delete(localPath);
            if (cached.expiresAt > now()) {
                cache.set(localPath, cached);
                return Promise.resolve(cached.artwork);
            }
        }
        const existing = inFlight.get(localPath);
        if (existing) {
            if (pinned && !existing.pinned) {
                existing.pinned = true;
                // A task already assigned to a worker must not be queued again.
                if (rows.remove(existing)) {
                    primary.add(existing);
                }
            }
            return existing.promise;
        }
        let settle!: (value: string) => void;
        const promise = new Promise<string>(resolve => {
            settle = resolve;
        });
        const task = { localPath, promise, settle, pinned, rows: 0, started: false };
        inFlight.set(localPath, task);
        (pinned ? primary : rows).add(task);
        drain();
        return promise;
    }

    function cancel(task: IArtworkTask) {
        inFlight.delete(task.localPath);
        (task.pinned ? primary : rows).remove(task);
        task.settle("");
    }

    return {
        // Rendering a recycled row must not enqueue IO or reorder the LRU.
        peek(localPath) {
            const hit = cache.get(localPath.trim());
            return hit && hit.expiresAt > now() ? hit.artwork : undefined;
        },
        resolve(localPath) {
            const path = localPath.trim();
            return path ? request(path, true) : Promise.resolve("");
        },
        acquireForRow(localPath) {
            const path = localPath.trim();
            const promise = path ? request(path, false) : Promise.resolve("");
            const task = inFlight.get(path);
            if (!task) return { promise, release: () => {} };
            task.rows++;
            let released = false;
            return {
                promise,
                release() {
                    if (released) return;
                    released = true;
                    task.rows--;
                    // Native reads already started are shared until completion.
                    if (!task.rows && !task.pinned && !task.started && inFlight.get(path) === task) {
                        cancel(task);
                    }
                },
            };
        },
        clear() {
            cache.clear();
            for (const task of inFlight.values()) task.settle("");
            inFlight.clear();
            primary.clear();
            rows.clear();
        },
        invalidate(localPath) {
            const key = localPath.trim();
            cache.delete(key);
            const task = inFlight.get(key);
            if (task) cancel(task);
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
