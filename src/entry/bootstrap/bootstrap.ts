import "react-native-get-random-values";

import { getCurrentDialog, showDialog } from "@/components/dialogs/useDialog.ts";
import { ImgAsset } from "@/constants/assetsConst";
import { emptyFunction, localPluginHash, localAudioExtensions } from "@/constants/commonConst";
import pathConst from "@/constants/pathConst";
import Config from "@/core/appConfig";
import downloader, { DownloadFailReason, DownloaderEvent } from "@/core/downloader";
import i18n from "@/core/i18n";
import LocalMusicSheet from "@/core/localMusicSheet";
import lyricManager from "@/core/lyricManager";
import musicHistory from "@/core/musicHistory";
import MusicSheet from "@/core/musicSheet";
import downloadNotificationManager from "@/core/downloadNotificationManager";
import LxSource from "@/core/lxSource";
import PluginManager from "@/core/pluginManager";
import { bindStartupLinks } from "./startupLinks";
import { HOME_TAB, navigateToHomeTab, navigateToSearch, navigationRef } from "@/core/router";
import Theme from "@/core/theme";
import TrackPlayer from "@/core/trackPlayer";
import { playCurrentMusic } from "@/core/trackPlayer/userPlayAction";
import { TrackPlayerEvents } from "@/constants/trackPlayerConst";
import { getMediaSourceFailureI18nKey } from "@/core/pluginManager/mediaSourceFailure";
import { maybeRunAutoWebdavBackup } from "@/core/webdavBackup";
import { errorLog, trace } from "@/utils/log";
import PersistStatus from "@/utils/persistStatus";
import Toast from "@/utils/toast";
import { getAppUserAgent } from "@/utils/userAgentHelper";
import * as SplashScreen from "expo-splash-screen";
import { perfMarkOnce } from "@/utils/perfMark";
import { getDefaultStore } from "jotai";
import { Linking } from "react-native";
import bootstrapAtom from "./bootstrap.atom";
import playbackServiceObserver from "@/core/trackPlayer/playbackServiceObserver";
import telemetry from "@/core/telemetry";
import type {
    PlayerAdapterConfig,
    PlayerAdapterRemoteCapability,
} from "@/core/playerAdapter";
import { validateRemoteInstallUrl } from "@/utils/remoteInstallUrl";
import { normalizeReplayGainMode } from "@/core/playerAdapter/replayGain";
import { createAutoLibrary } from "@/core/androidAutoLibrary";
import { setupAppFolders } from "./setupFolders";
import { setupKeyValueStores } from "@/utils/keyValueStore/bootstrapStores";
import { StoreReadError } from "@/utils/keyValueStore/readError";
import StorageUri from "@/native/storageUri";
import { addFileScheme, escapeCharacter, getFileName, setProtectedExternalImportPathsProvider } from "@/utils/fileUtils";
import { getLocalPath } from "@/utils/mediaUtils";

let linkingUrlSubscription: ReturnType<typeof bindStartupLinks> | null = null;
let stopAutoLibrary: (() => void) | undefined;
let cancelWidgetNavigation: (() => void) | undefined;

// 依赖管理
PluginManager.injectDependencies(Config);
musicHistory.injectDependencies(Config);
TrackPlayer.injectDependencies(Config, musicHistory, PluginManager);
downloader.injectDependencies(Config, PluginManager);
lyricManager.injectDependencies(TrackPlayer, Config, PluginManager);
MusicSheet.injectDependencies(Config);
telemetry.injectDependencies(Config);


const pendingImports = new Set<string>();

