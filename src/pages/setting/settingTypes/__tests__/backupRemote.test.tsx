import React from "react";
import Renderer, { act } from "react-test-renderer";

const mockGet = jest.fn();
const mockPanel = jest.fn();
const mockDialog = jest.fn();
const mockWarn = jest.fn();
const mockSuccess = jest.fn();
const mockWrite = jest.fn();
const mockMove = jest.fn();
const mockUnlink = jest.fn();
const mockResume = jest.fn();
const mockPicker = jest.fn();
const mockSetParams = jest.fn();
let mockOriginalRequest = false;
let mockDialogId = 0;
const mockPreview = jest.fn((raw: unknown): import("@/core/backup").IBackupPreview => {
    // The existing backup API accepts JSON text or an already parsed object.
    // This boundary double deliberately rejects the old "[object Object]" value.
    if (typeof raw === "string") JSON.parse(raw);
    return { musicSheetCount: 1, musicCount: 0, localMusicCount: 0, starredMusicSheetCount: 0, pluginCount: 0, invalidPluginCount: 0, pluginConfigCount: 0, hasPreferences: false };
});
jest.mock("@/components/base/listItem", () => {
    const react = require("react");
    const Item = (props: any) => react.createElement("ListItem", props, props.children);
    Item.Content = "ListItemContent"; Item.ListItemText = "ListItemText";
    return { __esModule: true, default: Item, ListItemHeader: "ListItemHeader" };
});
jest.mock("@/components/base/themeText", () => "ThemeText");
jest.mock("@/components/base/switch", () => "ThemeSwitch");
jest.mock("@/core/backup", () => ({ __esModule: true, default: {
    preview: (raw: unknown) => mockPreview(raw),
    backup: () => "current-data",
    resume: (...args: unknown[]) => mockResume(...args),
} }));
jest.mock("@/core/router", () => ({ useNavigate: () => jest.fn(), useParams: () => ({ initialOriginalImport: mockOriginalRequest }), ROUTE_PATH: {} }));
jest.mock("@/utils/toast", () => ({ __esModule: true, default: { warn: (...args: unknown[]) => mockWarn(...args), success: (...args: unknown[]) => mockSuccess(...args) } }));
jest.mock("@/components/dialogs/useDialog", () => ({
    showDialog: (...args: unknown[]) => {
        mockDialogId++;
        mockDialog(...args);
    },
    getCurrentDialog: () => ({ id: mockDialogId }),
}));
jest.mock("@/components/panels/usePanel", () => ({ showPanel: (...args: unknown[]) => mockPanel(...args) }));
jest.mock("react-native-reanimated", () => ({ Easing: { exp: jest.fn(), out: jest.fn() } }));
jest.mock("@/core/appConfig", () => ({ __esModule: true, default: {}, useAppConfig: () => undefined, getCredentialMigrationError: () => null }));
jest.mock("@/core/i18n", () => ({ useI18N: () => ({ t: (key: string) => key }) }));
jest.mock("@/core/webdavBackup", () => ({ formatBackupTimestamp: () => "20261212" }));
jest.mock("@react-navigation/native", () => ({ useNavigation: () => ({ setParams: mockSetParams }) }));
jest.mock("@/utils/delay", () => ({ __esModule: true, default: async () => undefined }));
jest.mock("@/utils/fileUtils.ts", () => ({
    checkAndCreateDir: async () => undefined,
    writeInChunks: (...args: unknown[]) => mockWrite(...args),
}));
jest.mock("@/utils/log.ts", () => ({ errorLog: jest.fn() }));
jest.mock("@/utils/persistStatus", () => ({ __esModule: true, default: { useValue: () => undefined } }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: () => mockPicker() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: async () => JSON.stringify({ version: 3, musicSheets: [] }) }));
jest.mock("react-native-fs", () => ({ DocumentDirectoryPath: "/private",
    moveFile: (...args: unknown[]) => mockMove(...args),
    unlink: (...args: unknown[]) => mockUnlink(...args) }));
jest.mock("@react-native-clipboard/clipboard", () => ({ __esModule: true, default: {} }));
jest.mock("@/native/secureCredential", () => ({ __esModule: true, default: {} }));
jest.mock("@/native/storageUri", () => ({ __esModule: true, default: {} }));
jest.mock("@/utils/restrictedHttpClient", () => ({ createRestrictedHttpClient: () => ({ get: (...args: unknown[]) => mockGet(...args) }) }));
jest.mock("../webdavSettingsTransaction", () => ({}));

