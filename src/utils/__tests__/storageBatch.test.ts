import AsyncStorage from "@react-native-async-storage/async-storage";

import { getMultiStorage } from "../storage";

jest.mock("@react-native-async-storage/async-storage", () => ({
    multiGet: jest.fn(),
}));

test("batch reads preserve requested order and isolate damaged and missing values", async () => {
    jest.mocked(AsyncStorage.multiGet).mockResolvedValueOnce([
        ["hidden", "not-json"],
        ["folders", JSON.stringify(["Rock"])],
        ["sheet", JSON.stringify([{ id: "a" }])],
    ]);
    await expect(getMultiStorage(["sheet", "hidden", "missing", "folders"]))
        .resolves.toEqual([[{ id: "a" }], null, null, ["Rock"]]);
    expect(AsyncStorage.multiGet).toHaveBeenCalledTimes(1);
});
