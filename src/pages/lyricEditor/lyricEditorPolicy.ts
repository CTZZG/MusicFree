export interface IEditableLyricLine {
    id: string;
    timeMs: number | null;
    text: string;
}

export interface IParsedLyricForEditing {
    meta: Record<string, string>;
    lines: IEditableLyricLine[];
    source?: {
        rows: { raw: string; ending: string; entries: IEditableLyricLine[] }[];
        displayedIds: string[];
    };
}

const META_LINE_PATTERN = /^\[([a-zA-Z]+):(.*)\]$/;
// 一行开头可能带多个时间戳，如 [00:01.00][00:05.00]同一句歌词
const LEADING_TIMESTAMPS_PATTERN = /^(\[\d{1,3}:\d{1,2}(?:\.\d{1,3})?\])+/;
const SINGLE_TIMESTAMP_PATTERN = /\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;

function timeToMs(minutes: string, seconds: string, fraction?: string) {
    const fractionMs = fraction
        ? Math.round(Number(`0.${fraction}`) * 1000)
        : 0;
    return (Number(minutes) * 60 + Number(seconds)) * 1000 + fractionMs;
}

/**
 * 把已有 LRC 文本解析成可编辑的行数组，供逐行打轴编辑器使用。
 * 只处理原文时间戳，不解析逐字/翻译/罗马音——那些由既有面板单独管理。
 */
export function parseLyricForEditing(
    rawLrc: string,
    makeId: () => string,
): IParsedLyricForEditing {
    const meta: Record<string, string> = Object.create(null);
    const lines: IEditableLyricLine[] = [];

    // Keep the unedited physical lines, including repeated tags, blank verses and CRLF.
    const parts = (rawLrc ?? "").split(/(\r\n|\r|\n)/);
    const rows: NonNullable<IParsedLyricForEditing["source"]>["rows"] = [];
    for (let index = 0; index < parts.length; index += 2) {
        const rawLine = parts[index];
        const entries: IEditableLyricLine[] = [];
        rows.push({ raw: rawLine, ending: parts[index + 1] ?? "", entries });
        const line = rawLine.trim();
        if (!line) {
            continue;
        }

        const metaMatch = line.match(META_LINE_PATTERN);
        if (metaMatch && !LEADING_TIMESTAMPS_PATTERN.test(line)) {
            meta[metaMatch[1]] = metaMatch[2];
            continue;
        }

        const leadingMatch = line.match(LEADING_TIMESTAMPS_PATTERN);
        if (!leadingMatch) {
            const entry = { id: makeId(), timeMs: null, text: rawLine };
            entries.push(entry);
            lines.push(entry);
            continue;
        }
        const text = line.slice(leadingMatch[0].length);
        const timestamps = leadingMatch[0].matchAll(SINGLE_TIMESTAMP_PATTERN);
        for (const match of timestamps) {
            entries.push({
                id: makeId(),
                timeMs: timeToMs(match[1], match[2], match[3]),
                text,
            });
        }
        lines.push(...entries);
    }
    const displayed = sortLyricLinesByTime(lines);
    return { meta, lines: displayed, source: { rows, displayedIds: displayed.map(row => row.id) } };
}

export function formatEditableLyricTime(timeMs: number) {
    const clamped = Math.max(0, Math.round(timeMs));
    const minutes = Math.floor(clamped / 60000);
    const seconds = Math.floor((clamped % 60000) / 1000);
    const millis = clamped % 1000;
    return `${minutes.toString().padStart(2, "0")}:${seconds
        .toString()
        .padStart(2, "0")}.${millis.toString().padStart(3, "0")}`;
}