async function bootstrapImpl() {
    function* importReferences() {
        yield* pendingImports;
        for (const item of [
            TrackPlayer.currentMusic,
            ...TrackPlayer.playList,
            PersistStatus.get("music.musicItem"),
            ...LocalMusicSheet.getMusicList(),
        ]) {
            if (item) {
                yield getLocalPath(item);
                yield item.url;
            }
        }
        for (const item of MusicSheet.savedSongs()) {
            yield getLocalPath(item);
            yield item.url;
        }
    }
    setProtectedExternalImportPathsProvider(() => MusicSheet.importReferencesReady ? importReferences() : null);
    await SplashScreen.preventAutoHideAsync()
        .then(result =>
            console.log(
                `SplashScreen.preventAutoHideAsync() succeeded: ${result}`,
            ),
        )
        .catch(console.warn);

    const bootstrapTimestamp: Record<string, number> = {};
    const bootstrapMetrics: Record<string, number> = {};

    bootstrapTimestamp.Start = Date.now();

    // Storage access is requested only at the feature entry point. App startup
    // must remain functional with no shared-storage permission.
    bootstrapTimestamp.PermissionChecked = Date.now();
    bootstrapMetrics.PermissionChecked = bootstrapTimestamp.PermissionChecked - bootstrapTimestamp.Start;

    // 2. 数据初始化
    /** 初始化路径 */
    await setupFolder();
    trace("文件夹初始化完成");
    bootstrapTimestamp.FolderSetup = Date.now();
    bootstrapMetrics.FolderSetup = bootstrapTimestamp.FolderSetup - bootstrapTimestamp.PermissionChecked;

    // 键值存储必须先从磁盘载入，再读任何配置。文件存储不像 MMKV 那样
    // 构造即同步 mmap 完成；顺序颠倒会读到空值并把默认值写回，等于每次
    // 启动重置用户设置。
    await setupKeyValueStores();
    bootstrapTimestamp.StorageSetup = Date.now();
    bootstrapMetrics.StorageSetup =
        bootstrapTimestamp.StorageSetup - bootstrapTimestamp.FolderSetup;
    trace("键值存储初始化完成");

    // 加载配置
    await Promise.all([
        Config.setup().then(() => {
            bootstrapTimestamp.ConfigSetup = Date.now();
            bootstrapMetrics.ConfigSetup = bootstrapTimestamp.ConfigSetup - bootstrapTimestamp.FolderSetup;
        }),
        MusicSheet.setup().then(() => {
            bootstrapTimestamp.MusicSheetSetup = Date.now();
            bootstrapMetrics.MusicSheetSetup = bootstrapTimestamp.MusicSheetSetup - bootstrapTimestamp.FolderSetup;
        }),
        musicHistory.setup().then(() => {
            bootstrapTimestamp.MusicHistorySetup = Date.now();
            bootstrapMetrics.MusicHistorySetup = bootstrapTimestamp.MusicHistorySetup - bootstrapTimestamp.FolderSetup;
        }),
    ]);
    bootstrapTimestamp.BatchConfigSetup = Date.now();
    bootstrapMetrics.BatchConfigSetup = bootstrapTimestamp.BatchConfigSetup - bootstrapTimestamp.FolderSetup;
    trace("配置初始化完成");

    // 加载插件
    await PluginManager.setup();
    bootstrapTimestamp.PluginSetup = Date.now();
    bootstrapMetrics.PluginSetup = bootstrapTimestamp.PluginSetup - bootstrapTimestamp.BatchConfigSetup;
    trace("插件初始化完成");

    await initTrackPlayer().catch(err => {
        errorLog("播放器初始化失败，等待前台重试", err);
        // 初始化播放器出错，延迟初始化
        const bootstrapState = getDefaultStore().get(bootstrapAtom);

        if (bootstrapState.state === "Loading") {
            getDefaultStore().set(bootstrapAtom, {
                state: "TrackPlayerError",
                reason: err,
            });
        }
    });

    const localStart = Date.now();
    await LocalMusicSheet.setup();
    const localMs = Date.now() - localStart;
    trace("本地音乐初始化完成");
    bootstrapTimestamp.LocalMusicSheetSetup = Date.now();
    bootstrapMetrics.LocalMusicSheetSetup = bootstrapTimestamp.LocalMusicSheetSetup - bootstrapTimestamp.PluginSetup;

    await downloader.setup();
    trace("下载历史初始化完成");

    Theme.setup();
    trace("主题初始化完成");
    bootstrapTimestamp.ThemeSetup = Date.now();
    bootstrapMetrics.ThemeSetup = bootstrapTimestamp.ThemeSetup - bootstrapTimestamp.LocalMusicSheetSetup;

    extraMakeup();

    i18n.setup();
    trace("多语言初始化完成");
    bootstrapTimestamp.I18nSetup = Date.now();
    bootstrapMetrics.I18nSetup = bootstrapTimestamp.I18nSetup - bootstrapTimestamp.ThemeSetup;

    ErrorUtils.setGlobalHandler(error => {
        telemetry.logException(error);
        errorLog("未捕获的错误", error);
    });


    // One numeric timing record per process. Keep the user-visible home-drawn
    // milestone separate from JS initialization and library I/O.
    perfMarkOnce("bootstrap-ready", {
        setupMs: Date.now() - bootstrapTimestamp.Start,
        storageMs: bootstrapMetrics.StorageSetup,
        pluginMs: bootstrapMetrics.PluginSetup,
        playerMs: localStart - bootstrapTimestamp.PluginSetup,
        localMs,
    });
    // metrics属性
    telemetry.logMetric("Bootstrap.MainTrace", Date.now() - bootstrapTimestamp.Start, bootstrapMetrics);
}

