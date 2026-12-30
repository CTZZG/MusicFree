import { watchLocalFileChecks, type FileStatuses } from "../localFileChecks";

const entries = (n: number) => Array.from({ length: n }, (_, i) =>
    ({ key: "song-" + i, fsPath: "/" + i }));

describe("local library file status updates", () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });
    afterEach(() => {
        jest.useRealTimers();
    });

    it("bounds reads and publishes complete immutable snapshots for a large library", async () => {
        let active = 0;
        let peak = 0;
        let calls = 0;
        const snapshots: FileStatuses[] = [];
        const files = entries(10000);
        const stop = watchLocalFileChecks(files, {
            peek: () => undefined,
            async resolve(path) {
                calls++;
                peak = Math.max(peak, ++active);
                await Promise.resolve();
                active--;
                return path !== "/9999";
            },
        }, value => snapshots.push(value));
        expect(calls).toBe(4);
        await jest.advanceTimersByTimeAsync(0);
        expect(calls).toBe(files.length);
        expect(peak).toBe(4);
        expect(snapshots).toHaveLength(2);
        expect(snapshots[0]).toEqual({});
        expect(Object.keys(snapshots[1])).toHaveLength(files.length);
        expect(snapshots[1]["song-9999"]).toBe("missing");
        expect(snapshots[1]["song-0"]).toBe("exists");
        expect(jest.getTimerCount()).toBe(0);
        stop();
    });

    it("uses cached negatives without re-reading and never calls a denied URI missing", async () => {
        const snapshots: FileStatuses[] = [];
        const resolve = jest.fn(async () => {
            throw new Error("read interrupted");
        });
        const stop = watchLocalFileChecks([
            { key: "yes", fsPath: "/yes" }, { key: "no", fsPath: "/no" },
            { key: "unreadable", fsPath: "content://doc/5" },
            { key: "invalid", fsPath: null }, { key: "interrupted", fsPath: "/failed" },
        ], {
            peek: path => path === "/failed" ? undefined : path === "/yes",
            resolve,
        }, value => snapshots.push(value));
        await jest.advanceTimersByTimeAsync(200);
        expect(resolve.mock.calls).toEqual([["/failed"]]);
        expect(snapshots).toEqual([{
            yes: "exists", no: "missing", unreadable: "unknown", invalid: "unavailable",
        }]);
        stop();
    });

    it("reports partial progress while a slow file is pending and flushes the last result", async () => {
        const snapshots: FileStatuses[] = [];
        let finish!: (exists: boolean) => void;
        const stop = watchLocalFileChecks(entries(2), {
            peek: () => undefined,
            resolve: path => path === "/0" ? Promise.resolve(true)
                : new Promise<boolean>(done => {
                    finish = done;
                }),
        }, value => snapshots.push(value));
        await jest.advanceTimersByTimeAsync(99);
        expect(snapshots).toHaveLength(1);
        await jest.advanceTimersByTimeAsync(1);
        expect(snapshots[1]).toEqual({ "song-0": "exists" });
        finish(false);
        await jest.advanceTimersByTimeAsync(0);
        expect(snapshots[1]).toEqual({ "song-0": "exists" });
        expect(snapshots[2]).toEqual({ "song-0": "exists", "song-1": "missing" });
        stop();
    });

    it("does not start remaining reads or publish an obsolete snapshot after a path change", async () => {
        const snapshots: FileStatuses[] = [];
        const publish = (value: FileStatuses) => snapshots.push(value);
        let finish!: (exists: boolean) => void;
        const slow = new Promise<boolean>(done => {
            finish = done;
        });
        const resolve = jest.fn((path: string) => path === "/0" ? Promise.resolve(false) : slow);
        const stop = watchLocalFileChecks(entries(1000), { peek: () => undefined, resolve }, publish);
        await jest.advanceTimersByTimeAsync(0);
        stop();
        expect(jest.getTimerCount()).toBe(0);
        const stopNew = watchLocalFileChecks([{ key: "song-0", fsPath: "/replacement" }],
            { peek: () => true, resolve }, publish);
        finish(false);
        await jest.advanceTimersByTimeAsync(500);
        expect(resolve).toHaveBeenCalledTimes(5);
        expect(snapshots).toEqual([{}, { "song-0": "exists" }]);
        stopNew();
    });
});
