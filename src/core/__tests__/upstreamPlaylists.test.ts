jest.mock("react-native-reanimated", () => ({ Easing: { exp: jest.fn(), out: jest.fn() } }));

import { readUpstreamPlaylists } from "../upstreamPlaylists";

it("counts distinct retained songs with missing sources across favorites and playlists", () => {
    const song = (platform: string, id: string) => ({ platform, id });
    const missing = song("Unavailable", "1");
    const lookup = jest.fn((platform: string) => platform === "Installed");
    const result = readUpstreamPlaylists({ version: 2, sections: { musicSheets: [
        { id: "favorite", musicList: [missing, missing, song("Installed", "1")] },
        { id: "second", musicList: [missing, song("Other", "1"), song("Other", "existing")] },
    ] } }, lookup, (_id, item) => item.id === "existing");
    expect(result.summary).toMatchObject({
        duplicates: 2, missingPlatforms: ["Unavailable", "Other"], missingSourceSongs: 2,
    });
    expect(result.sheets.map(sheet => sheet.musicList?.length)).toEqual([2, 2]);
    expect(lookup).toHaveBeenCalledTimes(3);
});
