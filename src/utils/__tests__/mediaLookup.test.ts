import { appendDistinctMedia, createMediaLookup } from "../mediaLookup";
import { isSameMediaItem } from "../mediaIdentity";

const song = (id: unknown, platform = "p") => ({
    id: id as string, // Legacy plugins also return numbers.
    platform,
});

it("matches the first original object, including mixed numeric IDs and separators", () => {
    const ids = ["01", "1", 1, "", 0, "0", " ", "1e2", "100", 100, "NaN", NaN, "__proto__", "b@c"];
    const requests = ["p", "p@b", "__proto__", "constructor"].flatMap(platform =>
        ids.map(id => song(id, platform)),
    );
    requests.push(song("c", "p@b"));
    for (const items of [requests, requests.slice().reverse(), requests.slice(0, 40)]) {
        const find = createMediaLookup(items);
        expect(find(null)).toBeUndefined();
        for (const query of [...requests, song("missing"), song("c", "p@b")]) {
            expect(find(query)).toBe(items.find(it => isSameMediaItem(it, query)));
        }
    }
});

it("includes only accepted additions in subsequent matching, even across ID types", () => {
    const original = Object.freeze(Array.from({ length: 30 }, (_, i) => song("local" + i)));
    const incoming = Object.freeze([
        song(90), song("090"), song("001"), song("1"), song(1), song(2), song("02"),
        song("3"), song(3), song("3", "other"), song("4"), song("4"),
    ]);
    const accept = (item: ICommon.IMediaBase) => item !== incoming[0];
    const expected = original.slice();
    for (const item of incoming) {
        if (!expected.some(it => isSameMediaItem(it, item)) && accept(item)) {
            expected.push(item);
        }
    }
    const actual = appendDistinctMedia(original, incoming, accept);
    expect(actual).toHaveLength(expected.length);
    expected.forEach((item, i) => expect(actual[i]).toBe(item));
});

it("falls back to original identity comparisons for malformed plugin IDs", () => {
    const items = [...Array.from({ length: 30 }, (_, i) => song("local" + i)), song(false), song(null)];
    const find = createMediaLookup(items);
    for (const request of [1, "0", false, undefined, null, "x"]) {
        const query = song(request);
        expect(find(query)).toBe(items.find(it => isSameMediaItem(it, query)));
    }
});

it("keeps identity reads linear while adding an entire playlist", () => {
    const count = 2000;
    let reads = 0;
    const list = Array.from({ length: count }, (_, i) => ({
        get id() {
            reads++;
            return String(i);
        },
        platform: "local",
    }));
    const result = appendDistinctMedia(list.slice(0, count / 2), list);
    expect(result).toHaveLength(count);
    expect(reads).toBeLessThan(count * 8);
});