/** 初始化 */
async function setupFolder() {
    await setupAppFolders();
}

export async function initTrackPlayer() {
    const playerTimestamp: Record<string, number> = {};
    const playerMetrics: Record<string, number> = {};
    playerTimestamp.Start = Date.now();
    TrackPlayer.setReady(false);
    TrackPlayer.lockBackend();

    const capabilities = Config.getConfig("basic.showExitOnNotification")
        ? [
            "play",
            "pause",
            "next",
            "previous",
            "stop",
        ]
        : [
            "play",
            "pause",
            "next",
            "previous",
        ];
    const remoteCapabilities = capabilities as PlayerAdapterRemoteCapability[];

    const playerAdapterConfig: PlayerAdapterConfig = {
        maxCacheSize:
            Config.getConfig("basic.maxCacheSize") ?? 1024 * 1024 * 512,
        notificationIcon: ImgAsset.logoTransparent,
        progressUpdateEventInterval: 0.1,
        alwaysPauseOnInterruption: true,
        continuePlaybackOnAppKilled: true,
        userAgent: getAppUserAgent(),
        capabilities: remoteCapabilities,
        compactCapabilities: remoteCapabilities,
        notificationCapabilities: [...remoteCapabilities, "seek"],
        remoteDuckMode: Config.getConfig("basic.tempRemoteDuck") ?? "pause",
        remoteDuckVolume:
            Config.getConfig("basic.tempRemoteDuckVolume") ?? 0.5,
        equalizer: Config.getConfig("basic.equalizer"),
        replayGain: normalizeReplayGainMode(Config.getConfig("basic.replayGain")),
    };

    try {
        await TrackPlayer.playerAdapter.setup(playerAdapterConfig);
    } catch (e: any) {
        throw e;
    }
    playerTimestamp.BackendSetup = Date.now();
    playerMetrics.BackendSetup = playerTimestamp.BackendSetup - playerTimestamp.Start;

    await TrackPlayer.playerAdapter.configure(playerAdapterConfig);
    trace("播放器初始化完成");
    playerTimestamp.OptionsSetup = Date.now();
    playerMetrics.OptionsSetup = playerTimestamp.OptionsSetup - playerTimestamp.BackendSetup;

    await TrackPlayer.setupTrackPlayer();
    trace("播放列表初始化完成");
    playerTimestamp.PlayerSetup = Date.now();
    playerMetrics.PlayerSetup = playerTimestamp.PlayerSetup - playerTimestamp.OptionsSetup;

    await lyricManager.setup();
    trace("歌词模块初始化完成");
    playerTimestamp.LyricManagerSetup = Date.now();
    playerMetrics.LyricManagerSetup = playerTimestamp.LyricManagerSetup - playerTimestamp.PlayerSetup;

    // [新增] 设置播放服务观察者，用于和插件通信
    playbackServiceObserver.setupPlaybackObserver();
    setupAndroidAutoLibrary();
    TrackPlayer.setReady(true);
    telemetry.logMetric("Bootstrap.TrackPlayerTrace", Date.now() - playerTimestamp.Start, playerMetrics);
}