import BackupSetting from "../backupSetting";

let tree: Renderer.ReactTestRenderer;
beforeEach(() => {
    jest.clearAllMocks();
    mockOriginalRequest = false;
    mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///picked" }] });
    mockWrite.mockResolvedValue(undefined);
    mockMove.mockResolvedValue(undefined);
    mockUnlink.mockResolvedValue(undefined);
    const section = { successCount: 1, failedCount: 0, skippedCount: 0, failureReasons: [] };
    mockResume.mockImplementation(async () => ({
        musicSheets: section, localMusicSheet: section, starredMusicSheets: section,
        plugins: section, pluginConfigs: section, persisted: true, resumeMode: "append",
    }));
    jest.useFakeTimers(); act(() => {
        tree = Renderer.create(<BackupSetting />);
    });
});
afterEach(() => {
    act(() => {
        tree.unmount();
    }); jest.clearAllTimers(); jest.useRealTimers();
});

async function submitRemote() {
    const item = tree.root.findAllByType("ListItem" as any).find(node =>
        node.findAllByType("ListItemContent" as any).some(child => child.props.title === "backupAndResume.resumeFromUrlDialogTitle"));
    act(() => {
 item!.props.onPress();
    });
    const panel = mockPanel.mock.calls.find(([name]) => name === "SimpleInput")![1];
    const close = jest.fn();
    await act(async () => {
        await panel.onOk("https://example.org/backup.json", close);
    });
    act(() => {
        jest.runOnlyPendingTimers();
    });
    return close;
}

it("opens preview for JSON already decoded by actual Axios", async () => {
    const axios = jest.requireActual(require("path").join(process.cwd(), "node_modules/axios/dist/node/axios.cjs"));
    const payload = { version: 3, musicSheets: [{ id: "original", title: "Backup", musicList: [] }] };
    const response = await axios.get("https://example.org/backup.json", { adapter: async (config: unknown) => ({
        data: JSON.stringify(payload), status: 200, statusText: "OK", headers: { "content-type": "application/json" }, config,
    }) });
    expect(typeof response.data).toBe("object");
    mockGet.mockResolvedValueOnce(response);
    const close = await submitRemote();
    expect(mockPreview).toHaveBeenCalledWith(payload);
    expect(mockDialog).toHaveBeenCalledWith("SimpleDialog", expect.objectContaining({ title: "backupAndResume.resumePreviewTitle" }));
    expect(close).toHaveBeenCalled();
    expect(mockWarn).not.toHaveBeenCalled();
});

it("also accepts a plain JSON text response", async () => {
    const text = "{\"musicSheets\":[]}";
    mockGet.mockResolvedValueOnce({ data: text });
    await submitRemote();
    expect(mockPreview).toHaveBeenCalledWith(text);
    expect(mockDialog).toHaveBeenCalled();
    expect(mockWarn).not.toHaveBeenCalled();
});

it("does not open preview or close the input on a transport failure", async () => {
    mockGet.mockRejectedValueOnce(new Error("network failure"));
    const close = await submitRemote();
    expect(mockPreview).not.toHaveBeenCalled();
    expect(mockDialog).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalled();
});

it("leaves invalid JSON to the existing preview error handling", async () => {
    mockGet.mockResolvedValueOnce({ data: "{invalid" });
    await submitRemote();
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalled();
});

it("keeps a native v3 backup out of the original MusicFree import confirmation", async () => {
    const row = tree.root.findAllByType("ListItem" as any).find(node =>
        node.findAllByType("ListItemContent" as any).some(child => child.props.title === "backupAndResume.importOriginal"));
    await act(async () => {
        await row!.props.onPress();
    });
    expect(mockPreview).toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalledWith("backupAndResume.expectedOriginalFile");
    expect(mockDialog).not.toHaveBeenCalled();
});

function lastDialog(expected: string) {
    const [name, props] = mockDialog.mock.calls[mockDialog.mock.calls.length - 1];
    expect(name).toBe(expected);
    return props;
}

async function startRestore() {
    mockGet.mockResolvedValueOnce({ data: { version: 3, musicSheets: [] } });
    await submitRemote();
    const preview = lastDialog("SimpleDialog");
    preview.onOk();
    jest.runOnlyPendingTimers();
    return lastDialog("LoadingDialog");
}

