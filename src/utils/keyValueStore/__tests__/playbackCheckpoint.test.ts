import KeyValueStore from "../store";
import { migratePlaybackCheckpoint } from "../playbackCheckpoint";

test("migration preserves the legacy queue, moves an atomic checkpoint, and never resurrects a cleared song", async () => {
    const files = new Map<string, string>();
    const persistence = {
        read: async (id: string) => files.get(id) ?? null,
        write: async (id: string, value: string) => {
            files.set(id, value);
        },
        remove: async (id: string) => {
            files.delete(id);
        },
    };
    const old = new KeyValueStore("App.PersistStatus", persistence);
    const next = new KeyValueStore("App.PlaybackCheckpoint", persistence);
    await Promise.all([old.hydrate(), next.hydrate()]);
    old.set("music.playList", "[]");
    old.set("music.musicItem", "{\"id\":\"a\"}");
    old.set("music.progress", "12");
    old.set("music.progressSavedAt", "1234");
    await old.flush();
    await migratePlaybackCheckpoint(old, next);
    expect(next.getString("music.progress")).toBe("12");
    expect(next.getString("music.musicItem")).toBe("{\"id\":\"a\"}");
    expect(next.getString("music.progressSavedAt")).toBe("1234");
    expect(old.getString("music.playList")).toBe("[]");
    expect(old.contains("music.progress")).toBe(false);
    next.delete("music.musicItem");
    old.set("music.musicItem", "{\"id\":\"stale\"}");
    await migratePlaybackCheckpoint(old, next);
    expect(next.contains("music.musicItem")).toBe(false);
    await old.flush();
});
