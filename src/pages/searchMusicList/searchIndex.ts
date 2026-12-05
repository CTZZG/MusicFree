type Song = IMusic.IMusicItem;
export type SearchIndex = Map<Song, string>;
type Schedule = (work: () => void) => () => void;

function fields(song: Song) {
    return [song.title, song.artist, song.album, song.platform]
        .map(value => typeof value === "string" ? value.toLowerCase() : "");
}

function phoneticField(value: string) {
    if (!/\p{Script=Han}/u.test(value)) return "";
    // Metro loads the pronunciation dictionary only on the first Chinese search.
    const { pinyin } = require("pinyin-pro") as typeof import("pinyin-pro");
    const syllables = pinyin(value, { type: "all", toneType: "none", v: true, nonZh: "consecutive" });
    return syllables.map(s => s.isZh ? s.pinyin : s.origin).join("") + "\n" +
        syllables.map(s => s.first).join("");
}

function onIdle(work: () => void) {
    const host = globalThis as typeof globalThis & {
        requestIdleCallback?: (callback: () => void, options: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
    };
    if (host.requestIdleCallback && host.cancelIdleCallback) {
        const id = host.requestIdleCallback(work, { timeout: 100 });
        return () => host.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(work, 16);
    return () => clearTimeout(timer);
}

export function indexPlaylist(list: readonly Song[], publish: (index: SearchIndex) => void, schedule: Schedule = onIdle) {
    const index: SearchIndex = new Map();
    const pronunciations = new Map<string, string>();
    let offset = 0;
    let cancelled = false;
    let cancel = schedule(build);
    function build() {
        if (cancelled) return;
        const start = Date.now();
        do {
            if (offset >= list.length) break;
            const song = list[offset++];
            const original = fields(song);
            const phonetic = original.map(field => {
                const key = field.slice(0, 256);
                if (!pronunciations.has(key)) pronunciations.set(key, phoneticField(key));
                return pronunciations.get(key);
            });
            index.set(song, [...original, ...phonetic].join("\n"));
        } while (Date.now() - start < 5);
        if (offset < list.length) cancel = schedule(build);
        else publish(index);
    }
    return () => {
        cancelled = true;
        cancel();
    };
}

export function filterPlaylist(list: Song[], query: string, index?: SearchIndex) {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return list;
    const tokens = normalized.split(/\s+/);
    return list.filter(song => {
        const searchable = index?.get(song) ?? fields(song).join("\n");
        return tokens.every(token => searchable.includes(token));
    });
}
