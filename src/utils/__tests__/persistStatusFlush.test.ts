import PersistStatus from "../persistStatus";

const mockCheckpoint = { set: jest.fn(), flush: jest.fn(), delete: jest.fn() };
const mockSettings = { set: jest.fn(), flush: jest.fn() };
jest.mock("@/utils/getOrCreateMMKV", () => ({
    __esModule: true,
    default: (name: string) => name === "App.PlaybackCheckpoint" ? mockCheckpoint : mockSettings,
}));

it("flushes the latest checkpoint once per turn independently of settings", async () => {
    PersistStatus.set("music.progress", 12, true);
    PersistStatus.set("music.progress", 15, true);
    PersistStatus.set("music.progressSavedAt", 25, true);
    PersistStatus.set("lyric.showRomanization", true, true);
    expect(mockCheckpoint.set).toHaveBeenNthCalledWith(2, "music.progress", "15");
    expect(mockCheckpoint.set).toHaveBeenLastCalledWith("music.progressSavedAt", "25");
    expect(mockCheckpoint.flush).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(mockCheckpoint.flush).toHaveBeenCalledTimes(1);
    expect(mockSettings.flush).toHaveBeenCalledTimes(1);
    PersistStatus.set("music.progress", undefined, true);
    await Promise.resolve();
    expect(mockCheckpoint.delete).toHaveBeenCalledWith("music.progress");
    expect(mockCheckpoint.flush).toHaveBeenCalledTimes(2);
});
