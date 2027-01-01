import React from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import LocalMusicList from "@/pages/localMusic/mainPage/localMusicList";
import MusicList from "../index";
import { RequestStateCode } from "@/constants/commonConst";

let mockSongs = Array.from({ length: 160 }, (_, i) => ({
    id: String(i + 1), title: "Perf " + i, artist: "Artist", album: "Album", platform: "local",
    url: "content://media/external/audio/media/" + (i + 1), duration: 95,
} as IMusic.IMusicItem));
let mockCurrent = mockSongs[0];
const mockHidden = { hiddenFolders: [] };
const mockRender = jest.fn();
const mockKey = jest.fn((item: IMusic.IMusicItem) => item.platform + "@" + item.id);
const mockCover = jest.fn();
const mockImage = jest.fn();
const mockPlay = jest.fn();
const mockOptions = jest.fn();
const mockT = (key: string) => key;
jest.mock("color", () => () => ({ alpha: () => "#222" }));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: mockT }) }));
jest.mock("@/core/trackPlayer", () => ({
    __esModule: true, useCurrentMusic: () => mockCurrent,
    default: { playWithReplacePlayList: (...args: unknown[]) => mockPlay(...args) },
}));
jest.mock("@/core/localMusicSheet", () => ({
    useLocalFileExists: () => null,
    useLocalMusic: (item: IMusic.IMusicItem) => {
        mockRender(item.id); return item;
    },
    useMusicList: () => mockSongs,
    useHiddenState: () => mockHidden,
    isHiddenMusic: () => false,
    getLocalMusicFolder: () => "music",
}));
jest.mock("@/core/localMusicArtworkManager", () => ({
    getDirectArtworkUri: () => "",
    peekRowArtwork: () => undefined,
    acquireRowArtwork: (path: string) => ({ promise: mockCover(path), release: jest.fn() }),
}));
jest.mock("@/utils/mediaUtils", () => ({
    ...jest.requireActual("@/utils/mediaIdentity"),
    getMediaUniqueKey: (item: IMusic.IMusicItem) => mockKey(item),
    getLocalPath: (item: IMusic.IMusicItem) => item.url,
}));
jest.mock("@/utils/fileUtils", () => ({ removeFileScheme: (v: string) => v }));
jest.mock("@/utils/localFileStatusCache", () => ({ localFileExistsResolver: {} }));
jest.mock("@/utils/mediaExtra", () => ({ useMediaExtraProperty: () => null }));
jest.mock("@/utils/musicAlphabetIndex", () => ({ buildMusicAlphabetIndex: () => [] }));
jest.mock("@/core/downloader", () => ({}));
jest.mock("@/core/musicSheet", () => ({}));
jest.mock("@/core/musicHistory", () => ({}));
jest.mock("@/core/pluginManager", () => ({ getByMedia: () => null }));
jest.mock("@/utils/qualities", () => ({ getAvailableQualities: () => [], TRY_QUALITYS_LIST: [] }));
jest.mock("@/constants/commonConst", () => ({
    RequestStateCode: { IDLE: 0 }, localMusicSheetId: "local", localPluginPlatform: "local",
}));
jest.mock("@/constants/assetsConst", () => ({ ImgAsset: { albumDefault: 1 } }));
jest.mock("@/constants/globalStyle", () => ({}));
jest.mock("@/constants/uiConst", () => ({
    iconSizeConst: { normal: 22 }, maxFontScaleConst: { compact: 1.3 },
}));
jest.mock("@/utils/rpx", () => (x: number) => x);
jest.mock("@/utils/toast", () => ({}));
jest.mock("@/components/base/fontScaleScope", () => ({
    useThemeTextFontScale: () => 1, useFollowSystemFontScale: () => true,
}));
jest.mock("@/hooks/useColors", () => () => ({ primary: "#007aff", text: "#222" }));
jest.mock("@/components/base/shortcutPageSurface", () => ({
    getCardGroupPosition: () => "middle", useShortcutCardStyle: () => null,
}));
jest.mock("@/components/musicBar/useMusicBarFloatingOffset", () => () => 0);
jest.mock("@/components/base/checkbox", () => () => null);
jest.mock("@/components/base/listEmpty", () => () => null);
jest.mock("@/components/base/listFooter", () => () => null);
jest.mock("@/components/base/themeText", () => "Text");
jest.mock("@/components/base/icon.tsx", () => () => null);
jest.mock("@/components/base/fastImage", () => (props: { source: string }) => {
    mockImage(props.source);
    return null;
});
jest.mock("@/components/downloadStatusIndicator", () => () => null);
jest.mock("@/components/panels/usePanel", () => ({
    showPanel: (...args: unknown[]) => mockOptions(...args),
}));
jest.mock("@/components/dialogs/useDialog", () => ({}));
jest.mock("@shopify/flash-list", () => ({
    FlashList: (props: any) => props.data.slice(0, 10).map((item: unknown, index: number) =>
        require("react").cloneElement(props.renderItem({ item, index }), { key: index })),
}));

