import Renderer, { act } from "react-test-renderer";
import { Switch } from "react-native";
import { openEqualizerSettings } from "../equalizerSettings";

const mockDialog = jest.fn();
const mockSave = jest.fn();
const mockApply = jest.fn();
const mockWarn = jest.fn();
const mockStatus = jest.fn();
jest.mock("@/components/dialogs/useDialog", () => ({ showDialog: (...args: any[]) => mockDialog(...args) }));
jest.mock("@/core/appConfig", () => ({ __esModule: true, default: { getConfig: () => undefined, setConfig: (...args: any[]) => mockSave(...args) } }));
jest.mock("@/core/trackPlayer", () => ({ __esModule: true, default: {
    setEqualizer: (...args: any[]) => mockApply(...args), getEqualizerStatus: () => mockStatus(),
} }));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: (key: string) => key }) }));
jest.mock("@/components/base/themeText", () => "ThemeText");
jest.mock("@/utils/toast", () => ({ __esModule: true, default: { warn: (...args: any[]) => mockWarn(...args) } }));

const t = ((key: string) => key) as Parameters<typeof openEqualizerSettings>[0];
beforeEach(() => {
    jest.clearAllMocks(); mockStatus.mockResolvedValue("off");
});
it("edits presets and individual bands without applying until confirmation", async () => {
    openEqualizerSettings(t);
    const dialog = mockDialog.mock.calls[0][1];
    let tree!: Renderer.ReactTestRenderer;
    await act(async () => {
        tree = Renderer.create(dialog.content);
    });
    act(() => {
        tree.root.findByType(Switch as any).props.onValueChange(true);
    });
    const press = (label: string) => {
        const control = tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === "function")[0];
        act(() => {
            control.props.onPress();
        });
    };
    press("equalizer.bass"); press("60 Hz +1 dB");
    expect(mockApply).not.toHaveBeenCalled(); expect(mockSave).not.toHaveBeenCalled();
    await dialog.onOk();
    const expected = { enabled: true, gains: [6, 2, 0, 0, 0] };
    expect(mockApply).toHaveBeenCalledWith(expected);
    expect(mockSave).toHaveBeenCalledWith("basic.equalizer", expected);
    act(() => {
        tree.unmount();
    });
});
it("does not claim or persist a setting rejected by an unavailable output", async () => {
    mockApply.mockRejectedValueOnce(new Error("no session"));
    openEqualizerSettings(t);
    const dialog = mockDialog.mock.calls[0][1];
    expect(dialog.waitForOk).toBe(true);
    expect(await dialog.onOk()).toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalledWith("equalizer.unavailable");
});
