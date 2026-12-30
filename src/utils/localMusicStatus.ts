import { createMediaLookup } from "./mediaLookup";

export { findMediaItem as findLocalMusicItem } from "./mediaLookup";

// The repository publishes a new array only after persistence succeeds.
// React may still be rendering a previous snapshot. Let it expire with its index.
const snapshots = new WeakMap<
    readonly ICommon.IMediaBase[],
    ReturnType<typeof createMediaLookup>
>();

export function findInLocalSnapshot<T extends ICommon.IMediaBase>(
    snapshot: readonly T[],
    musicItem: ICommon.IMediaBase | null | undefined,
) {
    let find = snapshots.get(snapshot);
    if (!find) {
        find = createMediaLookup(snapshot);
        snapshots.set(snapshot, find);
    }
    // The lookup only returns elements of its own key array.
    return find(musicItem) as T | undefined;
}

export function resolveLocalFileCheckItem<T extends ICommon.IMediaBase>(
    localMusicList: readonly T[],
    musicItem: T | null | undefined,
) {
    if (!musicItem) {
        return null;
    }
    return findInLocalSnapshot(localMusicList, musicItem) ?? musicItem;
}