let tree: ReactTestRenderer;
beforeEach(() => {
    jest.clearAllMocks();
    mockCurrent = mockSongs[0];
    mockCover.mockImplementation(() => Promise.resolve(""));
});
afterEach(() => act(() => tree?.unmount()));

it("keeps the other eight visible rows stable while moving the highlight", async () => {
    await act(async () => {
        tree = create(<LocalMusicList />);
    });
    mockRender.mockClear();
    mockCurrent = mockSongs[1];
    act(() => tree.update(<LocalMusicList />));
    expect(mockRender.mock.calls.map(([id]) => id)).toEqual(["1", "2"]);
});

it("resolves the image without rendering the rest of a row again", async () => {
    mockCover.mockImplementation(async path => "cover-" + path);
    await act(async () => {
        tree = create(<LocalMusicList />);
    });
    expect(mockImage).toHaveBeenCalledWith("cover-" + mockSongs[0].url);
    expect(mockRender).toHaveBeenCalledTimes(10);
});

it("avoids any full-list selection scan while nothing is selected", async () => {
    await act(async () => {
        tree = create(<MusicList musicList={mockSongs} state={RequestStateCode.IDLE}/>);
    });
    expect(mockKey.mock.calls.length).toBeLessThanOrEqual(10);
});

it("retains the new queue and sheet after a recycled row is pressed", async () => {
    const original = mockSongs;
    try {
        await act(async () => {
            tree = create(<LocalMusicList />);
        });
        mockSongs = original.slice(4);
        await act(async () => tree.update(<LocalMusicList />));
        const buttons = tree.root.findAll(node =>
            node.props.accessibilityRole === "button" && typeof node.props.onPress === "function");
        buttons.find(b => b.props.accessibilityLabel?.includes("Perf 4"))!.props.onPress();
        buttons.find(b => b.props.accessibilityLabel === "musicList.item.moreOptions.a11y")!.props.onPress();
        expect(mockPlay.mock.calls[0][0]).toBe(mockSongs[0]);
        expect(mockPlay.mock.calls[0][1]).toEqual(mockSongs);
        expect(mockOptions.mock.calls[0][1].musicSheet.musicList).toEqual(mockSongs);
    } finally {
        mockSongs = original;
    }
});

it("does not mount a throwaway default image while a local cover is pending", async () => {
    const finish: Array<(value: string) => void> = [];
    mockCover.mockImplementation(() => new Promise(resolve => finish.push(resolve)));
    await act(async () => {
        tree = create(<LocalMusicList />);
    });
    expect(finish).toHaveLength(10);
    expect(mockImage).not.toHaveBeenCalled();
    await act(async () => {
        finish.forEach((resolve, i) => resolve(i === 2 ? "" : "image-" + i));
    });
    expect(mockImage).toHaveBeenCalledTimes(10);
    expect(mockImage).toHaveBeenCalledWith("");
    expect(mockImage).toHaveBeenCalledWith("image-9");
});