/** Android Auto 里的“我喜欢”“最近播放”：车机来要时现读，点了其中一首就用整个列表换播放队列 */
function setupAndroidAutoLibrary() {
    stopAutoLibrary?.();
    const adapter = TrackPlayer.playerAdapter;
    const library = createAutoLibrary({
        sources: {
            // 内置“我喜欢”歌单的 id（见 core/musicSheet 的 _defaultSheet）
            favorite: () =>
                MusicSheet.getSortedMusicListBySheetId("favorite").musicList,
            recent: () => musicHistory.history,
        },
        provide: (parentId, requestId, items) =>
            adapter.provideBrowseChildren?.(parentId, requestId, items) ?? Promise.resolve(),
        refresh: parentId => {
            adapter.refreshBrowseChildren?.(parentId).catch(emptyFunction);
        },
        play: (musicItem, list) => {
            TrackPlayer.notePlayRequestedFromOutside();
            return TrackPlayer.playWithReplacePlayList(musicItem, list);
        },
    });
    const browse = adapter.addEventListener("libraryBrowseRequest", event => {
        library.handleBrowseRequest(event?.parentId, event?.requestId).catch(error => {
            errorLog("Android Auto 列表读取失败", error?.message ?? error);
        });
    });
    const play = adapter.addEventListener("remotePlayFromLibrary", event => {
        library.handlePlay(event?.mediaId).catch(error => {
            errorLog("Android Auto 列表点播失败", error?.message ?? error);
        });
    });
    const unsubscribeFavorite = MusicSheet.subscribeFavorite(() => library.changed("favorite"));
    const unsubscribeRecent = musicHistory.subscribeHistory(() => library.changed("recent"));
    stopAutoLibrary = () => {
        unsubscribeFavorite();
        unsubscribeRecent();
        browse.remove();
        play.remove();
    };
}

async function updatePluginsInBackground() {
    try {
        if (Config.getConfig("basic.autoUpdatePlugin")) {
            const lastUpdated = PersistStatus.get("app.pluginUpdateTime") || 0;
            const now = Date.now();
            if (Math.abs(now - lastUpdated) > 86400000) {
                PersistStatus.set("app.pluginUpdateTime", now);
                const plugins = PluginManager.getEnabledPlugins();
                for (let i = 0; i < plugins.length; ++i) {
                    // Do not start another update once the background budget is spent.
                    if (Date.now() - now >= 60_000) break;
                    if (PluginManager.getByName(plugins[i].name) !== plugins[i] || !PluginManager.isPluginEnabled(plugins[i])) continue;
                    const srcUrl = plugins[i].instance.srcUrl;
                    if (srcUrl) {
                        // 静默失败
                        await PluginManager.installPluginFromUrl(srcUrl, {
                            expectedPluginName: plugins[i].name,
                            timeout: Math.max(1, 60_000 - (Date.now() - now)),
                        }).catch(emptyFunction);
                    }
                }
            }
        }
    } catch { }

}

