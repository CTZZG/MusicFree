import React from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import { clearLocalMusicArtworkCache, resolveLocalMusicArtworkPath } from "@/core/localMusicArtworkManager";
import useLocalMusicArtwork from "../useLocalMusicArtwork";

const mockCover = jest.fn();
jest.mock("@/native/mp3Util", () => ({
    __esModule: true,
    default: { getMediaCoverImg: (path: string) => mockCover(path) },
}));
jest.mock("@/utils/fileUtils", () => ({ removeFileScheme: (s: string) => s.replace(/^file:\/\//, "") }));
jest.mock("@/utils/mediaUtils", () => ({ getLocalPath: (song: IMusic.IMusicItem) => song.url }));

describe("recycled local music rows", () => {
    const renders: string[] = [];
    let tree: ReactTestRenderer;
    function Row({ path, enabled = true }: {path: string; enabled?: boolean}) {
        renders.push(useLocalMusicArtwork({
            localMusicItem: { url: path } as IMusic.IMusicItem,
            enabled,
        }));
        return null;
    }

    beforeEach(() => {
        mockCover.mockReset().mockImplementation(async path => "cover:" + path);
        renders.length = 0;
    });

    afterEach(() => {
        act(() => tree?.unmount());
        clearLocalMusicArtworkCache();
    });

    it("never shows the previous song even for the first render before effects", async () => {
        await act(async () => {
            tree = create(<Row path="a"/>);
        });
        expect(renders.at(-1)).toBe("cover:a");
        renders.length = 0;
        await act(async () => {
            tree.update(<Row path="b"/>);
        });
        expect(renders).toEqual(["", "cover:b"]);
        renders.length = 0;
        await act(async () => {
            tree.update(<Row path="b" enabled={false}/>);
        });
        expect(renders.every(uri => !uri)).toBe(true);
        clearLocalMusicArtworkCache();
        mockCover.mockResolvedValueOnce("replacement");
        renders.length = 0;
        await act(async () => {
            tree.update(<Row path="b"/>);
        });
        expect(renders).toEqual(["", "replacement"]);
    });

    it("uses a warm cover on the very first render of a recycled row", async () => {
        await resolveLocalMusicArtworkPath("/cached");
        await act(async () => {
            tree = create(<Row path="uncached"/>);
        });
        renders.length = 0;
        await act(async () => {
            tree.update(<Row path="file:///cached"/>);
        });
        expect(renders).toEqual(["cover:/cached"]);
        expect(mockCover).toHaveBeenCalledTimes(2);
    });

    it("drops offscreen work but keeps the current row and the player", async () => {
        const finish: Array<() => void> = [];
        mockCover.mockImplementation((path: string) =>
            path.startsWith("busy")
                ? new Promise(resolve => finish.push(() => resolve(path)))
                : Promise.resolve("cover:" + path),
        );
        const busy = [0, 1, 2].map(i => resolveLocalMusicArtworkPath("busy" + i));
        await act(async () => {
            tree = create(<Row path="file:///old"/>);
        });
        await act(async () => {
            tree.update(<Row path="file:///visible"/>);
        });
        const player = resolveLocalMusicArtworkPath("/playing");
        await act(async () => {
            finish.forEach(done => done());
            await Promise.all([...busy, player]);
        });
        expect(mockCover.mock.calls.slice(3).map(call => call[0])).toEqual(["/playing", "/visible"]);
        expect(renders.at(-1)).toBe("cover:/visible");
    });
});
