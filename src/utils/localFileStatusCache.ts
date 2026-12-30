import { exists } from "react-native-fs";

interface IPathValueCacheOptions<T> {
    maxConcurrent?: number;
    maxEntries?: number;
    getTtlMs?: (value: T) => number;
    now?: () => number;
}

interface ICachedValue<T> {
    expiresAt: number;
    value: T;
}

export interface IPathValueResolver<T> {
    clear(): void;
    invalidate(path: string): void;
    peek(path: string): T | undefined;
    resolve(path: string): Promise<T>;
}

const defaultMaxConcurrent = 6;
const defaultMaxEntries = 2500;

export function createPathValueResolver<T>(
    loader: (path: string) => Promise<T>,
    options: IPathValueCacheOptions<T> = {},
): IPathValueResolver<T> {
    const maxConcurrent = options.maxConcurrent ?? defaultMaxConcurrent;
    const maxEntries = options.maxEntries ?? defaultMaxEntries;
    const getTtlMs = options.getTtlMs ?? (() => 30_000);
    const now = options.now ?? Date.now;

    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
        throw new Error("maxConcurrent must be a positive integer");
    }
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
        throw new Error("maxEntries must be a positive integer");
    }

    const cache = new Map<string, ICachedValue<T>>();
    // Keep delivering to old callers, but only the current task can update the cache.
    interface IPathTask {
        path: string;
        promise: Promise<T>;
        resolve(value: T): void;
        reject(reason?: unknown): void;
    }
    const inFlight = new Map<string, IPathTask>();
    const pending: IPathTask[] = [];
    let activeCount = 0;

    function normalizePath(path: string) {
        return path.trim();
    }

    function touch(path: string, entry: ICachedValue<T>) {
        cache.delete(path);
        cache.set(path, entry);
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
        while (activeCount < maxConcurrent && pending.length) {
            const task = pending.shift()!;
            activeCount += 1;
            Promise.resolve()
                .then(() => loader(task.path))
                .then(value => {
                    if (inFlight.get(task.path) === task) {
                        const ttlMs = Math.max(0, getTtlMs(value));
                        touch(task.path, {
                            value,
                            expiresAt: now() + ttlMs,
                        });
                        trimCache();
                    }
                    task.resolve(value);
                }, task.reject)
                .finally(() => {
                    activeCount -= 1;
                    if (inFlight.get(task.path) === task) {
                        inFlight.delete(task.path);
                    }
                    drain();
                });
        }
    }

    return {
        resolve(path) {
            const normalizedPath = normalizePath(path);
            if (!normalizedPath) {
                return Promise.reject(new Error("path must not be empty"));
            }

            const cached = cache.get(normalizedPath);
            if (cached) {
                if (cached.expiresAt > now()) {
                    touch(normalizedPath, cached);
                    return Promise.resolve(cached.value);
                }
                cache.delete(normalizedPath);
            }

            const existingRequest = inFlight.get(normalizedPath);
            if (existingRequest) {
                return existingRequest.promise;
            }

            let resolve!: (value: T) => void;
            let reject!: (reason?: unknown) => void;
            const promise = new Promise<T>((accept, fail) => {
                resolve = accept;
                reject = fail;
            });
            const task = { path: normalizedPath, promise, resolve, reject };
            inFlight.set(normalizedPath, task);
            pending.push(task);
            drain();
            return promise;
        },
        peek(path) {
            const normalizedPath = normalizePath(path);
            const cached = cache.get(normalizedPath);
            if (!cached) {
                return undefined;
            }
            if (cached.expiresAt <= now()) {
                cache.delete(normalizedPath);
                return undefined;
            }
            touch(normalizedPath, cached);
            return cached.value;
        },
        invalidate(path) {
            const normalizedPath = normalizePath(path);
            if (!normalizedPath) {
                return;
            }
            cache.delete(normalizedPath);
            inFlight.delete(normalizedPath);
        },
        clear() {
            cache.clear();
            inFlight.clear();
        },
    };
}

export const localFileExistsResolver = createPathValueResolver(
    async path => exists(path).catch(() => false),
    {
        maxConcurrent: 6,
        maxEntries: 4000,
        getTtlMs: fileExists => fileExists ? 60_000 : 10_000,
    },
);
