import { isSameMediaItem } from "./mediaIdentity";

export function findMediaItem<T extends ICommon.IMediaBase>(
    items: readonly T[],
    target: ICommon.IMediaBase | null | undefined,
) {
    if (!target) {
        return undefined;
    }
    for (const item of items) {
        if (isSameMediaItem(item, target)) {
            return item;
        }
    }
    return undefined;
}

// Old plugins may return the number 1, which matches both "1" and "01".
// These strings don't match each other. This key only narrows the search;
// always check isSameMediaItem before accepting a candidate.
function bucketKey(id: string | number) {
    const number = Number(id);
    return Number.isNaN(number) ? id : number;
}

/**
 * One snapshot or append-only batch. Only repeated queries need an index.
 * Keep platform separate because IDs and platform names may both contain @.
 */
export function createMediaCandidates<T extends ICommon.IMediaBase>(
    items: readonly T[],
    mode: "first" | "all" = "all",
) {
    // Usually a bucket contains just one song. Keep its position and only
    // allocate a list if multiple entries share the key.
    const platforms = new Map<string, Map<string | number, number | T[]>>();
    const empty: readonly T[] = [];
    function read(platform: string, key: string | number): readonly T[] {
        const group = platforms.get(platform)?.get(key);
        return typeof group === "number" ? [items[group]] : group ?? empty;
    }
    let indexed = 0;
    let queried = false;
    return (target: ICommon.IMediaBase): readonly T[] => {
        if (!queried || items.length < 16) {
            queried = true;
            return items;
        }
        if (typeof target.id !== "string" && typeof target.id !== "number") {
            return items;
        }
        const targetKey = bucketKey(target.id);
        // Rows often request the first few songs in order. Only walk as far
        // as the first real match. A batch of changes needs every match.
        if (mode === "first" && indexed < items.length) {
            const seen = read(target.platform, targetKey);
            if (seen.length && findMediaItem(seen, target)) {
                return seen;
            }
        }
        while (indexed < items.length) {
            const item = items[indexed];
            if (typeof item?.id !== "string" && typeof item?.id !== "number") {
                // Preserve the original comparisons for malformed legacy data.
                return items;
            }
            let groups = platforms.get(item.platform);
            if (!groups) {
                groups = new Map();
                platforms.set(item.platform, groups);
            }
            const key = bucketKey(item.id);
            const group = groups.get(key);
            if (group === undefined) {
                groups.set(key, indexed);
            } else if (typeof group === "number") {
                groups.set(key, [items[group], item]);
            } else {
                group.push(item);
            }
            indexed++;
            if (mode === "first" && isSameMediaItem(item, target)) {
                break;
            }
        }
        return read(target.platform, targetKey);
    };
}

export function createMediaLookup<T extends ICommon.IMediaBase>(
    items: readonly T[],
) {
    const candidates = createMediaCandidates(items, "first");
    return (target: ICommon.IMediaBase | null | undefined) =>
        target ? findMediaItem(candidates(target), target) : undefined;
}

export function appendDistinctMedia<T extends ICommon.IMediaBase>(
    current: readonly T[],
    incoming: readonly T[],
    accept?: (item: T) => boolean,
) {
    const next = current.slice();
    const find = createMediaLookup(next);
    for (const item of incoming) {
        if (!find(item) && (!accept || accept(item))) {
            next.push(item);
        }
    }
    return next;
}
