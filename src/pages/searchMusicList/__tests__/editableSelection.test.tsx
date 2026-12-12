import React from "react";
import renderer, { act } from "react-test-renderer";
import SearchMusicList from "../index";
import SortedMusicList from "@/core/musicSheet/sortedMusicList";

const mockPlay = jest.fn(),
    mockRemove = jest.fn(),
    mockToast = jest.fn(),
    mockDialog = jest.fn(),
    mockDownload = jest.fn();
let mockSource: SortedMusicList;
let mockParams: object;
jest.mock("@/core/router", () => ({ useParams: () => mockParams }));
jest.mock("@/core/trackPlayer", () => ({ playWithReplacePlayList: (...p: any[]) => mockPlay(...p) }));
jest.mock("@/core/downloader", () => ({ download: (...p: any[]) => mockDownload(...p) }));
jest.mock("@/components/dialogs/useDialog", () => ({ showDialog: (...p: any[]) => mockDialog(...p) }));
jest.mock("@/constants/commonConst", () => ({
    RequestStateCode: { IDLE: 0 },
    SortType: { None: 0, Title: 1, Artist: 2, Album: 3, Newest: 4, Oldest: 5 },
}));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: (k: string) => k }) }));
jest.mock("@/core/localMusicSheet", () => ({ useMusicList: () => mockSource.musicList }));
jest.mock("@/core/musicHistory", () => ({}));
jest.mock("@/core/musicSheet", () => ({
    __esModule: true,
    default: { removeMusic: (...p: any[]) => mockRemove(...p) },
    useSheetItem: (id: string) => ({ id, musicList: mockSource.musicList }),
}));
jest.mock("@/utils/toast", () => ({ success: (s: string) => mockToast(s), warn: (s: string) => mockToast(s) }));
jest.mock("@/utils/rpx", () => (x: number) => x);
jest.mock("@shopify/flash-list", () => ({ FlashList: "Rows" }));
jest.mock("@/components/base/shortcutPageSurface", () => ({ getCardGroupPosition: () => "top" }));
jest.mock("@/components/base/checkbox", () => "Check");
jest.mock("@/components/base/themeText", () => "Label");
jest.mock("@/components/base/listEmpty", () => "Empty");
jest.mock("@/components/base/listFooter", () => "Footer");
jest.mock("@/components/mediaItem/musicItem", () => "Song");
jest.mock("@/utils/mediaUtils", () => ({
    getMediaUniqueKey: (x: any) => x.platform + "_" + x.id,
    isSameMediaItem: (x: any, y: any) => x?.id === y?.id && x?.platform === y?.platform,
}));
jest.mock("@/components/base/icon", () => "Icon");
jest.mock("@/constants/uiConst", () => ({ iconSizeConst: {}, maxFontScaleConst: {}, fontSizeConst: {} }));
jest.mock("@/constants/globalStyle", () => ({}));
jest.mock("@/components/base/appBar", () => "Bar");
jest.mock("@/components/base/input", () => "QueryInput");
jest.mock("@/components/base/statusBar", () => "Status");
jest.mock("@/components/base/verticalSafeAreaView", () => "Safe");
jest.mock("@/hooks/useColors", () => () => ({}));
jest.mock("@/components/panels/usePanel", () => ({}));
jest.mock("@/utils/musicAlphabetIndex", () => ({}));
jest.mock("@/components/musicBar/useMusicBarFloatingOffset", () => () => 0);

let tree: renderer.ReactTestRenderer;
beforeEach(() => {
    jest.clearAllMocks();
    mockSource = new SortedMusicList(
        ["a", "b", "Rock C", "Rock D", "Rock E"].map(
            (title, i) => ({ id: "abcde"[i], title, artist: "xyz", platform: "demo" } as IMusic.IMusicItem),
        ),
    );
    mockParams = { sheetId: "test", musicList: mockSource.musicList, musicSheet: { id: "test" } };
    mockRemove.mockImplementation((_id, songs) => mockSource.remove(songs));
    act(() => {
        tree = renderer.create(<SearchMusicList />);
    });
});
afterEach(() => {
    act(() => tree.unmount());
});
function row(index: number) {
    const { data, renderItem } = tree.root.findByType("Rows" as any).props;
    return renderItem({ index, item: data[index] }).props;
}
function filter(q: string) {
    act(() => tree.root.findByType("QueryInput" as any).props.onChangeText(q));
}
function select(i: number, long = false) {
    act(() => {
        const item = row(i);
        item[long ? "onLongPress" : "onPress"](i, item.musicItem);
    });
}
function tap(label: string) {
    act(() => {
        tree.root.findAll(x => x.props.accessibilityLabel === label && !!x.props.onPress)[0].props.onPress();
    });
}
it("reanchors the range after filtering and plays from the edited collection", async () => {
    select(2, true);
    filter("Rock");
    select(1);
    expect([0, 1, 2].map(i => row(i).selected)).toEqual([true, true, false]);
    tap("common.delete");
    expect(mockRemove).not.toHaveBeenCalled();
    await act(async () => {
        await mockDialog.mock.calls[0][1].onOk();
        // Mirror useSheetItem's UpdateMusicList notification, keeping route params unchanged.
        tree.update(<SearchMusicList />);
    });
    expect(mockSource.musicList.map(x => x.id)).toEqual(["a", "b", "e"]);
    filter("");
    select(0);
    expect(mockPlay.mock.calls[0][1]).toEqual(mockSource.musicList);
});
it("does not mistake a hidden anchor for a range in a new filter", () => {
    select(0, true);
    filter("Rock");
    select(1);
    expect(mockPlay.mock.calls[0][0].id).toBe("d");
    expect(mockPlay.mock.calls[0][1]).toHaveLength(5);
});
it("keeps a refused download selected without a success message", () => {
    mockDownload.mockReturnValue({ added: 0, existing: 0, blocked: 1, reason: "network-offline" });
    select(0, true);
    tap("common.download");
    expect(row(0).selected).toBe(true);
    expect(mockToast).not.toHaveBeenCalledWith("toast.beginDownload");
});
