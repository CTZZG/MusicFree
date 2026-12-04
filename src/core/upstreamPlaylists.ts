import { localPluginPlatform, SortType } from "@/constants/commonConst";

export interface UpstreamImportSummary {
    duplicates: number;
    invalid: number;
    localOnly: number;
    missingPlatforms: string[];
    missingSourceSongs: number;
    otherSections: number;
}

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown) {
    return typeof value === "string" ? value : "";
}

/** Original Android 1.0 backup v2. Only import collection identity and portable metadata. */
export function readUpstreamPlaylists(
    envelope: Record<string, unknown>,
    hasPlugin: (platform: string) => boolean,
    alreadyImported: (sheetId: string, song: IMusic.IMusicItem) => boolean,
) {
    if (envelope.version !== 2) throw new Error("Unsupported backup version");
    const sections = envelope.sections;
    if (!record(sections) || !Array.isArray(sections.musicSheets)) {
        throw new Error("Missing musicSheets in MusicFree backup");
    }
    const input: unknown[] = sections.musicSheets;
    const favorites = input.filter(s => record(s) && s.id === "favorite");
    if (favorites.length !== 1 || !record(favorites[0]) || !Array.isArray(favorites[0].musicList)) {
        throw new Error("Invalid favorite playlist in MusicFree backup");
    }
    const summary: UpstreamImportSummary = {
        duplicates: 0, invalid: 0, localOnly: 0, missingPlatforms: [], missingSourceSongs: 0,
        otherSections: Object.keys(sections).filter(key => key !== "musicSheets").length,
    };
    const sheets: IMusic.IMusicSheetItem[] = [];
    const sheetIds = new Set<string>();
    const available = new Map<string, boolean>();
    const missingSongs = new Set<string>();
    for (const raw of input) {
        if (!record(raw) || typeof raw.id !== "string" || !raw.id.trim() ||
            !Array.isArray(raw.musicList) || sheetIds.has(raw.id)) {
            summary.invalid++;
            continue;
        }
        sheetIds.add(raw.id);
        const musicList: IMusic.IMusicItem[] = [];
        const keys = new Set<string>();
        for (const entry of raw.musicList) {
            if (!record(entry) || !text(entry.platform).trim() ||
                !(text(entry.id).trim() || Number.isFinite(entry.id))) {
                summary.invalid++;
                continue;
            }
            const platform = text(entry.platform);
            if (platform === localPluginPlatform) {
                summary.localOnly++;
                continue;
            }
            const song: IMusic.IMusicItem = {
                platform, id: String(entry.id), title: text(entry.title), artist: text(entry.artist),
                album: text(entry.album), artwork: /^https?:\/\//i.test(text(entry.artwork)) ? text(entry.artwork) : "",
                duration: typeof entry.duration === "number" && Number.isFinite(entry.duration) && entry.duration >= 0
                    ? entry.duration : 0,
            };
            const key = JSON.stringify([platform, song.id]);
            if (keys.has(key) || alreadyImported(raw.id, song)) {
                summary.duplicates++;
                continue;
            }
            keys.add(key);
            if (!available.has(platform)) available.set(platform, hasPlugin(platform));
            if (!available.get(platform)) missingSongs.add(key);
            musicList.push(song);
        }
        const sort = raw.sortMode;
        sheets.push({
            id: raw.id, platform: localPluginPlatform, title: text(raw.title) || raw.id,
            description: text(raw.description), musicList,
            createAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : undefined,
            // The upstream wire format stores manual list order, not per-song addedAt.
            $backupSortType: sort === "title" || sort === "artist" || sort === "album" ? sort : SortType.None,
        });
    }
    summary.missingPlatforms = [...available.keys()].filter(platform => !available.get(platform));
    summary.missingSourceSongs = missingSongs.size;
    return { sheets, summary };
}
