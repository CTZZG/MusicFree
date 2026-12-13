/**
 * 歌单管理
 */
import { ResumeMode, SortType, localPluginPlatform } from "@/constants/commonConst.ts";
import { IAppConfig } from "@/types/core/config";
import { IInjectable } from "@/types/infra";
import { isSameMediaItem } from "@/utils/mediaUtils";
import EventEmitter from "eventemitter3";
import { Immer } from "immer";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useRef, useState } from "react";
import migrate, { migrateV2 } from "./migrate.ts";
import SortedMusicList from "./sortedMusicList.ts";
import storage from "./storage.ts";
import { StoreReadError } from "@/utils/keyValueStore/readError";

const produce = new Immer({
    autoFreeze: false,
}).produce;

const _defaultSheet: IMusic.IMusicSheetItemBase = {
    id: "favorite",
    platform: localPluginPlatform,
    coverImg: undefined,
    title: "我喜欢",
    worksNum: 0,
};

const musicSheetsBaseAtom = atom<IMusic.IMusicSheetItemBase[]>([]);

const starredMusicSheetsAtom = atom<IMusic.IMusicSheetItem[]>([]);

// key: sheetId, value: musicList
const musicListMap = new Map<string, SortedMusicList>();

function isValidMusicItem(
    musicItem: Partial<IMusic.IMusicItem> | null | undefined,
): musicItem is IMusic.IMusicItem {
    return (
        musicItem !== null &&
        musicItem !== undefined &&
        musicItem.id !== null &&
        musicItem.id !== undefined &&
        musicItem.platform !== null &&
        musicItem.platform !== undefined
    );
}

function normalizeResumeMusicList(
    musicList: unknown,
): IMusic.IMusicItem[] {
    if (!Array.isArray(musicList)) {
        return [];
    }
    return musicList.filter(isValidMusicItem).map(item => ({
        ...item,
        id: `${item.id}`,
        platform: `${item.platform}`,
    }));
}

/** Restore historical ordering without treating imported songs as new additions. */
function restoreMusicMetadata(musicList: IMusic.IMusicItem[], sortType: SortType) {
    return musicList.map((item, index) => ({
        ...item,
        $timestamp: typeof item.$timestamp === "number" &&
            Number.isFinite(item.$timestamp) && item.$timestamp >= 0 ? item.$timestamp : 0,
        $sortIndex: typeof item.$sortIndex === "number" &&
            Number.isFinite(item.$sortIndex) && item.$sortIndex >= 0 ? item.$sortIndex
            : sortType === SortType.Newest ? musicList.length - index : index,
    }));
}

function normalizeResumeSheet(
    sheet: Partial<IMusic.IMusicSheetItem> | null | undefined,
): IMusic.IMusicSheetItem | null {
    if (!sheet || typeof sheet !== "object" || Array.isArray(sheet)) {
        return null;
    }
    return {
        ...sheet,
        id: sheet.id ? `${sheet.id}` : nanoid(),
        platform: sheet.platform ? `${sheet.platform}` : localPluginPlatform,
        title: typeof sheet.title === "string" ? sheet.title : "",
        musicList: normalizeResumeMusicList(sheet.musicList),
    };
}


export interface SheetRestoreResult {
    idMap: Record<string, string>;
    successCount: number;
    failedCount: number;
    skippedCount: number;
    failureReasons: string[];
}

/** Metadata only: membership, generated IDs and counters stay owned by MusicSheet.
 * Merge restores fill missing metadata; they preserve the destination's customization.
 * Local artwork paths remain references, not embedded image files.
 */
function restoreSheetMetadata(source: IMusic.IMusicSheetItem, current?: IMusic.IMusicSheetItemBase) {
    const result: Partial<IMusic.IMusicSheetItemBase> = {};
    for (const key of ["coverImg", "artwork", "artist", "description"] as const) {
        const value = current?.[key] || source[key];
        if (typeof value === "string" && value.length) result[key] = value;
    }
    if (typeof source.createAt === "number" && Number.isFinite(source.createAt) &&
        source.createAt >= 0 && !current?.createAt) result.createAt = source.createAt;
    if (!current && typeof source.$upstreamPlaylistId === "string") {
        result.$upstreamPlaylistId = source.$upstreamPlaylistId;
    }
    return result;
}

