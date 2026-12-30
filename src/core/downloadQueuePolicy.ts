import { createMediaLookup, findMediaItem } from "@/utils/mediaLookup";

export interface DownloadQueuePolicyOptions {
    activeTaskKeys: Pick<ReadonlySet<string>, "has">;
    localMusicItems: readonly ICommon.IMediaBase[];
    getKey(musicItem: ICommon.IMediaBase): string;
}

function queueableKey(
    musicItem: ICommon.IMediaBase,
    options: DownloadQueuePolicyOptions,
    findLocal: (item: ICommon.IMediaBase) => ICommon.IMediaBase | undefined,
    acceptedKeys?: ReadonlySet<string>,
) {
    const key = options.getKey(musicItem);
    if (acceptedKeys?.has(key) || options.activeTaskKeys.has(key)) {
        return undefined;
    }
    return findLocal(musicItem) ? undefined : key;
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
    if (musicItems.length <= 1) {
        const item = musicItems[0];
        return shouldQueueDownloadTask(item, options) ? [item] : [];
    }
    const acceptedKeys = new Set<string>();
    const findLocal = createMediaLookup(options.localMusicItems);
    const acceptedItems: T[] = [];

    for (const musicItem of musicItems) {
        if (!musicItem) {
            continue;
        }
        const key = queueableKey(musicItem, options, findLocal, acceptedKeys);
        if (key !== undefined) {
            acceptedItems.push(musicItem);
            acceptedKeys.add(key);
        }
    }

    return acceptedItems;
}
