import React from "react";
import renderer, { act } from "react-test-renderer";
import LyricEditor from "../index";

const mockRead = jest.fn();
const mockSave = jest.fn();
const mockWarn = jest.fn();
let mockGuard = false;
let mockSong = { platform: "example", id: "song" };
let mockId = 0;

jest.mock("react-native", () => ({
    StyleSheet: { create: (v: unknown) => v },
    Pressable: "Button",
    View: "View",
    TextInput: "Input",
    ScrollView: "ScrollView",
    useWindowDimensions: () => ({ width: 320, height: 570, fontScale: 2 }),
}));
jest.mock("@/components/base/appBar", () => "Bar");
jest.mock("@/components/base/empty", () => "Empty");
jest.mock("@/components/base/iconButton", () => "Icon");
jest.mock("@/components/base/sortableFlashList", () => {
    const ReactImpl = require("react");
    return (props: any) => ReactImpl.createElement("Rows", props,
        props.data.map((item: any, index: number) =>
            ReactImpl.cloneElement(props.renderItem({ item, index }), { key: item.id })));
});
jest.mock("@/components/base/themeText", () => "Label");
jest.mock("@/components/base/verticalSafeAreaView", () => "Safe");
jest.mock("@/constants/globalStyle", () => ({}));
jest.mock("@/constants/uiConst", () => ({ fontSizeConst: { description: 13, content: 16 } }));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: (k: string) => k }) }));
jest.mock("@/core/lyricManager", () => ({
    __esModule: true,
    default: { uploadLocalLyric: (...a: unknown[]) => mockSave(...a) },
    readLocalLyricRawText: () => mockRead(),
}));
jest.mock("@/core/router", () => ({ useParams: () => ({ musicItem: mockSong }) }));
jest.mock("@/core/trackPlayer", () => ({ useCurrentMusic: () => null, useMusicState: () => null }));
jest.mock("@/hooks/useColors", () => () => ({}));
jest.mock("@/utils/mediaUtils", () => ({}));
jest.mock("@/utils/trackUtils", () => ({}));
jest.mock("@/utils/rpx", () => (x: number) => x);
jest.mock("@/utils/toast", () => ({ warn: (...a: unknown[]) => mockWarn(...a), success: jest.fn() }));
jest.mock("@react-navigation/native", () => ({
    useNavigation: () => ({}),
    usePreventRemove: (v: boolean) => {
        mockGuard = v;
    },
}));
jest.mock("nanoid", () => ({ nanoid: () => String(++mockId) }));

let tree: renderer.ReactTestRenderer;
async function renderDraft() {
    await act(async () => {
        tree = renderer.create(<LyricEditor />);
    });
}
const find = (type: string) => tree.root.findByType(type as any).props;
const save = () => find("Bar").actions[0];
const findButton = (name: string) => tree.root.findAll(n =>
    !!n.props.onPress && n.props.accessibilityLabel === name)[0]?.props;
const input = (label: string) => tree.root.findAllByType("Input" as any)
    .find(n => n.props.accessibilityLabel === label)!.props;

beforeEach(() => {
    mockSong = { platform: "example", id: "song" };
    jest.clearAllMocks();
});
afterEach(() => {
    act(() => tree.unmount());
});

it("blocks edits while reading and after failure, then retries a valid empty file", async () => {
    let reject!: (error: Error) => void;
    mockRead.mockReturnValueOnce(new Promise((_, fail) => {
        reject = fail;
    }))
        .mockResolvedValueOnce("");
    await renderDraft();
    expect(findButton("lyricEditor.addLine")).toBeUndefined();
    await act(async () => {
        reject(new Error("read failed"));
    });
    expect(findButton("lyricEditor.addLine")).toBeUndefined();
    expect(save().disabled).toBe(true);
    await act(async () => {
        await save().onPress();
    });
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => {
        findButton("common.retry").onPress();
    });
    expect(mockRead).toHaveBeenCalledTimes(2);
    act(() => {
        findButton("lyricEditor.addLine").onPress();
    });
    act(() => {
        input("lyricEditor.textInput.a11y").onChangeText("春风");
    });
    expect(save().disabled).toBe(false);
    expect(mockGuard).toBe(true);
    await act(async () => {
        await save().onPress();
    });
    expect(mockSave).toHaveBeenCalledWith(mockSong, "[00:00.000]春风", "raw");
    expect(mockGuard).toBe(false);
});

it("ignores a previous song’s late read and protects text after a failed save", async () => {
    let fulfill!: (s: string) => void;
    mockRead.mockReturnValueOnce(new Promise(resolve => {
        fulfill = resolve;
    }))
        .mockResolvedValueOnce("new song");
    await renderDraft();
    mockSong = { ...mockSong, id: "new" };
    await act(async () => {
        tree.update(<LyricEditor />);
    });
    act(() => {
        input("lyricEditor.textInput.a11y").onChangeText("edited");
    });
    await act(async () => {
        fulfill("old song");
    });
    expect(input("lyricEditor.textInput.a11y").value).toBe("edited");
    mockSave.mockRejectedValueOnce(new Error("write failed"));
    await act(async () => {
        await save().onPress();
    });
    expect(mockGuard).toBe(true);
    expect(save().disabled).toBe(false);
    expect(input("lyricEditor.textInput.a11y").value).toBe("edited");
});

it("does not offer ineffective drag on timed rows and saves manual time edits before blur", async () => {
    mockRead.mockResolvedValueOnce("[00:01]First\n[00:02]Second");
    await renderDraft();
    expect(find("Rows").onSortEnd).toBeUndefined();
    const time = () => input("lyricEditor.editTime.a11y");
    act(() => {
        time().onChangeText("00:03");
    });
    expect(save().disabled).toBe(false);
    expect(mockGuard).toBe(true);
    await act(async () => {
        await save().onPress();
    });
    expect(mockSave).toHaveBeenCalledWith(mockSong, "[00:02]Second\n[00:03.000]First", "raw");
    expect(find("Rows").data.map((line: any) => line.text)).toEqual(["Second", "First"]);
    expect(mockGuard).toBe(false);
});

it("warns and restores the original time instead of showing invalid input after blur", async () => {
    mockRead.mockResolvedValueOnce("[00:01]First");
    await renderDraft();
    const time = () => input("lyricEditor.editTime.a11y");
    act(() => {
        time().onChangeText("bad");
    });
    expect(mockGuard).toBe(true);
    expect(save().disabled).toBe(true);
    act(() => {
        time().onEndEditing({ nativeEvent: { text: "bad" } });
    });
    expect(time().value).toBe("00:01.000");
    expect(mockGuard).toBe(false);
    expect(mockWarn).toHaveBeenCalledWith("lyricEditor.timeInputInvalid");
});

it("keeps untimed and mixed drags, intact metadata, blank lines and physical endings", async () => {
    mockRead.mockResolvedValueOnce("[ar:a]\r\n[ar:b]\r\n\r\n[00:01]First\r\nSecond\r\n");
    await renderDraft();
    const rows = find("Rows");
    act(() => {
        rows.onSortEnd([...rows.data].reverse());
    });
    expect(mockGuard).toBe(true);
    await act(async () => {
        await save().onPress();
    });
    expect(mockSave).toHaveBeenCalledWith(mockSong,
        "[ar:a]\r\n[ar:b]\r\n\r\nSecond\r\n[00:01]First\r\n", "raw");
});