const ee = new EventEmitter<{
    UpdateMusicList: (updateInfo: {
        sheetId: string;
        updateType: "length" | "resort" | "content"; // 更新类型
    }) => void;
    UpdateSheetBasic: (data: {
        sheetId: string;
    }) => void;
}>();

class MusicSheetClazz implements IInjectable {
    private appConfig!: IAppConfig;

    private indexWrites: Promise<unknown> = Promise.resolve();
    private unavailable = new Set<string>();
    private initialized = false;

    private writeIndex<T>(work: () => Promise<T>): Promise<T> {
        const next = this.indexWrites.then(work);
        this.indexWrites = next.catch(() => undefined);
        return next;
    }

    isUnavailable(sheetId: string) {
        return this.unavailable.has(sheetId);
    }

    subscribeFavorite(callback: () => void) {
        const onChange = ({ sheetId }: { sheetId: string }) => {
            if (sheetId === "favorite") callback();
        };
        ee.on("UpdateMusicList", onChange);
        return () => ee.off("UpdateMusicList", onChange);
    }

    get importReferencesReady() {
        return this.initialized && this.unavailable.size === 0;
    }

    *savedSongs() {
        for (const sheet of this.getSheets()) {
            yield* musicListMap.get(sheet.id)?.musicList ?? [];
        }
    }

    private requireAvailable(id: string) {
        if (this.unavailable.has(id)) throw new StoreReadError(`LocalSheet.${id}`, "unavailable-sheet");
    }

    defaultSheet: IMusic.IMusicSheetItemBase = _defaultSheet;

    injectDependencies(appConfigService: IAppConfig): void {
        this.appConfig = appConfigService;
    }


    async setup() {
        this.initialized = false;
        // 升级逻辑 - 从 AsyncStorage 升级到 MMKV
        await migrate();
        // 歌单 store 是按 id 动态创建的，不在启动预载列表里。文件存储的读取
        // 需要先异步读盘（不像 MMKV 那样 mmap 即可用），漏掉这一步会读到空表，
        // 表现为歌单凭空消失。
        await storage.hydrateSheetIndex();
        const saved = storage.getSheets();
        if (saved != null && (!Array.isArray(saved) || saved.some(sheet => !sheet || typeof sheet.id !== "string" || !sheet.id))) {
            throw new StoreReadError("LocalSheet.music-sheets", "invalid-sheet-index");
        }
        const indexed = saved ?? [];
        const favorite = indexed.find(sheet => sheet.id === _defaultSheet.id);
        const sheets = [favorite ?? { ..._defaultSheet }, ...indexed.filter(sheet => sheet.id !== _defaultSheet.id)];
        const loaded = await Promise.all(sheets.map(async sheet => {
            try {
                await storage.hydrateSheet(sheet.id);
                let songs = storage.getMusicList(sheet.id);
                // A missing index can coexist with an intact favorite from an earlier install.
                if (songs == null && !favorite && sheet.id === _defaultSheet.id) {
                    songs = [];
                    await storage.setMusicList(sheet.id, songs, true);
                }
                if (!Array.isArray(songs) || !songs.every(isValidMusicItem)) {
                    throw new StoreReadError(`LocalSheet.${sheet.id}`, "invalid-sheet-contents");
                }
                await migrateV2.migrate(sheet.id, songs);
                sheet.worksNum = songs.length;
                return new SortedMusicList(songs, storage.getSheetMeta(sheet.id, "sort") as SortType, true);
            } catch (error) {
                if (!(error instanceof StoreReadError)) throw error;
                console.warn("歌单暂时不可读取", sheet.id, error.reason);
                return null;
            }
        }));
        if (indexed[0]?.id !== _defaultSheet.id) await storage.setSheets(sheets);
        this.unavailable.clear();
        musicListMap.clear();
        sheets.forEach((sheet, index) => {
            const list = loaded[index];
            if (list) musicListMap.set(sheet.id, list);
            else this.unavailable.add(sheet.id);
        });
        if (!this.unavailable.size) migrateV2.done();
        getDefaultStore().set(musicSheetsBaseAtom, sheets);
        getDefaultStore().set(starredMusicSheetsAtom, storage.getStarredSheets() ?? []);
        this.initialized = true;
        for (const sheet of sheets) ee.emit("UpdateMusicList", { sheetId: sheet.id, updateType: "length" });
    }