function extraMakeup() {
    function getComparableMediaUrl(url: string) {
        return url.split(/[?#]/)[0].toLowerCase();
    }

    function isSupportedMediaUrl(url: string) {
        const comparableUrl = getComparableMediaUrl(url);
        return localAudioExtensions.some(it => comparableUrl.endsWith(it));
    }

    function extensionForMimeType(mimeType: string | null) {
        const extensions: Record<string, string> = {
            "audio/mpeg": ".mp3",
            "audio/flac": ".flac",
            "audio/mp4": ".m4a",
            "audio/wav": ".wav",
            "audio/x-wav": ".wav",
            "audio/ogg": ".ogg",
            "audio/aac": ".aac",
        };
        return mimeType ? extensions[mimeType.toLowerCase()] ?? ".audio" : ".audio";
    }

    async function materializeExternalMedia(url: string, protect: (path: string) => void) {
        if (!url.startsWith("content://")) {
            return url;
        }
        const metadata = await StorageUri.getMetadata(url);
        const rawName =
            metadata.displayName ||
            `external-media${extensionForMimeType(metadata.mimeType)}`;
        const safeName = escapeCharacter(rawName).slice(-180);
        const destination =
            `${pathConst.basePath}/imports/${Date.now()}-${safeName}`;
        protect(destination);
        await StorageUri.copyToApp(url, destination);
        return addFileScheme(destination);
    }

    async function importAndPlayExternalMedia(url: string) {
        let pendingPath: string | undefined;
        try {
            const localUrl = await materializeExternalMedia(url, path => {
                pendingPath = path;
                pendingImports.add(path);
            });
            const musicItem = await PluginManager.getByHash(
                localPluginHash,
            )?.instance?.importMusicItem?.(localUrl);
            if (musicItem) await TrackPlayer.play(musicItem, true);
        } finally {
            if (pendingPath) pendingImports.delete(pendingPath);
        }
    }

    function readSchemeQueryParam(url: string, key: string) {
        const queryIndex = url.indexOf("?");
        if (queryIndex === -1) {
            return "";
        }
        const query = url.slice(queryIndex + 1).split("#")[0];
        const params = query.split("&");
        for (const param of params) {
            const [rawKey, ...rawValue] = param.split("=");
            if (decodeURIComponent(rawKey) === key) {
                return decodeURIComponent(rawValue.join("=") ?? "");
            }
        }
        return "";
    }

    async function searchAndPlayFirst(keyword: string) {
        const trimmedKeyword = keyword.trim();
        if (!trimmedKeyword) {
            Toast.warn(i18n.t("scheme.searchPlayFailed"));
            return;
        }
        const plugins = PluginManager.getSortedSearchablePlugins("music");
        for (const plugin of plugins) {
            try {
                const result = await plugin.methods.search(
                    trimmedKeyword,
                    1,
                    "music",
                );
                const musicItem = result?.data?.[0];
                if (musicItem) {
                    await TrackPlayer.play(musicItem as IMusic.IMusicItem, true);
                    return;
                }
            } catch (e: any) {
                trace("外部搜索播放失败，尝试下一个插件", {
                    plugin: plugin.name,
                    message: e?.message ?? String(e),
                });
            }
        }
        Toast.warn(i18n.t("scheme.searchPlayFailed"));
    }

    function openSearchPage(keyword: string, retryCount = 20) {
        const trimmedKeyword = keyword.trim();
        if (!trimmedKeyword) {
            return;
        }
        if (!navigationRef.isReady()) {
            if (retryCount > 0) {
                setTimeout(
                    () => openSearchPage(trimmedKeyword, retryCount - 1),
                    300,
                );
            }
            return;
        }
        navigateToSearch({
            initialQuery: trimmedKeyword,
            initialSearchType: "music",
            initialSearchToken: Date.now(),
        });
    }

    const confirmSearchAndPlay = (keyword: string) =>
        new Promise<boolean>(resolve => {
            let settled = false;
            const settle = (value: boolean) => {
                if (!settled) {
                    settled = true;
                    resolve(value);
                }
            };
            showDialog("SimpleDialog", {
                title: i18n.t("scheme.confirmSearchPlayTitle"),
                content: i18n.t("scheme.confirmSearchPlayContent", { keyword }),
                okText: i18n.t("scheme.confirmSearchPlayOk"),
                cancelText: i18n.t("common.cancel"),
                onOk: () => settle(true),
                onCancel: () => settle(false),
                onDismiss: () => settle(false),
            });
        });

    function openWidgetPlayer() {
        if (navigationRef.isReady()) {
            if (!TrackPlayer.currentMusic) {
                navigateToHomeTab(HOME_TAB.LIBRARY);
            } else if (navigationRef.getCurrentRoute()?.name !== "music-detail") {
                navigationRef.navigate("music-detail");
            }
        } else {
            cancelWidgetNavigation = navigationRef.addListener("ready", () => {
                cancelWidgetNavigation?.();
                cancelWidgetNavigation = undefined;
                openWidgetPlayer();
            });
        }
    }

    async function handlePlayerSchemeUrl(url: string) {
        if (!url.startsWith("musicfree://")) {
            return false;
        }
        const command = url
            .slice("musicfree://".length)
            .split("?")[0]
            .replace(/\/$/, "");

        if (command === "now-playing") {
            openWidgetPlayer();
            return true;
        }
        if (command === "play") {
            await playCurrentMusic();
            return true;
        }
        if (command === "pause") {
            await TrackPlayer.pause();
            return true;
        }
        if (command === "toggle-play" || command === "toggle") {
            const state = await TrackPlayer.playerAdapter.getState();
            if (state === "playing" || state === "buffering") {
                await TrackPlayer.pause();
            } else {
                await playCurrentMusic();
            }
            return true;
        }
        if (command === "next" || command === "skip-next") {
            await TrackPlayer.skipToNext();
            return true;
        }
        if (command === "previous" || command === "skip-prev") {
            await TrackPlayer.skipToPrevious();
            return true;
        }
        if (command === "search") {
            openSearchPage(readSchemeQueryParam(url, "keyword"));
            return true;
        }
        if (command === "search-play") {
            const keyword = readSchemeQueryParam(url, "keyword").trim();
            if (!keyword) {
                Toast.warn(i18n.t("scheme.searchPlayFailed"));
                return true;
            }
            if (await confirmSearchAndPlay(keyword)) {
                await searchAndPlayFirst(keyword);
            }
            return true;
        }
        return false;
    }

    async function handleLinkingUrl(url: string) {
        const confirmRemoteInstall = (kind: string, remoteUrl: string) =>
            new Promise<boolean>(resolve => {
                const validation = validateRemoteInstallUrl(remoteUrl);
                if (!validation.ok) {
                    Toast.warn(`${kind}安装已阻止：${validation.reason}`);
                    resolve(false);
                    return;
                }

                let settled = false;
                const settle = (value: boolean) => {
                    if (!settled) {
                        settled = true;
                        resolve(value);
                    }
                };
                showDialog("SimpleDialog", {
                    title: i18n.t("scheme.confirmRemoteInstallTitle", { kind }),
                    content: i18n.t("scheme.confirmRemoteInstallContent", {
                        kind,
                        hostname: validation.hostname,
                        url: validation.url,
                    }),
                    okText: i18n.t("scheme.confirmInstallOk"),
                    cancelText: i18n.t("common.cancel"),
                    onOk: () => settle(true),
                    onCancel: () => settle(false),
                    onDismiss: () => settle(false),
                });
            });
        const confirmLocalPluginInstall = (localUrl: string) =>
            new Promise<boolean>(resolve => {
                const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(localUrl)?.[1]
                    ?.toLowerCase();
                if (scheme && scheme !== "file" && scheme !== "content") {
                    Toast.warn(i18n.t("scheme.localPluginUnsupportedScheme"));
                    resolve(false);
                    return;
                }

                let settled = false;
                const settle = (value: boolean) => {
                    if (!settled) {
                        settled = true;
                        resolve(value);
                    }
                };
                const fileName = getFileName(localUrl);
                showDialog("SimpleDialog", {
                    title: i18n.t("scheme.confirmLocalPluginTitle"),
                    content: fileName
                        ? i18n.t("scheme.confirmLocalPluginNamedContent", {
                            name: fileName,
                        })
                        : i18n.t("scheme.confirmLocalPluginContent"),
                    okText: i18n.t("scheme.confirmInstallOk"),
                    cancelText: i18n.t("common.cancel"),
                    onOk: () => settle(true),
                    onCancel: () => settle(false),
                    onDismiss: () => settle(false),
                });
            });

        // 插件
        try {
            if (url.startsWith("musicfree://install-lx-source/")) {
                const sourceUrl = decodeURIComponent(
                    url.slice("musicfree://install-lx-source/".length),
                );
                if (!await confirmRemoteInstall(i18n.t("scheme.kindLxSource"), sourceUrl)) {
                    return;
                }
                const result = await LxSource.installFromUrl(sourceUrl);
                if (result.success) {
                    Toast.success(i18n.t("lxSource.installSuccess", {
                        name: result.item?.metadata.name ?? "",
                    }));
                } else {
                    Toast.warn(i18n.t("lxSource.installFailed", {
                        reason: result.message ?? "",
                    }));
                }
            } else if (await handlePlayerSchemeUrl(url)) {
                return;
            } else if (url.startsWith("musicfree://install/")) {
                const plugins = url
                    .slice(20)
                    .split(",")
                    .map(decodeURIComponent);
                for (const pluginUrl of plugins) {
                    if (!await confirmRemoteInstall(i18n.t("scheme.kindPlugin"), pluginUrl)) {
                        continue;
                    }
                    await PluginManager.installPluginFromUrl(pluginUrl)
                        .catch(emptyFunction);
                }
            } else if (getComparableMediaUrl(url).endsWith(".js")) {
                if (/^https?:\/\//i.test(url)) {
                    if (!await confirmRemoteInstall(i18n.t("scheme.kindPlugin"), url)) {
                        return;
                    }
                    const result = await PluginManager.installPluginFromUrl(
                        url,
                        {
                            notCheckVersion: Config.getConfig(
                                "basic.notCheckPluginVersion",
                            ),
                        },
                    );
                    if (result.success) {
                        Toast.success(`插件「${result.pluginName}」安装成功~`);
                    } else {
                        Toast.warn("安装失败: " + result.message);
                    }
                    return;
                }
                if (!await confirmLocalPluginInstall(url)) {
                    return;
                }
                PluginManager.installPluginFromLocalFile(url, {
                    notCheckVersion: Config.getConfig(
                        "basic.notCheckPluginVersion",
                    ),
                })
                    .then(res => {
                        if (res.success) {
                            Toast.success(`插件「${res.pluginName}」安装成功~`);
                        } else {
                            Toast.warn("安装失败: " + res.message);
                        }
                    })
                    .catch(e => {
                        errorLog("外部本地插件安装失败", e);
                        Toast.warn(e?.message ?? "无法识别此插件");
                    });
            } else if (isSupportedMediaUrl(url)) {
                // 本地播放
                await importAndPlayExternalMedia(url);
            } else if (url.startsWith("content://")) {
                // 本地播放 (Android)
                await importAndPlayExternalMedia(url);
            }
        } catch (e: any) {
            trace("处理外部链接失败", {
                scheme: /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1] ?? "unknown",
                message: e?.message ?? String(e),
            });
        }
    }

    linkingUrlSubscription?.remove();
    cancelWidgetNavigation?.();
    cancelWidgetNavigation = undefined;
    linkingUrlSubscription = bindStartupLinks({
        listen: receive => Linking.addEventListener("url", data => receive(data.url)),
        initial: () => Linking.getInitialURL(),
        revision: () => TrackPlayer.playbackIntentRevision,
        route: () => navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined,
        handle(url) {
            cancelWidgetNavigation?.();
            cancelWidgetNavigation = undefined;
            handleLinkingUrl(url);
        },
        autoplay() {
            if (Config.getConfig("basic.autoPlayWhenAppStart")) TrackPlayer.play();
        },
    });
    updatePluginsInBackground();
    maybeRunAutoWebdavBackup();
}


function bindEvents() {
    // 下载事件
    downloader.on(DownloaderEvent.DownloadError, (reason) => {
        if (reason === DownloadFailReason.NetworkOffline) {
            Toast.warn(i18n.t("network.retryDownload"));
        } else if (reason === DownloadFailReason.NotAllowToDownloadInCellular) {
            if (getCurrentDialog()?.name !== "SimpleDialog") {
                showDialog("SimpleDialog", {
                    title: i18n.t("network.mobile"),
                    content: i18n.t("network.downloadBlocked"),
                    okText: i18n.t("common.setting"),
                    onOk: () => {
                        if (navigationRef.isReady()) navigationRef.navigate("setting", { type: "basic" });
                    },
                });
            }
        }
    });

    downloader.on(DownloaderEvent.DownloadTaskError, reason => {
        const reasonMap: Record<DownloadFailReason, string> = {
            [DownloadFailReason.NetworkOffline]:
                "当前无网络连接，请等待网络恢复后重试",
            [DownloadFailReason.NotAllowToDownloadInCellular]:
                "当前非WIFI环境，已停止下载",
            [DownloadFailReason.FailToFetchSource]: i18n.t(
                "downloading.downloadFailReason.failToFetchSource",
            ),
            [DownloadFailReason.EncryptedMediaUnsupported]: i18n.t(
                "downloading.downloadFailReason.encryptedMediaUnsupported",
            ),
            [DownloadFailReason.NoWritePermission]: i18n.t(
                "downloading.downloadFailReason.noWritePermission",
            ),
            [DownloadFailReason.Interrupted]: i18n.t(
                "downloading.downloadFailReason.interrupted",
            ),
            [DownloadFailReason.Unknown]: i18n.t(
                "downloading.downloadFailReason.unknown",
            ),
        };
        Toast.warn(reasonMap[reason] ?? reasonMap[DownloadFailReason.Unknown]);
    });

    downloader.on(DownloaderEvent.DownloadQueueCompleted, () => {
        Toast.success(i18n.t("downloading.downloadStatus.completed"));
    });

    // 播放器 UI 事件（core 只发事件，具体的弹窗/Toast 由应用层处理）
    TrackPlayer.on(TrackPlayerEvents.CellularPlayForbidden, () => {
        if (getCurrentDialog()?.name !== "SimpleDialog") {
            showDialog("SimpleDialog", {
                title: i18n.t("network.mobile"),
                content: i18n.t("network.playBlocked"),
                okText: i18n.t("common.setting"),
                onOk: () => {
                    if (navigationRef.isReady()) navigationRef.navigate("setting", { type: "basic" });
                },
            });
        }
    });

    TrackPlayer.on(TrackPlayerEvents.AutoSkipDislikedMusic, () => {
        Toast.success(i18n.t("dislikeMusic.skipped"));
    });

    TrackPlayer.on(TrackPlayerEvents.NoPlayableMusic, () => {
        Toast.warn(i18n.t("dislikeMusic.noPlayableMusic"));
    });

    TrackPlayer.on(TrackPlayerEvents.LocalAudioPermissionRequired, () => {
        Toast.warn(i18n.t("localMusic.audioPermissionRequiredForPlayback"));
    });

    TrackPlayer.on(TrackPlayerEvents.MediaSourceFailed, failure => {
        Toast.warn(i18n.t(getMediaSourceFailureI18nKey(failure.code)));
    });
}

export default async function bootstrap() {
    try {
        await telemetry.setup().catch(console.warn);
        const startTime = Date.now();
        telemetry.logEvent("App.Bootstrap.Start");
        getDefaultStore().set(bootstrapAtom, {
            "state": "Loading",
        });
        await bootstrapImpl();
        await downloadNotificationManager.initialize().catch(() => {});
        bindEvents();
        if (getDefaultStore().get(bootstrapAtom).state === "Loading") {
            getDefaultStore().set(bootstrapAtom, {
                "state": "Done",
            });
        }
        telemetry.logEvent("App.Bootstrap.Completed", {
            d: Date.now() - startTime,
            pluginCount: PluginManager.getPluginsCount(),
        });
    } catch (e: any) {
        errorLog("初始化出错", e);
        telemetry.logException(e);
        if (getDefaultStore().get(bootstrapAtom).state === "Loading") {
            getDefaultStore().set(bootstrapAtom, {
                state: "Fatal",
                reason: e,
            });
        }
        if (e instanceof StoreReadError) {
            showDialog("SimpleDialog", {
                title: i18n.t("storage.readFailed.title"),
                content: i18n.t("storage.readFailed.message"),
                okText: i18n.t("storage.readFailed.retry"),
                onOk() {
                    setTimeout(() => {
                        bootstrap().catch(error => errorLog("重试初始化失败", error));
                    }, 0);
                },
            });
        }
    }
    // 隐藏开屏动画
    await SplashScreen.hideAsync();
    // 性能基线：开屏页收起，用户看到主页（见 e2e/perf.sh）
    perfMarkOnce("splash-hidden");
}