/** 解析 "mm:ss.xxx" / "mm:ss" 形式的手动输入时间，非法输入返回 null。 */
export function parseEditableLyricTime(text: string): number | null {
    const match = text.trim().match(/^(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?$/);
    if (!match) {
        return null;
    }
    return timeToMs(match[1], match[2], match[3]);
}

function serializeLine(line: IEditableLyricLine) {
    return line.timeMs === null ? line.text : `[${formatEditableLyricTime(line.timeMs)}]${line.text}`;
}

export function serializeLyricForEditing(parsed: IParsedLyricForEditing) {
    const source = parsed.source;
    const sortedLines = sortLyricLinesByTime(parsed.lines);
    if (source && sortedLines.length === source.displayedIds.length &&
        sortedLines.every((line, index) => line.id === source.displayedIds[index])) {
        const current = new Map(sortedLines.map(line => [line.id, line]));
        return source.rows.map(({ raw, ending, entries }) => {
            const edited = entries.map(entry => current.get(entry.id)!);
            const unchanged = entries.every((entry, index) =>
                entry.text === edited[index].text && entry.timeMs === edited[index].timeMs);
            return (unchanged ? raw : edited.map(serializeLine).join(ending || "\n")) + ending;
        }).join("");
    }
    if (source) {
        // Reordered or inserted lyrics replace verse slots. Keep physical tag
        // rows, empty separators, repeated metadata and original line endings.
        const newline = source.rows.find(row => row.ending)?.ending || "\n";
        const singleRows = new Map(source.rows.filter(row => row.entries.length === 1)
            .map(row => [row.entries[0].id, row]));
        const render = (line: IEditableLyricLine) => {
            const row = singleRows.get(line.id);
            const original = row?.entries[0];
            return row && original?.text === line.text && original.timeMs === line.timeMs
                ? row.raw : serializeLine(line);
        };
        let cursor = 0;
        let result = "";
        for (const row of source.rows) {
            if (!row.entries.length) {
                result += row.raw + row.ending;
                continue;
            }
            const block = sortedLines.slice(cursor, cursor + row.entries.length);
            cursor += block.length;
            if (block.length) result += block.map(render).join(row.ending || newline) + row.ending;
        }
        if (cursor < sortedLines.length) {
            const trailing = /[\r\n]$/.test(result);
            if (result && !trailing) result += newline;
            result += sortedLines.slice(cursor).map(render).join(newline);
            if (trailing) result += newline;
        }
        return result;
    }
    const metaLines = Object.entries(parsed.meta)
        .filter(([, value]) => !!value)
        .map(([key, value]) => `[${key}:${value}]`);

    const lyricLines = sortedLines.map(serializeLine);

    return [...metaLines, ...(metaLines.length ? [""] : []), ...lyricLines]
        .join("\n");
}

export function insertLyricLine(
    lines: readonly IEditableLyricLine[],
    index: number,
    line: IEditableLyricLine,
): IEditableLyricLine[] {
    const clampedIndex = Math.min(Math.max(index, 0), lines.length);
    const next = lines.slice();
    next.splice(clampedIndex, 0, line);
    return next;
}

export function removeLyricLine(
    lines: readonly IEditableLyricLine[],
    id: string,
): IEditableLyricLine[] {
    return lines.filter(line => line.id !== id);
}

export function updateLyricLineText(
    lines: readonly IEditableLyricLine[],
    id: string,
    text: string,
): IEditableLyricLine[] {
    return lines.map(line => (line.id === id ? { ...line, text } : line));
}

export function updateLyricLineTime(
    lines: readonly IEditableLyricLine[],
    id: string,
    timeMs: number,
): IEditableLyricLine[] {
    const clamped = Math.max(0, Math.round(timeMs));
    return lines.map(line =>
        line.id === id ? { ...line, timeMs: clamped } : line,
    );
}

export function nudgeLyricLineTime(
    lines: readonly IEditableLyricLine[],
    id: string,
    deltaMs: number,
): IEditableLyricLine[] {
    return lines.map(line =>
        line.id === id
            ? { ...line, timeMs: Math.max(0, (line.timeMs ?? 0) + deltaMs) }
            : line,
    );
}

export function moveLyricLine(
    lines: readonly IEditableLyricLine[],
    fromIndex: number,
    toIndex: number,
): IEditableLyricLine[] {
    if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        fromIndex >= lines.length ||
        toIndex < 0 ||
        toIndex >= lines.length
    ) {
        return lines.slice();
    }
    const next = lines.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
}

export function sortLyricLinesByTime(
    lines: readonly IEditableLyricLine[],
): IEditableLyricLine[] {
    // Untimed verses have a meaningful position in the source text.
    if (lines.some(line => line.timeMs === null)) return lines.slice();
    return lines.slice().sort((a, b) => a.timeMs! - b.timeMs!);
}