    // 获取音乐
    getSortedMusicListBySheetId(sheetId: string) {
        let musicList: SortedMusicList;
        if (!musicListMap.has(sheetId)) {
            musicList = new SortedMusicList([], SortType.None, true);
            musicListMap.set(sheetId, musicList);
        } else {
            musicList = musicListMap.get(sheetId)!;
        }

        return musicList;
    }

    /**
     * 更新基本信息
     * @param sheetId 歌单ID
     * @param data 歌单数据
     */
    async updateMusicSheetBase(
        sheetId: string,
        data: Partial<IMusic.IMusicSheetItemBase> | ((sheet: IMusic.IMusicSheetItemBase) => Partial<IMusic.IMusicSheetItemBase>),
    ) {
        return this.writeIndex(async () => {
            const musicSheets = getDefaultStore().get(musicSheetsBaseAtom);
            const targetSheetIndex = musicSheets.findIndex(it => it.id === sheetId);

            if (targetSheetIndex === -1) {
                return;
            }

            const newMusicSheets = produce(musicSheets, draft => {
                draft[targetSheetIndex] = {
                    ...draft[targetSheetIndex],
                    ...(typeof data === "function" ? data(musicSheets[targetSheetIndex]) : data),
                    id: sheetId,
                };
                return draft;
            });
            await storage.setSheets(newMusicSheets);
            getDefaultStore().set(musicSheetsBaseAtom, newMusicSheets);
            ee.emit("UpdateSheetBasic", {
                sheetId,
            });
        });
    }

    getSheets() {
        return getDefaultStore().get(musicSheetsBaseAtom);
    }

    // 只有排序器会用到，不应该在其他地方调用
    async setSortedSheets(sheets: IMusic.IMusicSheetItemBase[], originalIds = this.getSheets().map(sheet => sheet.id)) {
        return this.writeIndex(async () => {
            const previousSheets = getDefaultStore().get(musicSheetsBaseAtom);
            const byId = new Map(previousSheets.map(sheet => [sheet.id, sheet]));
            const newSheets = sheets.flatMap(sheet => byId.get(sheet.id) ?? []);
            const original = new Set(originalIds);
            newSheets.push(...previousSheets.filter(sheet => sheet.id !== _defaultSheet.id && !original.has(sheet.id)));
            // 检查是否有默认歌单
            const defaultSheetIndex = newSheets.findIndex(it => it.id === _defaultSheet.id);
            if (defaultSheetIndex === -1) {
                const defaultSheet = this.getSheets().find(it => it.id === _defaultSheet.id);
                newSheets.unshift({
                    ...(defaultSheet || _defaultSheet),
                });
            } else {
                // 确保默认歌单在第一位
                const defaultSheet = newSheets.splice(defaultSheetIndex, 1)[0];
                newSheets.unshift(defaultSheet);
            }

            const existingSheetIds = new Set(newSheets.map(it => it.id));
            const removedSheetIds = previousSheets
                .map(it => it.id)
                .filter(sheetId => !existingSheetIds.has(sheetId));

            // 索引是权威数据。只有新索引成功落盘后，才提交内存状态并清理孤立数据。
            await storage.setSheets(newSheets);
            getDefaultStore().set(musicSheetsBaseAtom, newSheets);
            for (const sheetId of removedSheetIds) {
                this.unavailable.delete(sheetId);
                musicListMap.delete(sheetId);
                storage.removeMusicList(sheetId);
            }
        });
    }


    /**
     * 新建歌单
     * @param title 歌单名称
     */
    async addSheet(title: string) {
        return this.writeIndex(async () => {
            const newId = nanoid();
            const musicSheets = getDefaultStore().get(musicSheetsBaseAtom);

            const newSheets: IMusic.IMusicSheetItemBase[] = [
                musicSheets[0],
                {
                    title,
                    platform: localPluginPlatform,
                    id: newId,
                    coverImg: undefined,
                    worksNum: 0,
                    createAt: Date.now(),
                },
                ...musicSheets.slice(1),
            ];
            // 写入存储
            await storage.setMusicList(newId, [], true);
            await storage.setSheets(newSheets);

            // 更新状态
            getDefaultStore().set(musicSheetsBaseAtom, newSheets);
            let defaultSortType = this.appConfig.getConfig("basic.musicOrderInLocalSheet");
            if (
                defaultSortType &&
                [
                    SortType.Newest,
                    SortType.Artist,
                    SortType.Album,
                    SortType.Oldest,
                    SortType.Title,
                ].includes(defaultSortType)
            ) {
                storage.setSheetMeta(newId, "sort", defaultSortType);
            } else {
                defaultSortType = SortType.None;
            }
            musicListMap.set(newId, new SortedMusicList([], defaultSortType, true));
            return newId;
        });
    }


