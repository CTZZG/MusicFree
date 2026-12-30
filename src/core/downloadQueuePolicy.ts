import { createMediaLookup, findMediaItem } from "@/utils/mediaLookup";

export interface DownloadQueuePolicyOptions {
    activeTaskKeys: ReadonlySet<string>;
    localMusicItems: readonly ICommon.IMediaBase[];
    getKey(musicItem: ICommon.IMediaBase): string;
}

function queueableKey(
    musicItem: ICommon.IMediaBase,
    options: DownloadQueuePolicyOptions,
    findLocal: (item: ICommon.IMediaBase) => ICommon.IMediaBase | undefined,
) {
    const key = options.getKey(musicItem);
    return options.activeTaskKeys.has(key) || findLocal(musicItem)
        ? undefined
        : key;
}

export function shouldQueueDownloadTask<T extends ICommon.IMediaBase>(
    musicItem: T | null | undefined,
    options: DownloadQueuePolicyOptions,
) {
    if (!musicItem) {
        return false;
    }
    return queueableKey(musicItem, options, item =>
        findMediaItem(options.localMusicItems, item),
    ) !== undefined;
}

export function filterQueueableDownloadItems<T extends ICommon.IMediaBase>(
    musicItems: readonly T[],
    options: DownloadQueuePolicyOptions,
) {
    const activeTaskKeys = new Set(options.activeTaskKeys);
    const batch = { ...options, activeTaskKeys };
    const findLocal = createMediaLookup(options.localMusicItems);
    const acceptedItems: T[] = [];

    for (const musicItem of musicItems) {
        if (!musicItem) {
            continue;
        }
        const key = queueableKey(musicItem, batch, findLocal);
        if (key !== undefined) {
            acceptedItems.push(musicItem);
            activeTaskKeys.add(key);
        }
    }

    return acceptedItems;
}
