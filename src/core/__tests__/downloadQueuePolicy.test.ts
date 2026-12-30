import {
    filterQueueableDownloadItems,
    shouldQueueDownloadTask,
} from "../downloadQueuePolicy";

interface TestMusic {
    id: string;
    platform: string;
    title?: string;
}

const item = (id: string, platform = "test"): TestMusic => ({
    id,
    platform,
});

const getKey = (musicItem: ICommon.IMediaBase) =>
    `${musicItem.platform}@${musicItem.id}`;

describe("download queue policy", () => {
    it("queues a remote item when no matching task or local copy exists", () => {
        expect(
            shouldQueueDownloadTask(item("a"), {
                activeTaskKeys: new Set(),
                localMusicItems: [],
                getKey,
            }),
        ).toBe(true);
    });

    it("blocks an item that already has an active download task", () => {
        const musicItem = item("a");

        expect(
            shouldQueueDownloadTask(musicItem, {
                activeTaskKeys: new Set([getKey(musicItem)]),
                localMusicItems: [],
                getKey,
            }),
        ).toBe(false);
    });

    it("blocks an item that already has a downloaded local copy", () => {
        expect(
            shouldQueueDownloadTask(item("1001"), {
                activeTaskKeys: new Set(),
                localMusicItems: [
                    {
                        ...item("1001"),
                        title: "Downloaded copy",
                    },
                ],
                getKey,
            }),
        ).toBe(false);
    });

    it("ignores unrelated local copies", () => {
        expect(
            shouldQueueDownloadTask(item("a"), {
                activeTaskKeys: new Set(),
                localMusicItems: [item("b")],
                getKey,
            }),
        ).toBe(true);
    });

    it("rejects empty candidates", () => {
        expect(
            shouldQueueDownloadTask(null, {
                activeTaskKeys: new Set(),
                localMusicItems: [],
                getKey,
            }),
        ).toBe(false);
    });

    it("filters batch duplicates after the first accepted item", () => {
        const first = item("a");
        const duplicate = {
            ...item("a"),
            title: "Duplicate candidate",
        };
        const second = item("b");

        expect(
            filterQueueableDownloadItems([first, duplicate, second], {
                activeTaskKeys: new Set(),
                localMusicItems: [],
                getKey,
            }),
        ).toEqual([first, second]);
    });

    it("does not mutate the caller active-task set while filtering a batch", () => {
        const activeTaskKeys = new Set<string>();

        filterQueueableDownloadItems([item("a")], {
            activeTaskKeys,
            localMusicItems: [],
            getKey,
        });

        expect(activeTaskKeys.size).toBe(0);
    });
});

it("uses each batch's current library and keeps the first eligible download", () => {
    const library = Array.from({ length: 50 }, (_, i) => item(String(i)));
    const fromElsewhere = item("5", "other");
    const activeTaskKeys = new Set([getKey(item("9", "other"))]);
    const options = { activeTaskKeys, getKey, localMusicItems: library };
    const selection = [item("0"), item("5"), fromElsewhere, item("9", "other"), item("5", "other")];

    expect(filterQueueableDownloadItems(selection, options)).toEqual([fromElsewhere]);
    library[5] = item("6");
    const queued = filterQueueableDownloadItems(selection, options);
    expect(queued).toEqual([selection[1], fromElsewhere]);
    expect(queued[1]).toBe(fromElsewhere);
    expect(activeTaskKeys.size).toBe(1);
});

it("checks a single live task without enumerating the queue or reading local songs", () => {
    const candidate = item("a");
    const tasks = new Map([[getKey(candidate), { status: "pending" }]]);
    const activeTaskKeys = {
        has: (key: string) => tasks.has(key),
        [Symbol.iterator]() {
            throw new Error("unexpected full queue traversal");
        },
    };
    const options = { activeTaskKeys, getKey, localMusicItems: [item("b")] };
    const readLocal = jest.fn(() => "b");
    Object.defineProperty(options.localMusicItems[0], "id", { get: readLocal });

    expect(filterQueueableDownloadItems([candidate], options)).toEqual([]);
    expect(readLocal).not.toHaveBeenCalled();
    tasks.delete(getKey(candidate));
    expect(filterQueueableDownloadItems([candidate], options)).toEqual([candidate]);
    expect(readLocal).toHaveBeenCalled();
});

it("uses map keys and keeps accepted batch items out of the caller's task map", () => {
    const active = item("a");
    const first = item("a", "other");
    const tasks = new Map([[getKey(active), "downloading"]]);
    const keyOf = jest.fn(getKey);
    const result = filterQueueableDownloadItems(
        [active, first, { ...first }, item("b")],
        { activeTaskKeys: tasks, getKey: keyOf, localMusicItems: [item("b")] },
    );

    expect(result).toEqual([first]);
    expect(result[0]).toBe(first);
    expect(keyOf).toHaveBeenCalledTimes(4);
    expect(Array.from(tasks)).toEqual([[getKey(active), "downloading"]]);
});