    backupSheets() {
        for (const id of this.unavailable) this.requireAvailable(id);
        const allSheets = getDefaultStore().get(musicSheetsBaseAtom);
        return allSheets.map(it => ({
            ...it,
            musicList: musicListMap.get(it.id)?.musicList || [],
            $backupSortType: storage.getSheetMeta(it.id, "sort") ?? SortType.None,
        })) as IMusic.IMusicSheetItem[];
    }


    /** Import only portable tracks. Publish membership after both durable writes have succeeded. */
    private importUpstreamSheet(sheet: IMusic.IMusicSheetItem) {
        return this.writeIndex(async () => {
            const sheets = this.getSheets();
            const current = sheet.id === _defaultSheet.id ? sheets.find(it => it.id === _defaultSheet.id)
                : sheets.find(it => it.$upstreamPlaylistId === sheet.id);
            const id = current?.id ?? nanoid();
            this.requireAvailable(id);
            const existing = current ? this.getSortedMusicListBySheetId(id) : undefined;
            const sort = current ? storage.getSheetMeta(id, "sort") ?? SortType.None : sheet.$backupSortType ?? SortType.None;
            const staged = new SortedMusicList(existing?.musicList ?? [], sort, true);
            const additions = restoreMusicMetadata(sheet.musicList, sort);
            const added = staged.add(additions);
            if (current && !added && current.worksNum === staged.length) return { id, skipped: true };

            const entry: IMusic.IMusicSheetItemBase = {
                ...(current ?? {
                    id, platform: localPluginPlatform, title: sheet.title, createAt: Date.now(),
                    $upstreamPlaylistId: sheet.id,
                }),
                ...restoreSheetMetadata(sheet, current),
                coverImg: current?.coverImg || staged.firstMusic?.artwork,
                worksNum: staged.length,
            };
            // An existing sheet's contents are authoritative across a restart. Replaying the
            // source is safe even if the index write fails after membership reached disk.
            try {
                if (!current) storage.setSheetMeta(id, "sort", sort);
                if (!current || added) await storage.setMusicList(id, staged.musicList, true);
                const next = current ? sheets.map(it => it.id === id ? entry : it)
                    : [sheets[0], entry, ...sheets.slice(1)];
                await storage.setSheets(next);
                if (existing) existing.add(additions);
                else musicListMap.set(id, staged);
                getDefaultStore().set(musicSheetsBaseAtom, next);
            } catch (error) {
                if (!current) storage.removeMusicList(id);
                throw error;
            }
            ee.emit("UpdateSheetBasic", { sheetId: id });
            ee.emit("UpdateMusicList", { sheetId: id, updateType: "length" });
            return { id, skipped: false };
        });
    }

    async resumeSheets(
        sheets: IMusic.IMusicSheetItem[] | undefined,
        resumeMode: ResumeMode,
        fromUpstream = false,
    ): Promise<SheetRestoreResult> {
        const input = Array.isArray(sheets) ? sheets : [];
        const normalized = input.map(normalizeResumeSheet)
            .filter((it): it is IMusic.IMusicSheetItem => !!it);
        const result: SheetRestoreResult = {
            idMap: Object.create(null), successCount: 0, failedCount: 0,
            skippedCount: input.length - normalized.length, failureReasons: [],
        };
        const byTitle = new Map(this.getSheets().map(sheet => [sheet.title || "", sheet.id]));
        // Preserve the existing reverse-create order and all three restore modes.
        for (const sheet of [...normalized].reverse()) {
            try {
                if (fromUpstream) {
                    const imported = await this.importUpstreamSheet(sheet);
                    result.idMap[sheet.id] = imported.id;
                    if (imported.skipped) result.skippedCount++;
                    else result.successCount++;
                    continue;
                }
                const isFavorite = resumeMode !== ResumeMode.Append && sheet.id === _defaultSheet.id;
                const existingId = isFavorite ? _defaultSheet.id
                    : resumeMode === ResumeMode.Overwrite ? byTitle.get(sheet.title || "") : undefined;
                const id = existingId ?? await this.addSheet(sheet.title || "");
                const current = existingId ? this.getSheets().find(item => item.id === id) : undefined;
                // Select the incoming sort before insertion; the destination's
                // default sort must not reorder a manually ordered backup first.
                if (!existingId && [SortType.None, SortType.Newest, SortType.Oldest,
                    SortType.Artist, SortType.Album, SortType.Title].includes(sheet.$backupSortType)) {
                    await this.setSortType(id, sheet.$backupSortType);
                }
                const sortType = storage.getSheetMeta(id, "sort") as SortType;
                await this.addMusicWithMetadata(id, restoreMusicMetadata(sheet.musicList, sortType));
                const metadata = restoreSheetMetadata(sheet, current);
                if (Object.keys(metadata).length) await this.updateMusicSheetBase(id, metadata);
                result.idMap[sheet.id] = id;
                byTitle.set(sheet.title || "", id);
                result.successCount++;
            } catch (error) {
                result.failedCount++;
                result.failureReasons.push(`${sheet.title || sheet.id}: ${String((error as Error)?.message ?? error)}`);
            }
        }
        return result;
    }


