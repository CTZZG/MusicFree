import React from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import useLocalFileStatus from "../useLocalFileStatus";

const mockResolve = jest.fn();
const mockReadable = jest.fn();
jest.mock("@/utils/localFileStatusCache", () => ({
    localFileExistsResolver: { resolve: (path: string) => mockResolve(path) },
}));
jest.mock("@/utils/androidMediaPermission", () => ({
    resolveContentUriReadable: (path: string) => mockReadable(path),
}));

describe("local file status subscriptions", () => {
    const renders: (boolean | null)[] = [];
    let tree: ReactTestRenderer;
    function Row({ path, full }: { path: string | null; full?: boolean }) {
        renders.push(useLocalFileStatus(path, full ? "full" : "missing-only"));
        return null;
    }
    beforeEach(() => {
        renders.length = 0;
        mockResolve.mockReset();
        mockReadable.mockReset();
    });
    afterEach(() => {
        act(() => tree?.unmount());
    });

    it("skips redundant renders for available, unknown and remote rows", async () => {
        mockReadable.mockResolvedValueOnce(true).mockResolvedValueOnce(null);
        mockResolve.mockResolvedValueOnce(true);
        await act(async () => {
            tree = create(<Row path="content://a" />);
        });
        await act(async () => {
            tree.update(<Row path="content://b" />);
        });
        await act(async () => {
            tree.update(<Row path="/c" />);
        });
        await act(async () => {
            tree.update(<Row path={null} />);
        });
        expect(renders).toEqual([null, null, null, null]);
        expect(mockReadable).toHaveBeenCalledTimes(2);
        expect(mockResolve).toHaveBeenCalledTimes(1);
    });

    it("retains all three states outside lists", async () => {
        mockReadable.mockResolvedValueOnce(null).mockResolvedValueOnce(false);
        mockResolve.mockResolvedValueOnce(true);
        await act(async () => {
            tree = create(<Row full path="/a" />);
        });
        await act(async () => {
            tree.update(<Row full path="content://b" />);
        });
        await act(async () => {
            tree.update(<Row full path="content://c" />);
        });
        expect(renders).toEqual([null, true, null, null, false]);
    });

    it("discards stale negative responses, including recycling back to a previous path", async () => {
        let finish!: (value: boolean) => void;
        mockResolve.mockResolvedValueOnce(false)
            .mockReturnValueOnce(new Promise(done => {
                finish = done;
            }))
            .mockResolvedValueOnce(true);
        await act(async () => {
            tree = create(<Row path="/a" />);
        });
        await act(async () => {
            tree.update(<Row path="/b" />);
        });
        await act(async () => {
            tree.update(<Row path="/a" />);
        });
        await act(async () => {
            finish(false);
        });
        expect(renders).toEqual([null, false, null, null]);
    });
});
