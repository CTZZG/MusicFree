import { getStorage as oldGetStorage } from "@/utils/storage";
import storage from "@/core/musicSheet/storage.ts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import appMeta from "../../utils/appMeta";

export default async function migrate() {
    const dbUpdated = appMeta.musicSheetVersion > 1;
    if (dbUpdated) {
        return;
    }
    try {
        // 原来的musicSheets
        const musicSheets: IMusic.IMusicSheetItemBase[] = await oldGetStorage(
            "music-sheets",
        );
        if (!musicSheets) {
            appMeta.setMusicSheetVersion(1);
            return;
        }

        const copiedIds: string[] = [];
        for (const sheet of musicSheets) {
            const musicList = await oldGetStorage(sheet.id);
            if (!Array.isArray(musicList)) continue;
            await storage.setMusicList(sheet.id, musicList, true);
            copiedIds.push(sheet.id);
        }
        await storage.setSheets(musicSheets);
        await AsyncStorage.removeItem("music-sheets");
        for (const id of copiedIds) await AsyncStorage.removeItem(id);
        appMeta.setMusicSheetVersion(1);
    } catch (e) {
        console.warn("升级失败", e);
        throw e;
    }
}

export const migrateV2 = {
    async migrate(sheetId: string, musicItems: IMusic.IMusicItem[]) {
        const dbUpdated = appMeta.musicSheetVersion === 2;
        if (dbUpdated) {
            return;
        }
        let dirty = false;
        const now = Date.now();
        musicItems.forEach((it, index) => {
            if (!it.$timestamp || it.$sortIndex === undefined) {
                it.$timestamp = now;
                it.$sortIndex = index;
                dirty = true;
            }
        });
        if (dirty) {
            await storage.setMusicList(sheetId, musicItems, true);
        }
    },
    done() {
        appMeta.setMusicSheetVersion(2);
    },
};
