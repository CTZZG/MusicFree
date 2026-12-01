import type { IKeyValueStore } from "./types";

export const checkpointStoreId = "App.PlaybackCheckpoint";
const checkpointKeys = ["music.musicItem", "music.progress", "music.progressSavedAt"] as const;

export function isCheckpointKey(key: string) {
    return checkpointKeys.some(candidate => candidate === key);
}

/** Keep the three resume fields together and preserve the old copy until commit. */
export async function migratePlaybackCheckpoint(previous: IKeyValueStore, checkpoint: IKeyValueStore) {
    if (!checkpoint.contains("migrated")) {
        for (const key of checkpointKeys) {
            const raw = previous.getString(key);
            if (raw !== undefined && !checkpoint.contains(key)) checkpoint.set(key, raw);
        }
        checkpoint.set("migrated", true);
    }
    if (checkpointKeys.some(key => previous.contains(key))) {
        if (!await checkpoint.flush()) throw new Error("Could not save playback checkpoint");
        for (const key of checkpointKeys) previous.delete(key);
    }
}