async function finishLoading(loading: any) {
    const value = await loading.task(new AbortController().signal);
    loading.onResolve(value, jest.fn());
    return lastDialog("SimpleDialog");
}

it("leaves all current data alone when a protection copy fails and the user cancels", async () => {
    mockWrite.mockRejectedValueOnce(new Error("ENOSPC"));
    const warning = await finishLoading(await startRestore());
    expect(mockResume).not.toHaveBeenCalled();
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(mockUnlink).toHaveBeenCalledWith(expect.stringMatching(/\.tmp$/));
    expect(warning.content).toContain("backupAndResume.copyRisk");
    warning.onCancel();
    warning.extraActions[0].onPress();
    jest.runOnlyPendingTimers();
    expect(mockDialog).toHaveBeenCalledTimes(3);
});

it("retries the protection copy before restoring and blocks duplicate actions", async () => {
    mockMove.mockRejectedValueOnce(new Error("permission denied"));
    const warning = await finishLoading(await startRestore());
    expect(mockResume).not.toHaveBeenCalled();
    expect(warning.okText).toEqual("backupAndResume.retryCopy");
    warning.onOk();
    warning.onOk();
    warning.extraActions[0].onPress();
    jest.runOnlyPendingTimers();
    await finishLoading(lastDialog("LoadingDialog"));
    expect(mockWrite).toHaveBeenCalledTimes(2);
    expect(mockMove).toHaveBeenCalledTimes(2);
    expect(mockDialog).toHaveBeenCalledTimes(5);
    expect(mockResume).toHaveBeenCalledTimes(1);
    expect(mockSuccess).toHaveBeenCalledWith("toast.resumeSuccess");
});

it("requires fresh consent after a failed retry and clearly reports a skipped copy", async () => {
    mockWrite.mockRejectedValueOnce(new Error("ENOSPC")).mockRejectedValueOnce(new Error("still full"));
    const warning = await finishLoading(await startRestore());
    warning.onOk();
    jest.runOnlyPendingTimers();
    const second = await finishLoading(lastDialog("LoadingDialog"));
    expect(mockResume).not.toHaveBeenCalled();
    expect(second.extraActions[0].title).toBe("backupAndResume.skipCopy");
    second.extraActions[0].onPress();
    second.extraActions[0].onPress();
    jest.runOnlyPendingTimers();
    const report = await finishLoading(lastDialog("LoadingDialog"));
    expect(mockResume).toHaveBeenCalledTimes(1);
    expect(mockWrite).toHaveBeenCalledTimes(2);
    expect(mockSuccess).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalledWith("backupAndResume.resumedWithoutCopy");
    expect(report.content).toContain("still full");
});

it("does not proceed when the loading dialog is superseded during the copy", async () => {
    const loading = await startRestore();
    const controller = new AbortController();
    mockWrite.mockImplementationOnce(async () => controller.abort());
    await loading.task(controller.signal);
    expect(mockResume).not.toHaveBeenCalled();
});

it("consumes the home picker request once, offers preview only, and explains append-only risk", async () => {
    mockOriginalRequest = true;
    mockPreview.mockReturnValueOnce({
        ...mockPreview({}),
        upstream: { missingPlatforms: [], missingSourceSongs: 0, localOnly: 0, duplicates: 0, invalid: 0, otherSections: 0 },
    });
    await act(async () => {
        tree.update(<BackupSetting />);
    });
    await act(async () => {
        tree.update(<BackupSetting />);
    });
    expect(mockPicker).toHaveBeenCalledTimes(1);
    expect(mockSetParams).toHaveBeenCalledWith({ initialOriginalImport: undefined });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockResume).not.toHaveBeenCalled();
    const preview = lastDialog("SimpleDialog");
    expect(preview.content).toContain("backupAndResume.upstreamPreview");
    mockWrite.mockRejectedValueOnce(new Error("read only"));
    preview.onOk();
    jest.runOnlyPendingTimers();
    const warning = await finishLoading(lastDialog("LoadingDialog"));
    expect(warning.content).toContain("backupAndResume.copyRiskAppend");
    expect(mockResume).not.toHaveBeenCalled();
    warning.onDismiss();
    jest.runOnlyPendingTimers();
    expect(mockDialog).toHaveBeenCalledTimes(3);
});