    /**
     * 删除歌单
     * @param sheetId 歌单id
     */
    async removeSheet(sheetId: string) {
        return this.writeIndex(async () => {
            // 只能删除非默认歌单
            if (sheetId === _defaultSheet.id) {
                return;
            }
            const musicSheets = getDefaultStore().get(musicSheetsBaseAtom);

            // 删除后的歌单
            const newSheets = musicSheets.filter(item => item.id !== sheetId);

            // 索引是权威数据。只有新索引成功落盘后，才清理歌单内容，
            // 避免写入失败或进程退出时留下“索引仍在、歌曲已丢”的半提交状态。
            await storage.setSheets(newSheets);
            storage.removeMusicList(sheetId);

            // 修改状态
            getDefaultStore().set(musicSheetsBaseAtom, newSheets);
            this.unavailable.delete(sheetId);
            musicListMap.delete(sheetId);
        });
    }

    /**
     * 向歌单内添加音乐
     * @param sheetId 歌单id
     * @param musicItem 音乐
     */
    async addMusic(
        sheetId: string,
        musicItem: IMusic.IMusicItem | Array<IMusic.IMusicItem>,
    ) {
        const now = Date.now();
        if (!Array.isArray(musicItem)) {
            musicItem = [musicItem];
        }
        const taggedMusicItems = musicItem.map((it, index) => ({
            ...it,
            $timestamp: now,
            $sortIndex: musicItem.length - index,
        }));
        await this.addMusicWithMetadata(sheetId, taggedMusicItems);
    }

    private async addMusicWithMetadata(sheetId: string, taggedMusicItems: IMusic.IMusicItem[]) {
        this.requireAvailable(sheetId);
        const musicList = this.getSortedMusicListBySheetId(sheetId);

        if (!musicList.add(taggedMusicItems)) return;

        await this.updateSongCountAndCover(sheetId, musicList);
        await storage.setMusicList(sheetId, musicList.musicList);
        ee.emit("UpdateMusicList", {
            sheetId,
            updateType: "length",
        });
    }


    private async updateSongCountAndCover(sheetId: string, songs: SortedMusicList) {
        await this.updateMusicSheetBase(sheetId, sheet => ({
            worksNum: songs.length,
            ...(sheet.coverImg?.startsWith("file://") ? {} : { coverImg: songs.at(0)?.artwork }),
        }));
    }

    async removeMusicByIndex(sheetId: string, indices: number | number[]) {
        if (!Array.isArray(indices)) {
            indices = [indices];
        }

        this.requireAvailable(sheetId);
        const musicList = this.getSortedMusicListBySheetId(sheetId);

        musicList.removeByIndex(indices);

        await this.updateSongCountAndCover(sheetId, musicList);
        await storage.setMusicList(sheetId, musicList.musicList);
        ee.emit("UpdateMusicList", {
            sheetId,
            updateType: "length",
        });
    }


    async removeMusic(
        sheetId: string,
        musicItems: IMusic.IMusicItem | IMusic.IMusicItem[],
    ) {
        if (!Array.isArray(musicItems)) {
            musicItems = [musicItems];
        }

        this.requireAvailable(sheetId);
        const musicList = this.getSortedMusicListBySheetId(sheetId);
        musicList.remove(musicItems);

        await this.updateSongCountAndCover(sheetId, musicList);
        await storage.setMusicList(sheetId, musicList.musicList);
        ee.emit("UpdateMusicList", {
            sheetId,
            updateType: "length",
        });
    }

