import { filterPlaylist, indexPlaylist, type SearchIndex } from "../searchIndex";

const songs = ["北京", "重庆", "重庆"].map((title, i) => ({
    title, id: String(i), artist: "DJ 周杰伦", platform: i === 2 ? "radio" : "local", album: "夜曲",
} as IMusic.IMusicItem));

it("matches words across fields, full pinyin, initials and source in playlist order", () => {
    let index: SearchIndex | undefined;
    const queue: Array<() => void> = [];
    indexPlaylist(songs, value => {
        index = value;
    }, work => {
        queue.push(work);
        return jest.fn();
    });
    expect(index).toBeUndefined();
    expect(filterPlaylist(songs, "  RADIO  重庆 ")).toEqual([songs[2]]);
    while (queue.length) queue.shift()!();
    expect(index?.size).toBe(3);
    expect(filterPlaylist(songs, "ChongQing ZJL yequ", index)).toEqual(songs.slice(1));
    expect(filterPlaylist(songs, "cq DJ radio", index)).toEqual([songs[2]]);
    expect(filterPlaylist(songs, "cq 北京", index)).toEqual([]);
    expect(filterPlaylist(songs, "", index)).toBe(songs);
});

it("does not publish an index after leaving the collection", () => {
    let run: () => void = () => {};
    const publish = jest.fn();
    const cancel = jest.fn();
    indexPlaylist(songs, publish, work => {
        run = work;
        return cancel;
    })();
    run();
    expect(cancel).toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
});
