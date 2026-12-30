/**
 * 全局持久化的状态
 */

import getOrCreateMMKV from "@/utils/getOrCreateMMKV";
import { useEffect, useState } from "react";
import { checkpointStoreId, isCheckpointKey } from "./keyValueStore/playbackCheckpoint";
import { safeParse } from "./jsonUtil";

// Internal Method
const getStore = (key: string) => {
    return getOrCreateMMKV(isCheckpointKey(key) ? checkpointStoreId : "App.PersistStatus");
};

const pendingFlushes = new Set<ReturnType<typeof getStore>>();

interface IPersistStatus {
    /** 当前的音乐 */
    "music.musicItem": IMusic.IMusicItem;
    /** 进度 */
    "music.progress": number;
    /** 最近一次保存进度的时间 */
    "music.progressSavedAt": number;
    /** 模式 */
    "music.repeatMode": string;
    /** 列表 */
    "music.playList": IMusic.IMusicItem[];
    /** 稍后播放队列 */
    "music.playLaterQueue": IMusic.IMusicItem[];
    /** 原来源播放失败时换过去能播的来源，键是原来那首歌的 getMediaUniqueKey */
    "music.alternateSources": Record<string, { item: IMusic.IMusicItem; savedAt: number }>;
    /** 速度 */
    "music.rate": number;
    /** 音质 */
    "music.quality": IMusic.IQualityKey;
    /** app */
    "app.skipVersion": string;
    /** 开屏弹窗 */
    /** 语言设置 */
    "app.language": string;
    /** 上次更新插件的时间 */
    "app.pluginUpdateTime": number;
    /** 上次尝试 WebDAV 自动备份的时间 */
    "backup.webdavAutoBackupLastAttemptAt": number;
    /** 上次 WebDAV 自动备份成功的时间 */
    "backup.webdavAutoBackupLastSuccessAt": number;
    /** 上次 WebDAV 自动备份失败的时间 */
    "backup.webdavAutoBackupLastFailedAt": number;
    /** 上次 WebDAV 自动备份失败的原因 */
    "backup.webdavAutoBackupLastError": string;
    /** 上次 WebDAV 自动备份被跳过的时间 */
    "backup.webdavAutoBackupLastSkippedAt": number;
    /** 上次 WebDAV 自动备份被跳过的原因 */
    "backup.webdavAutoBackupLastSkipReason": "wifiOnly";
    /** 缓存的定时关闭自定义时间（分钟） */
    "app.scheduleCloseTime": number;
    /** 歌词-是否启用翻译 */
    "lyric.showTranslation": boolean;
    /** 歌词-是否启用音译 */
    "lyric.showRomanization": boolean;
    /** 歌词-详情页字体大小 */
    "lyric.detailFontSize": number;
    /** 歌词-详情页对齐方式 */
    "lyric.detailAlign": "left" | "center" | "right";
    /** 歌词-详情页 AMLL-lite 模式 */
    "lyric.detailAmlLiteMode": boolean;
}

function set<K extends keyof IPersistStatus>(
    key: K,
    value: IPersistStatus[K] | undefined,
    flushAfterTurn = false,
) {
    const store = getStore(key);
    if (value === undefined) {
        store.delete(key);
    } else {
        store.set(key, JSON.stringify(value));
    }
    // Song identity and its position can be set in either order in the same turn.
    if (flushAfterTurn && !pendingFlushes.has(store)) {
        pendingFlushes.add(store);
        queueMicrotask(() => {
            pendingFlushes.delete(store);
            store.flush();
        });
    }
}

function get<K extends keyof IPersistStatus>(key: K): IPersistStatus[K] | null {
    const store = getStore(key);
    const raw = store.getString(key);
    if (raw) {
        return safeParse(raw) as IPersistStatus[K];
    }
    return null;
}

function useValue<K extends keyof IPersistStatus>(
    key: K,
    defaultValue?: IPersistStatus[K],
): IPersistStatus[K] | null {
    const [state, setState] = useState<IPersistStatus[K] | null>(
        get(key) ?? defaultValue ?? null,
    );

    useEffect(() => {
        const store = getStore(key);
        const sub = store.addOnValueChangedListener(changedKey => {
            if (key === changedKey) {
                setState(get(key));
            }
        });

        return () => {
            sub.remove();
        };
    }, [key]);

    return state;
}

const PersistStatus = {
    get,
    set,
    useValue,
};

export default PersistStatus;