    async updateMusicItemReferences(
        musicItem: IMusic.IMusicItem,
        updater: (item: IMusic.IMusicItem) => IMusic.IMusicItem,
    ) {
        let updatedCount = 0;
        const allSheets = getDefaultStore().get(musicSheetsBaseAtom);

        for (const sheet of allSheets) {
            const musicList = musicListMap.get(sheet.id);
            if (!musicList) {
                continue;
            }

            const sheetUpdatedCount = musicList.update(musicItem, updater);
            if (!sheetUpdatedCount) {
                continue;
            }

            updatedCount += sheetUpdatedCount;
            await storage.setMusicList(sheet.id, musicList.musicList);
            ee.emit("UpdateMusicList", {
                sheetId: sheet.id,
                updateType: "content",
            });
        }

        return updatedCount;
    }


    async setSortType(sheetId: string, sortType: SortType) {
        this.requireAvailable(sheetId);
        const musicList = this.getSortedMusicListBySheetId(sheetId);
        musicList.setSortType(sortType);

        // update
        await storage.setMusicList(sheetId, musicList.musicList);
        storage.setSheetMeta(sheetId, "sort", sortType);
        ee.emit("UpdateMusicList", {
            sheetId,
            updateType: "resort",
        });
    }

    async manualSort(
        sheetId: string,
        musicListAfterSort: IMusic.IMusicItem[],
    ) {
        this.requireAvailable(sheetId);
        const musicList = this.getSortedMusicListBySheetId(sheetId);
        musicList.manualSort(musicListAfterSort);

        // update
        await storage.setMusicList(sheetId, musicList.musicList);
        storage.setSheetMeta(sheetId, "sort", SortType.None);

        ee.emit("UpdateMusicList", {
            sheetId,
            updateType: "resort",
        });
    }

    getSheetMeta = storage.getSheetMeta;



    /*********** 远程歌单的收藏逻辑 ***********/
    async starMusicSheet(musicSheet: IMusic.IMusicSheetItem) {
        const store = getDefaultStore();
        const starredSheets: IMusic.IMusicSheetItem[] = store.get(
            starredMusicSheetsAtom,
        );

        const newVal = [musicSheet, ...starredSheets];

        store.set(starredMusicSheetsAtom, newVal);
        await storage.setStarredSheets(newVal);
    }

    async unstarMusicSheet(musicSheet: IMusic.IMusicSheetItemBase) {
        const store = getDefaultStore();
        const starredSheets: IMusic.IMusicSheetItem[] = store.get(
            starredMusicSheetsAtom,
        );

        const newVal = starredSheets.filter(
            it =>
                !isSameMediaItem(
                    it as ICommon.IMediaBase,
                    musicSheet as ICommon.IMediaBase,
                ),
        );
        store.set(starredMusicSheetsAtom, newVal);
        await storage.setStarredSheets(newVal);
    }

    getStarredSheets() {
        return getDefaultStore().get(starredMusicSheetsAtom);
    }

    async setStarredMusicSheets(sheets: IMusic.IMusicSheetItem[]) {
        await storage.setStarredSheets(sheets);
        getDefaultStore().set(starredMusicSheetsAtom, sheets);
    }

    async resumeStarredMusicSheets(sheets?: IMusic.IMusicSheetItem[]) {
        if (!Array.isArray(sheets) || !sheets.length) {
            return;
        }

        const mergedSheets = [...getDefaultStore().get(starredMusicSheetsAtom)];
        for (let i = sheets.length - 1; i >= 0; i -= 1) {
            const sheet = sheets[i];
            if (
                !mergedSheets.some(it =>
                    isSameMediaItem(
                        it as ICommon.IMediaBase,
                        sheet as ICommon.IMediaBase,
                    ),
                )
            ) {
                mergedSheets.unshift(sheet);
            }
        }
        await this.setStarredMusicSheets(mergedSheets);
    }
}



const MusicSheet = new MusicSheetClazz();
export default MusicSheet;


function useSheetsBase() {
    return useAtomValue(musicSheetsBaseAtom);
}

