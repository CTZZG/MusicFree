import React from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import PluginRetry from "../settingTypes/pluginSetting/components/pluginRetry";
import { playbackRecovery } from "@/core/trackPlayer/playbackRecovery";
import { createMediaSourceFailure } from "@/core/pluginManager/mediaSourceFailure";

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const mockRetry = jest.fn();
const mockEnable = jest.fn();
const mockPlugin = { name: "Test", instance: {} };
let mockPlugins: typeof mockPlugin[] = [];
let mockEnabled = true;
jest.mock("@react-navigation/native", () => ({ useNavigation: () => ({ goBack: mockGoBack, navigate: mockNavigate }) }));
jest.mock("@/core/pluginManager", () => ({
    __esModule: true,
    default: {
        getByName: () => mockPlugin,
        isPluginEnabled: () => mockEnabled,
        setPluginEnabled: (...args: unknown[]) => mockEnable(...args),
    },
    useSortedPlugins: () => mockPlugins,
}));
jest.mock("@/core/trackPlayer", () => ({ __esModule: true, default: { retryPlayback: (...args: unknown[]) => mockRetry(...args) } }));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/panels/usePanel", () => ({ showPanel: jest.fn() }));
jest.mock("@/components/base/themeText", () => "Text");
const song = { id: "1", platform: "Test", title: "A", artist: "Artist" } as IMusic.IMusicItem;
let tree: ReactTestRenderer;
function mount() {
    playbackRecovery.report(playbackRecovery.begin(), song, createMediaSourceFailure("network-error"));
    const noticeId = playbackRecovery.state.getValue()!.id;
    act(() => {
        tree = create(<PluginRetry noticeId={noticeId} />);
    });
    return tree.root.findAll(node => typeof node.props.onPress === "function")[0].props.onPress;
}

beforeEach(() => {
    jest.clearAllMocks();
    mockPlugins = [mockPlugin];
    mockEnabled = true;
});
afterEach(() => {
    act(() => tree.unmount());
    playbackRecovery.begin();
});
it("retries the failed track only on user request and ignores a second press", () => {
    const press = mount();
    expect(mockRetry).not.toHaveBeenCalled();
    act(() => {
        press(); press();
    });
    expect(mockRetry.mock.calls).toEqual([[song]]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
});
it("cannot retry an old failure after the user selected a different track", () => {
    const press = mount();
    act(() => {
        playbackRecovery.begin(); press();
    });
    expect(mockRetry).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
});
it("enables a disabled source without automatically playing", () => {
    mockEnabled = false;
    const press = mount();
    act(() => press());
    expect(mockEnable).toHaveBeenCalledWith(mockPlugin, true);
    expect(mockRetry).not.toHaveBeenCalled();
});
it("offers subscription management for an absent source", () => {
    mockPlugins = [];
    const press = mount();
    act(() => press());
    expect(mockNavigate).toHaveBeenCalledWith("/pluginsetting/subscribe");
    expect(mockRetry).not.toHaveBeenCalled();
});
