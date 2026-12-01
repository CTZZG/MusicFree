import getOrCreateMMKV, { prepareKeyValueStore } from "@/utils/getOrCreateMMKV.ts";
import { sheetStoreMerge } from "@/utils/keyValueStore/legacyMerge";
import { InteractionManager } from "react-native";
import { SortType } from "@/constants/commonConst.ts";
import { StoreReadError } from "@/utils/keyValueStore/readError";
import { safeParse } from "@/utils/jsonUtil";

/**
 * 确保某个歌单 store 已从磁盘载入，并且旧 MMKV 里的数据已经搬过来。
 *
 * 键值存储改为文件支撑后，读取不再像 MMKV 那样构造即可用（mmap 是同步的）。
 * 歌单 store 是按 id 动态创建的，不在启动预载列表里，因此**首次**读取前必须
 * 显式载入——否则会读到空表，表现为歌单凭空消失。从 MMKV 时代升级上来的
 * 用户，歌单还在旧 MMKV 里，这里一并迁移，和升级后新存储里已有的合并。
 */
export async function ensureSheetStorageReady(key: string) {
    await prepareKeyValueStore(`LocalSheet.${key}`, sheetStoreMerge(key));
}

function getStorageData(key: string) {
    const mmkv = getOrCreateMMKV(`LocalSheet.${key}`);

    const raw = mmkv.getString("data");
    if (raw === undefined && !mmkv.contains("data")) return null;
    const value = safeParse(raw);
    if (!Array.isArray(value)) throw new StoreReadError(`LocalSheet.${key}`, "invalid-sheet-data");
    return value;
}

async function setStorageData(key: string, value: any, durable = false) {
    const mmkv = getOrCreateMMKV(`LocalSheet.${key}`);
    const raw = JSON.stringify(value);
    let previous: string | undefined;
    await InteractionManager.runAfterInteractions(() => {
        previous = mmkv.getString("data");
        mmkv.set("data", raw);
    });
    if (durable && !await mmkv.flush()) {
        // Do not let a queued retry publish an index change reported as failed.
        if (mmkv.getString("data") === raw) {
            if (previous === undefined) mmkv.delete("data");
            else mmkv.set("data", previous);
        }
        throw new Error("Could not save playlist data");
    }
}

function removeStorageData(key: string) {
    const mmkv = getOrCreateMMKV(`LocalSheet.${key}`);
    mmkv.clearAll();
}

/**
 * 存储歌单的基本信息
 * @param sheets 歌单数据
 */
async function setSheets(sheets: IMusic.IMusicSheetItemBase[]) {
    return await setStorageData("music-sheets", sheets, true);
}

/**
 * 获取歌单的基本信息
 */
function getSheets(): IMusic.IMusicSheetItemBase[] | null {
    return getStorageData("music-sheets");
}

/**
 * 存储歌单的基本信息
 * @param sheets 歌单数据
 */
async function setStarredSheets(sheets: IMusic.IMusicSheetItemBase[]) {
    return await setStorageData("starred-sheets", sheets);
}

/**
 * 获取歌单的基本信息
 */
function getStarredSheets(): IMusic.IMusicSheetItem[] | null {
    return getStorageData("starred-sheets");
}

/**
 * 存储歌单内的歌曲
 * @param sheetId 歌单id
 * @param musicList 歌曲列表
 */
async function setMusicList(sheetId: string, musicList: IMusic.IMusicItem[], durable = false) {
    return await setStorageData(sheetId, musicList, durable);
}

/**
 * 获取歌单内的歌曲
 * @param sheetId 歌单id
 * @returns 歌曲列表
 */
function getMusicList(sheetId: string): IMusic.IMusicItem[] | null {
    return getStorageData(sheetId);
}

/**
 * 清空歌单内的歌曲/其他信息
 * @param sheetId
 */
function removeMusicList(sheetId: string) {
    return removeStorageData(sheetId);
}

interface IMusicSheetMeta extends Record<string, string> {
    sort: SortType;
}

function setSheetMeta<K extends keyof IMusicSheetMeta>(
    sheetId: string,
    key: K,
    value: IMusicSheetMeta[K],
) {
    const mmkv = getOrCreateMMKV(`LocalSheet.${sheetId}`);
    mmkv.set("meta." + key, value);
}

function getSheetMeta<K extends keyof IMusicSheetMeta>(
    sheetId: string,
    key: K,
): IMusicSheetMeta[K] | null {
    const mmkv = getOrCreateMMKV(`LocalSheet.${sheetId}`);
    return mmkv.getString("meta." + key) || null;
}

/**
 * 载入歌单索引所需的两个固定 store。必须在 getSheets/getStarredSheets 之前
 * 调用——它们是同步读，而文件存储需要先异步读盘。
 */
async function hydrateSheetIndex() {
    await Promise.all([
        ensureSheetStorageReady("music-sheets"),
        ensureSheetStorageReady("starred-sheets"),
    ]);
}

/** 载入某个歌单自己的曲目列表与元数据 store。 */
async function hydrateSheet(sheetId: string) {
    await ensureSheetStorageReady(sheetId);
}

const storage = {
    hydrateSheetIndex,
    hydrateSheet,
    setSheets,
    getSheets,
    setMusicList,
    getMusicList,
    removeMusicList,
    setSheetMeta,
    getSheetMeta,
    setStarredSheets,
    getStarredSheets,
};

export default storage;