function useMusicSheetsSnapshot() {
    const sheetsBase = useAtomValue(musicSheetsBaseAtom);
    const [musicListRevision, setMusicListRevision] = useState(0);
    const snapshotCacheRef = useRef<{
        sheetsBase: IMusic.IMusicSheetItemBase[];
        revision: number;
        value: IMusic.IMusicSheetItem[];
    } | null>(null);

    useEffect(() => {
        const onUpdateMusicList = () => {
            setMusicListRevision(revision => revision + 1);
        };
        ee.on("UpdateMusicList", onUpdateMusicList);
        return () => {
            ee.off("UpdateMusicList", onUpdateMusicList);
        };
    }, []);

    if (
        snapshotCacheRef.current?.sheetsBase !== sheetsBase ||
        snapshotCacheRef.current.revision !== musicListRevision
    ) {
        snapshotCacheRef.current = {
            sheetsBase,
            revision: musicListRevision,
            value: sheetsBase.map(sheet => ({
                ...sheet,
                musicList: musicListMap.get(sheet.id)?.musicList ?? [],
            })) as IMusic.IMusicSheetItem[],
        };
    }
    return snapshotCacheRef.current.value;
}

// sheetId should not change
function useSheetItem(sheetId: string) {
    const sheetsBase = useAtomValue(musicSheetsBaseAtom);

    const [sheetItem, setSheetItem] = useState<IMusic.IMusicSheetItem>({
        ...(sheetsBase.find(it => it.id === sheetId) ||
            ({} as IMusic.IMusicSheetItemBase)),
        musicList: musicListMap.get(sheetId)?.musicList || [],
    });

    useEffect(() => {
        setSheetItem({
            ...(getDefaultStore()
                .get(musicSheetsBaseAtom)
                .find(it => it.id === sheetId) ||
                ({} as IMusic.IMusicSheetItemBase)),
            musicList: musicListMap.get(sheetId)?.musicList || [],
        });
        const onUpdateMusicList = ({ sheetId: updatedSheetId }) => {
            if (updatedSheetId !== sheetId) {
                return;
            }
            setSheetItem(prev => ({
                ...prev,
                musicList: musicListMap.get(sheetId)?.musicList || [],
            }));
        };

        const onUpdateSheetBasic = ({ sheetId: updatedSheetId }) => {
            if (updatedSheetId !== sheetId) {
                return;
            }
            setSheetItem(prev => ({
                ...prev,
                ...(getDefaultStore()
                    .get(musicSheetsBaseAtom)
                    .find(it => it.id === sheetId) || {}),
            }));
        };
        ee.on("UpdateMusicList", onUpdateMusicList);
        ee.on("UpdateSheetBasic", onUpdateSheetBasic);

        return () => {
            ee.off("UpdateMusicList", onUpdateMusicList);
            ee.off("UpdateSheetBasic", onUpdateSheetBasic);
        };
    }, [sheetId]);

    return sheetItem;
}

function useFavorite(musicItem: IMusic.IMusicItem | null) {
    const [fav, setFav] = useState(false);

    useEffect(() => {
        const onUpdateMusicList = ({ sheetId: updatedSheetId, updateType }) => {
            if (updatedSheetId !== _defaultSheet.id || updateType === "resort") {
                return;
            }
            setFav(musicListMap.get(_defaultSheet.id)?.has(musicItem) || false);
        };
        ee.on("UpdateMusicList", onUpdateMusicList);

        setFav(musicListMap.get(_defaultSheet.id)?.has(musicItem) || false);
        return () => {
            ee.off("UpdateMusicList", onUpdateMusicList);
        };
    }, [musicItem]);

    return fav;
}

function useSheetIsStarred(
    musicSheet?: IMusic.IMusicSheetItem | null,
) {
    // TODO: 类型有问题
    const musicSheets = useAtomValue(starredMusicSheetsAtom);
    return useMemo(() => {
        if (!musicSheet) {
            return false;
        }
        return (
            musicSheets.findIndex(it =>
                isSameMediaItem(
                    it as ICommon.IMediaBase,
                    musicSheet as ICommon.IMediaBase,
                ),
            ) !== -1
        );
    }, [musicSheet, musicSheets]);
}

function useStarredSheets() {
    return useAtomValue(starredMusicSheetsAtom);
}


export {
    useSheetIsStarred,
    useSheetsBase,
    useMusicSheetsSnapshot,
    useSheetItem,
    useStarredSheets,
    useFavorite,
};
