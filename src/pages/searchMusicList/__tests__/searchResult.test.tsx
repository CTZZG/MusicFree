import React from "react";
import renderer, { act } from "react-test-renderer";
import SearchResult from "../searchResult";

const mockPlay = jest.fn();
let mockRows: { musicList: IMusic.IMusicItem[]; onItemPress: (song: IMusic.IMusicItem) => void };
jest.mock("@/core/trackPlayer", () => ({
    __esModule: true, default: { playWithReplacePlayList: (...args: unknown[]) => mockPlay(...args) },
}));
jest.mock("@/constants/commonConst", () => ({ RequestStateCode: { IDLE: 0 } }));
jest.mock("@/components/musicList", () => (props: typeof mockRows) => {
    mockRows = props;
    return null;
});

it("plays the filtered selection in its original collection, including same-title songs from other sources", () => {
    const songs = ["A", "B", "C"].map(platform => ({ platform, id: "1", title: "Song" } as IMusic.IMusicItem));
    let tree: renderer.ReactTestRenderer;
    act(() => {
        tree = renderer.create(<SearchResult result={[songs[1]]} collection={songs} />);
    });
    expect(mockRows.musicList).toEqual([songs[1]]);
    mockRows.onItemPress(songs[1]);
    expect(mockPlay).toHaveBeenCalledWith(songs[1], songs);
    act(() => tree.unmount());
});
