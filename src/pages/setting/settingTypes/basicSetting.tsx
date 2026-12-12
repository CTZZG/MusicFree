import { createSectionJump } from "./sectionJump";
import ColorBlock from "@/components/base/colorBlock";
import { getCardGroupPosition } from "@/components/base/cardGroupPosition";
import { GroupedCell, GroupedRow } from "@/components/base/groupedList";
import ListItem from "@/components/base/listItem";
import Paragraph from "@/components/base/paragraph";
import ThemeSwitch from "@/components/base/switch";
import ThemeText from "@/components/base/themeText";
import { showDialog } from "@/components/dialogs/useDialog";
import { showPanel } from "@/components/panels/usePanel";
import { SortType } from "@/constants/commonConst.ts";
import pathConst from "@/constants/pathConst";
import Config, { useAppConfig } from "@/core/appConfig";
import { useI18N } from "@/core/i18n";
import downloader from "@/core/downloader";
import lyricManager from "@/core/lyricManager";
import PluginManager from "@/core/pluginManager";
import { ROUTE_PATH, useNavigate } from "@/core/router";
import trackPlayer from "@/core/trackPlayer";
import { DEFAULT_CROSSFADE_SECONDS } from "@/core/trackPlayer/crossfadePolicy";
import { openEqualizerSettings } from "./equalizerSettings";
import { normalizeReplayGainMode, REPLAY_GAIN_MODES } from "@/core/playerAdapter/replayGain";
import useColors from "@/hooks/useColors";
import NativeUtils from "@/native/utils";
import LyricUtil, { NativeTextAlignment } from "@/native/lyricUtil";
import { buildInfo } from "@/constants/buildInfo.generated";
import { AppConfigPropertyKey } from "@/types/core/config";
import appMeta from "@/utils/appMeta";
import telemetry from "@/core/telemetry";
import { clearCache, getCacheSize, sizeFormatter } from "@/utils/fileUtils";
import { clearLog, getErrorLogContent } from "@/utils/log";
import { getQualityKeys, getQualityText } from "@/utils/qualities";
import PersistStatus from "@/utils/persistStatus";
import rpx from "@/utils/rpx";
import Toast from "@/utils/toast";
import Clipboard from "@react-native-clipboard/clipboard";
import Slider from "@react-native-community/slider";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    SectionList,
    StyleSheet,
    TouchableOpacity,
    View,
    Platform,
} from "react-native";
import { readdir } from "react-native-fs";
import { FlatList, ScrollView } from "react-native-gesture-handler";
import { resolveDownloadDirectory } from "@/utils/downloadStoragePolicy";
import { getPlayAttempts, summarizePlayAttempts } from "@/core/trackPlayer/playAttemptLog";
import { formatPlayAttemptReport } from "@/core/trackPlayer/playAttemptReport";
import { clearCrashDiagnostics, loadCrashDiagnostics } from "@/core/crashDiagnostics";

async function buildPlaybackDiagnosticReport() {
    const [playback, lyric, download, crashes] = await Promise.all([
        trackPlayer.getPlaybackDiagnosticSnapshot(),
        Promise.resolve(lyricManager.getLyricDiagnosticSnapshot()),
        Promise.resolve(downloader.getDownloadDiagnosticSnapshot()),
        loadCrashDiagnostics(),
    ]);

    return JSON.stringify(
        {
            createdAt: new Date().toISOString(),
            build: buildInfo,
            playback,
            playAttempts: summarizePlayAttempts(getPlayAttempts()),
            lyric,
            download,
            // 本机的崩溃、无响应和被系统杀掉的记录（只在本机，见 core/crashDiagnostics）
            crashes,
        },
        null,
        2,
    );
}

const PLAY_ATTEMPT_DAYS = 7;

function showPlayAttemptReport(t: ReturnType<typeof useI18N>["t"]) {
    const report = formatPlayAttemptReport(
        summarizePlayAttempts(
            getPlayAttempts(),
            Date.now() - PLAY_ATTEMPT_DAYS * 24 * 60 * 60 * 1000,
        ),
        PLAY_ATTEMPT_DAYS,
        t,
    );
    showDialog("SimpleDialog", {
        title: t("basicSettings.developer.playAttempts"),
        content: (
            <ScrollView>
                <Paragraph>{report}</Paragraph>
            </ScrollView>
        ),
        cancelText: t("dialog.errorLogKnow"),
        okText: t("playAttempts.copy"),
        onOk() {
            Clipboard.setString(report);
            Toast.success(t("toast.copiedToClipboard"));
        },
    });
}

function createSwitch(
    title: string,
    changeKey: AppConfigPropertyKey,
    value: boolean,
    callback?: (newValue: boolean) => void,
) {
    const onPress = () => {
        if (callback) {
            callback(!value);
        } else {
            Config.setConfig(changeKey, !value);
        }
    };
    return {
        title,
        onPress,
        checked: value,
        right: <ThemeSwitch value={value} onValueChange={onPress} />,
    };
}

function createPersistSwitch(
    title: string,
    changeKey: "lyric.showTranslation" | "lyric.showRomanization",
    value: boolean,
) {
    const onPress = () => {
        PersistStatus.set(changeKey, !value);
    };
    return {
        title,
        onPress,
        checked: value,
        right: <ThemeSwitch value={value} onValueChange={onPress} />,
    };
}

const createRadio = function (
    title: string,
    changeKey: AppConfigPropertyKey,
    candidates: Array<string | number>,
    value: string | number,
    valueMap?: Record<string | number, string | number>,
    onChange?: (value: string | number) => void,
    tip?: string,
) {
    const onPress = () => {
        showDialog("RadioDialog", {
            title,
            tip,
            content: valueMap
                ? candidates.map(_ => ({
                    label: valueMap[_] as string,
                    value: _,
                }))
                : candidates,
            onOk(val) {
                Config.setConfig(changeKey, val);
                onChange?.(val);
            },
        });
    };
    return {
        title,
        right: (
            <ThemeText fontColor="textSecondary" style={styles.centerText}>
                {valueMap ? valueMap[value] : value}
            </ThemeText>
        ),
        onPress,
    };
};

function useCacheSize() {
    const [cacheSize, setCacheSize] = useState({
        music: 0,
        lyric: 0,
        image: 0,
    });

    const refreshCacheSize = useCallback(async () => {
        const [musicCache, lyricCache, imageCache] = await Promise.all([
            getCacheSize("music"),
            getCacheSize("lyric"),
            getCacheSize("image"),
        ]);
        setCacheSize({
            music: musicCache,
            lyric: lyricCache,
            image: imageCache,
        });
    }, []);

    return [cacheSize, refreshCacheSize] as const;
}

export default function BasicSetting() {
    const autoPlayWhenAppStart = useAppConfig("basic.autoPlayWhenAppStart");
    const useCelluarNetworkPlay = useAppConfig("basic.useCelluarNetworkPlay");
    const useCelluarNetworkDownload = useAppConfig(
        "basic.useCelluarNetworkDownload",
    );
    const allowInsecureMediaPlayback = useAppConfig(
        "basic.allowInsecureMediaPlayback",
    );
    const allowPluginInsecureHttp = useAppConfig(
        "basic.allowPluginInsecureHttp",
    );
    const maxDownload = useAppConfig("basic.maxDownload");
    const clickMusicInSearch = useAppConfig("basic.clickMusicInSearch");
    const clickMusicInAlbum = useAppConfig("basic.clickMusicInAlbum");
    const downloadPath = useAppConfig("basic.downloadPath");
    const notInterrupt = useAppConfig("basic.notInterrupt");
    const tempRemoteDuck = useAppConfig("basic.tempRemoteDuck");
    const tempRemoteDuckVolume = useAppConfig("basic.tempRemoteDuckVolume");
    const autoStopWhenError = useAppConfig("basic.autoStopWhenError");
    const crossfadeEnabled = useAppConfig("basic.crossfadeEnabled");
    const crossfadeSeconds = useAppConfig("basic.crossfadeSeconds");
    const replayGain = useAppConfig("basic.replayGain");
    const maxCacheSize = useAppConfig("basic.maxCacheSize");
    const defaultPlayQuality = useAppConfig("basic.defaultPlayQuality");
    const playQualityOrder = useAppConfig("basic.playQualityOrder");
    const defaultDownloadQuality = useAppConfig("basic.defaultDownloadQuality");
    const downloadQualityOrder = useAppConfig("basic.downloadQualityOrder");
    const tryRememberedSourceWhenDownloadFail = useAppConfig("basic.tryRememberedSourceWhenDownloadFail");
    const musicDetailDefault = useAppConfig("basic.musicDetailDefault");
    const musicDetailAwake = useAppConfig("basic.musicDetailAwake");
    const musicDetailImmersiveMode = useAppConfig(
        "basic.musicDetailImmersiveMode",
    );
    const maxHistoryLen = useAppConfig("basic.maxHistoryLen");
    const autoUpdatePlugin = useAppConfig("basic.autoUpdatePlugin");
    const notCheckPluginVersion = useAppConfig("basic.notCheckPluginVersion");
    const lazyLoadPlugin = useAppConfig("basic.lazyLoadPlugin");
    const associateLyricType = useAppConfig("basic.associateLyricType");
    const showExitOnNotification = useAppConfig("basic.showExitOnNotification");
    const musicOrderInLocalSheet = useAppConfig("basic.musicOrderInLocalSheet");
    const tryChangeSourceWhenPlayFail = useAppConfig(
        "basic.tryChangeSourceWhenPlayFail",
    );
    const customQualityTranslations = useAppConfig("basic.qualityTranslations");

    const i18n = useI18N();
    const { t } = i18n;
    const qualityTextI18n = getQualityText(
        i18n.getLanguage().languageData,
        customQualityTranslations,
    );

    const debugEnableErrorLog = useAppConfig("debug.errorLog");
    const debugEnableTraceLog = useAppConfig("debug.traceLog");
    const debugEnableDevLog = useAppConfig("debug.devLog");
    const disableTelemetry = useAppConfig("debug.disableTelemetry");
    const telemetryAvailable = appMeta.telemetryAvailable;

    const navigate = useNavigate();
    const colors = useColors();

    const [cacheSize, refreshCacheSize] = useCacheSize();
    const [pluginCacheCount, setPluginCacheCount] = useState(0);
    const refreshPluginCacheCount = useCallback(() => {
        setPluginCacheCount(PluginManager.getPluginCacheCount());
    }, []);

    const sectionListRef = useRef<SectionList | null>(null);
    const [jump] = useState(() => createSectionJump(
        index => sectionListRef.current?.scrollToLocation({ sectionIndex: index, itemIndex: 0 }),
        y => sectionListRef.current?.getScrollResponder()?.scrollTo({ y, animated: false }),
    ));
    useEffect(() => jump.cancel, [jump]);

    useEffect(() => {
        refreshCacheSize();
        refreshPluginCacheCount();
    }, []);

    const basicOptions = [
        {
            title: t("basicSettings.common"),
            data: [
                ...(Platform.OS === "android" ? [{
                    title: t("basicSettings.addPlaybackWidget"),
                    onPress: async () => {
                        try {
                            if (await NativeUtils.requestPlaybackWidget()) return;
                        } catch {
                            // Some launchers expose the widget picker but do not support pin requests.
                        }
                        Toast.warn(t("basicSettings.playbackWidgetPicker"));
                    },
                }] : []),
                createRadio(
                    t("basicSettings.maxHistoryLength"),
                    "basic.maxHistoryLen",
                    [20, 50, 100, 200, 500],
                    maxHistoryLen ?? 50,
                ),
                createRadio(
                    t("basicSettings.musicDetailDefault"),
                    "basic.musicDetailDefault",
                    ["album", "lyric"],
                    musicDetailDefault ?? "album",
                    {
                        album: t("basicSettings.musicDetailDefault.album"),
                        lyric: t("basicSettings.musicDetailDefault.lyric"),
                    },
                ),
                createSwitch(
                    t("basicSettings.musicDetailAwake"),
                    "basic.musicDetailAwake",
                    musicDetailAwake ?? false,
                ),
                createSwitch(
                    t("basicSettings.musicDetailImmersiveMode"),
                    "basic.musicDetailImmersiveMode",
                    musicDetailImmersiveMode ?? false,
                ),
                createRadio(
                    t("basicSettings.associateLyricType"),
                    "basic.associateLyricType",
                    ["input", "search"],
                    associateLyricType ?? "search",
                    {
                        input: t("basicSettings.associateLyricType.input"),
                        search: t("basicSettings.associateLyricType.search"),
                    },
                ),
                createSwitch(
                    t("basicSettings.showExitOnNotification"),
                    "basic.showExitOnNotification",
                    showExitOnNotification ?? false,
                ),
            ],
        },
        {
            title: t("basicSettings.sheetAndAlbum"),
            data: [
                createRadio(
                    t("basicSettings.clickMusicInSearch"),
                    "basic.clickMusicInSearch",
                    ["playMusic", "playMusicAndReplace"],
                    clickMusicInSearch ?? "playMusic",
                    {
                        playMusic: t(
                            "basicSettings.clickMusicInSearch.playMusic",
                        ),
                        playMusicAndReplace: t(
                            "basicSettings.clickMusicInSearch.playMusicAndReplace",
                        ),
                    },
                ),
                createRadio(
                    t("basicSettings.clickMusicInAlbum"),
                    "basic.clickMusicInAlbum",
                    ["playMusic", "playAlbum"],
                    clickMusicInAlbum ?? "playAlbum",
                    {
                        playMusic: t(
                            "basicSettings.clickMusicInAlbum.playMusic",
                        ),
                        playAlbum: t(
                            "basicSettings.clickMusicInAlbum.playAlbum",
                        ),
                    },
                ),
                createRadio(
                    t("basicSettings.musicDetailDefault"),
                    "basic.musicDetailDefault",
                    ["album", "lyric"],
                    musicDetailDefault ?? "album",
                    {
                        album: t("basicSettings.musicDetailDefault.album"),
                        lyric: t("basicSettings.musicDetailDefault.lyric"),
                    },
                ),
                createRadio(
                    t("basicSettings.musicOrderInLocalSheet"),
                    "basic.musicOrderInLocalSheet",
                    [
                        SortType.Title,
                        SortType.Artist,
                        SortType.Album,
                        SortType.Newest,
                        SortType.Oldest,
                    ],
                    musicOrderInLocalSheet ?? "end",
                    {
                        [SortType.Title]: t(
                            "basicSettings.musicOrderInLocalSheet.title",
                        ),
                        [SortType.Artist]: t(
                            "basicSettings.musicOrderInLocalSheet.artist",
                        ),
                        [SortType.Album]: t(
                            "basicSettings.musicOrderInLocalSheet.album",
                        ),
                        [SortType.Newest]: t(
                            "basicSettings.musicOrderInLocalSheet.newest",
                        ),
                        [SortType.Oldest]: t(
                            "basicSettings.musicOrderInLocalSheet.oldest",
                        ),
                    },
                ),
            ],
        },
        {
            title: t("basicSettings.plugin"),
            data: [
                createSwitch(
                    t("basicSettings.autoUpdatePlugin"),
                    "basic.autoUpdatePlugin",
                    autoUpdatePlugin ?? false,
                ),
                createSwitch(
                    t("basicSettings.notCheckPluginVersion"),
                    "basic.notCheckPluginVersion",
                    notCheckPluginVersion ?? false,
                ),
                createSwitch(
                    t("basicSettings.lazyLoadPlugin"),
                    "basic.lazyLoadPlugin",
                    lazyLoadPlugin ?? true,
                ),
                {
                    title: t("basicSettings.clearPluginCache"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            style={styles.centerText}>
                            {pluginCacheCount}
                        </ThemeText>
                    ),
                    onPress() {
                        showDialog("SimpleDialog", {
                            title: t("dialog.clearPluginCacheTitle"),
                            content: t("dialog.clearPluginCacheContent"),
                            async onOk() {
                                PluginManager.clearPluginCache();
                                refreshPluginCacheCount();
                                Toast.success(t("toast.pluginCacheCleared"));
                            },
                        });
                    },
                },
            ],
        },
        {
            title: t("basicSettings.playback"),
            data: [
                createSwitch(
                    t("basicSettings.notInterrupt"),
                    "basic.notInterrupt",
                    notInterrupt ?? false,
                ),
                createSwitch(
                    t("basicSettings.autoPlayWhenAppStart"),
                    "basic.autoPlayWhenAppStart",
                    autoPlayWhenAppStart ?? false,
                ),
                // 默认开：只换到歌名、歌手、时长都对得上的同一首歌（见 src/utils/sameRecording.ts）
                createSwitch(
                    t("basicSettings.tryChangeSourceWhenPlayFail"),
                    "basic.tryChangeSourceWhenPlayFail",
                    tryChangeSourceWhenPlayFail ?? true,
                ),
                createSwitch(
                    t("basicSettings.autoStopWhenError"),
                    "basic.autoStopWhenError",
                    autoStopWhenError ?? false,
                ),
                createSwitch(
                    t("basicSettings.crossfadeEnabled"),
                    "basic.crossfadeEnabled",
                    crossfadeEnabled ?? false,
                ),
                ...(crossfadeEnabled
                    ? [
                        createRadio(
                            t("basicSettings.crossfadeSeconds"),
                            "basic.crossfadeSeconds",
                            [2, 3, 5, 8, 12],
                            crossfadeSeconds ?? DEFAULT_CROSSFADE_SECONDS,
                            Object.fromEntries(
                                [2, 3, 5, 8, 12].map(seconds => [
                                    seconds,
                                    t("basicSettings.crossfadeSeconds.unit", {
                                        seconds,
                                    }),
                                ]),
                            ),
                        ),
                    ]
                    : []),
                ...(Platform.OS === "android" ? [{ title: t("equalizer.title"), onPress: () => openEqualizerSettings(t) }] : []),
                // 音量平衡：只认歌曲文件里的 ReplayGain 标签，改了马上对正在放的歌生效
                createRadio(
                    t("basicSettings.replayGain"),
                    "basic.replayGain",
                    REPLAY_GAIN_MODES,
                    normalizeReplayGainMode(replayGain),
                    {
                        off: t("basicSettings.replayGain.off"),
                        track: t("basicSettings.replayGain.track"),
                        album: t("basicSettings.replayGain.album"),
                    },
                    mode => {
                        trackPlayer
                            .setReplayGain(normalizeReplayGainMode(mode))
                            .catch(() => undefined);
                    },
                    t("basicSettings.replayGain.tip"),
                ),
                {
                    title: t("dislikeMusic.manage"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            fontSize="subTitle"
                            style={styles.centerText}>
                            {t("common.setting")}
                        </ThemeText>
                    ),
                    onPress() {
                        navigate(ROUTE_PATH.SETTING, {
                            type: "dislikeMusic",
                        });
                    },
                },
                createRadio(
                    t("basicSettings.tempRemoteDuck"),
                    "basic.tempRemoteDuck",
                    ["pause", "lowerVolume"],
                    tempRemoteDuck ?? "pause",
                    {
                        pause: t("basicSettings.tempRemoteDuck.pause"),
                        lowerVolume: t(
                            "basicSettings.tempRemoteDuck.lowerVolume",
                        ),
                    },
                ),
                ...(tempRemoteDuck === "lowerVolume"
                    ? [
                        createRadio(
                            t(
                                "basicSettings.tempRemoteDuck.volumeDecreaseLevel",
                            ),
                            "basic.tempRemoteDuckVolume",
                            [0.3, 0.5, 0.8],
                            tempRemoteDuckVolume ?? 0.5,
                            {
                                0.3: "30%",
                                0.5: "50%",
                                0.8: "80%",
                            },
                        ),
                    ]
                    : []),
                {
                    title: t("basicSettings.qualityManagement"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            fontSize="subTitle"
                            style={styles.centerText}>
                            {t("basicSettings.qualityManagement.custom")}
                        </ThemeText>
                    ),
                    onPress() {
                        showPanel("QualityTranslationPanel");
                    },
                },
                createRadio(
                    t("basicSettings.defaultPlayQuality"),
                    "basic.defaultPlayQuality",
                    getQualityKeys(),
                    defaultPlayQuality ?? "standard",
                    qualityTextI18n,
                ),
                createRadio(
                    t("basicSettings.playQualityOrder"),
                    "basic.playQualityOrder",
                    ["asc", "desc"],
                    playQualityOrder ?? "asc",
                    {
                        asc: t("basicSettings.playQualityOrder.asc"),
                        desc: t("basicSettings.playQualityOrder.desc"),
                    },
                ),
            ],
        },
        {
            title: t("basicSettings.download"),
            data: [
                {
                    title: t("basicSettings.downloadPath"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            fontSize="subTitle"
                            style={styles.centerText}
                            numberOfLines={3}>
                            {resolveDownloadDirectory({
                                platform: Platform.OS,
                                configuredPath: downloadPath,
                                appScopedRoot: pathConst.basePath,
                                fallbackPath: pathConst.downloadMusicPath,
                            })}
                        </ThemeText>
                    ),
                    onPress() {
                        if (Platform.OS === "android") {
                            Toast.warn(
                                t(
                                    "basicSettings.downloadPathAppScoped",
                                ),
                            );
                            return;
                        }
                        navigate<"file-selector">(ROUTE_PATH.FILE_SELECTOR, {
                            fileType: "folder",
                            multi: false,
                            actionText: t(
                                "basicSettings.fileSelector.selectFolder",
                            ),
                            async onAction(selectedFiles) {
                                try {
                                    const targetDir = selectedFiles[0];
                                    await readdir(targetDir.path);
                                    Config.setConfig(
                                        "basic.downloadPath",
                                        targetDir.path,
                                    );
                                    return true;
                                } catch {
                                    Toast.warn(
                                        t("toast.folderNotExistOrNoPermission"),
                                    );
                                    return false;
                                }
                            },
                        });
                    },
                },
                createRadio(
                    t("basicSettings.maxDownload"),
                    "basic.maxDownload",
                    [1, 3, 5, 7],
                    maxDownload ?? 3,
                ),
                createRadio(
                    t("basicSettings.defaultDownloadQuality"),
                    "basic.defaultDownloadQuality",
                    getQualityKeys(),
                    defaultDownloadQuality ?? "standard",
                    qualityTextI18n,
                ),
                createSwitch(
                    t("basicSettings.tryRememberedSourceWhenDownloadFail"),
                    "basic.tryRememberedSourceWhenDownloadFail",
                    tryRememberedSourceWhenDownloadFail ?? true,
                ),
                createRadio(
                    t("basicSettings.downloadQualityOrder"),
                    "basic.downloadQualityOrder",
                    ["asc", "desc"],
                    downloadQualityOrder ?? "asc",
                    {
                        asc: t("basicSettings.downloadQualityOrder.asc"),
                        desc: t("basicSettings.downloadQualityOrder.desc"),
                    },
                ),
                {
                    title: t("basicSettings.metadataSettings"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            fontSize="subTitle"
                            style={styles.centerText}>
                            {t("common.setting")}
                        </ThemeText>
                    ),
                    onPress() {
                        showPanel("MusicMetadataSettingsPanel");
                    },
                },
            ],
        },
        {
            title: t("basicSettings.network"),
            data: [
                createSwitch(
                    t("basicSettings.useCelluarNetworkPlay"),
                    "basic.useCelluarNetworkPlay",
                    useCelluarNetworkPlay ?? false,
                ),
                createSwitch(
                    t("basicSettings.useCelluarNetworkDownload"),
                    "basic.useCelluarNetworkDownload",
                    useCelluarNetworkDownload ?? false,
                ),
                ...(Platform.OS === "android"
                    ? [
                        createSwitch(
                            t("basicSettings.allowInsecureMediaPlayback"),
                            "basic.allowInsecureMediaPlayback",
                            allowInsecureMediaPlayback ?? false,
                            enabled => {
                                if (!enabled) {
                                    Config.setConfig(
                                        "basic.allowInsecureMediaPlayback",
                                        false,
                                    );
                                    return;
                                }
                                showDialog("SimpleDialog", {
                                    title: t(
                                        "basicSettings.allowInsecureMediaPlayback.confirmTitle",
                                    ),
                                    content: t(
                                        "basicSettings.allowInsecureMediaPlayback.confirmContent",
                                    ),
                                    onOk() {
                                        Config.setConfig(
                                            "basic.allowInsecureMediaPlayback",
                                            true,
                                        );
                                    },
                                });
                            },
                        ),
                    ]
                    : []),
                createSwitch(
                    t("basicSettings.allowPluginInsecureHttp"),
                    "basic.allowPluginInsecureHttp",
                    allowPluginInsecureHttp ?? false,
                    enabled => {
                        if (!enabled) {
                            Config.setConfig(
                                "basic.allowPluginInsecureHttp",
                                false,
                            );
                            return;
                        }
                        showDialog("SimpleDialog", {
                            title: t(
                                "basicSettings.allowPluginInsecureHttp.confirmTitle",
                            ),
                            content: t(
                                "basicSettings.allowPluginInsecureHttp.confirmContent",
                            ),
                            onOk() {
                                Config.setConfig(
                                    "basic.allowPluginInsecureHttp",
                                    true,
                                );
                            },
                        });
                    },
                ),
            ],
        },
        {
            title: t("basicSettings.lyric"),
            data: [],
            footer: <LyricSetting />,
        },
        {
            title: t("basicSettings.cache"),
            data: [
                {
                    title: t("cacheManagement.title"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            fontSize="subTitle"
                            style={styles.centerText}>
                            {t("common.open")}
                        </ThemeText>
                    ),
                    onPress() {
                        navigate(ROUTE_PATH.SETTING, {
                            type: "cacheManagement",
                        });
                    },
                },
                {
                    title: t("basicSettings.cache.musicCacheLimit"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            style={styles.centerText}>
                            {maxCacheSize
                                ? sizeFormatter(maxCacheSize)
                                : "512M"}
                        </ThemeText>
                    ),
                    onPress() {
                        showPanel("SimpleInput", {
                            title: t("dialog.setCacheTitle"),
                            placeholder: t("dialog.setCachePlaceholder"),
                            onOk(text, closePanel) {
                                let val = parseInt(text);
                                if (val < 100) {
                                    val = 100;
                                } else if (val > 8192) {
                                    val = 8192;
                                }
                                if (val >= 100 && val <= 8192) {
                                    Config.setConfig(
                                        "basic.maxCacheSize",
                                        val * 1024 * 1024,
                                    );
                                    closePanel();
                                    Toast.success(t("toast.cacheSetSuccess"));
                                }
                            },
                        });
                    },
                },

                {
                    title: t("basicSettings.cache.clearMusicCache"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            style={styles.centerText}>
                            {sizeFormatter(cacheSize.music)}
                        </ThemeText>
                    ),
                    onPress() {
                        showDialog("SimpleDialog", {
                            title: t("dialog.clearMusicCacheTitle"),
                            content: t("dialog.clearMusicCacheContent"),
                            async onOk() {
                                await clearCache("music");
                                Toast.success(t("toast.musicCacheCleared"));
                                refreshCacheSize();
                            },
                        });
                    },
                },
                {
                    title: t("basicSettings.cache.clearLyricCache"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            style={styles.centerText}>
                            {sizeFormatter(cacheSize.lyric)}
                        </ThemeText>
                    ),
                    onPress() {
                        showDialog("SimpleDialog", {
                            title: t("dialog.clearLyricCacheTitle"),
                            content: t("dialog.clearLyricCacheContent"),
                            async onOk() {
                                await clearCache("lyric");
                                Toast.success(t("toast.lyricCacheCleared"));
                                refreshCacheSize();
                            },
                        });
                    },
                },
                {
                    title: t("basicSettings.cache.clearImageCache"),
                    right: (
                        <ThemeText
                            fontColor="textSecondary"
                            style={styles.centerText}>
                            {sizeFormatter(cacheSize.image)}
                        </ThemeText>
                    ),
                    onPress() {
                        showDialog("SimpleDialog", {
                            title: t("dialog.clearImageCacheTitle"),
                            content: t("dialog.clearImageCacheContent"),
                            async onOk() {
                                await clearCache("image");
                                Toast.success(t("toast.imageCacheCleared"));
                                refreshCacheSize();
                            },
                        });
                    },
                },
            ],
        },
        {
            title: t("basicSettings.developer"),
            data: [
                createSwitch(
                    t("basicSettings.developer.disableTelemetry"),
                    "debug.disableTelemetry",
                    telemetryAvailable ? disableTelemetry ?? true : true,
                    newVal => {
                        if (!telemetryAvailable) {
                            Toast.warn(t("toast.telemetryNotAvailable"));
                            return;
                        }
                        Config.setConfig("debug.disableTelemetry", newVal);
                        if (newVal === false) {
                            telemetry.setup().catch(() => undefined);
                        }
                    },
                ),
                createSwitch(
                    t("basicSettings.developer.errorLog"),
                    "debug.errorLog",
                    debugEnableErrorLog ?? false,
                ),
                createSwitch(
                    t("basicSettings.developer.traceLog"),
                    "debug.traceLog",
                    debugEnableTraceLog ?? false,
                ),
                createSwitch(
                    t("basicSettings.developer.devLog"),
                    "debug.devLog",
                    debugEnableDevLog ?? false,
                ),
                {
                    title: t("basicSettings.developer.viewErrorLog"),
                    right: undefined,
                    async onPress() {
                        // 获取日志文件夹
                        const errorLogContent = await getErrorLogContent();
                        showDialog("SimpleDialog", {
                            title: t("dialog.errorLogTitle"),
                            content: (
                                <ScrollView>
                                    <Paragraph>
                                        {errorLogContent ||
                                            t("dialog.errorLogNoRecord")}
                                    </Paragraph>
                                </ScrollView>
                            ),
                            cancelText: t("dialog.errorLogKnow"),
                            okText: t("dialog.errorLogCopy"),
                            onOk() {
                                Clipboard.setString(errorLogContent);
                                Toast.success(t("toast.copiedToClipboard"));
                            },
                        });
                    },
                },
                {
                    title: t("basicSettings.developer.playAttempts"),
                    right: undefined,
                    onPress() {
                        showPlayAttemptReport(t);
                    },
                },
                {
                    title: t("basicSettings.developer.copyPlaybackDiagnostic"),
                    right: undefined,
                    async onPress() {
                        try {
                            const diagnosticReport =
                                await buildPlaybackDiagnosticReport();
                            showDialog("SimpleDialog", {
                                title: t("dialog.playbackDiagnosticTitle"),
                                content: (
                                    <ScrollView>
                                        <Paragraph>
                                            {diagnosticReport}
                                        </Paragraph>
                                    </ScrollView>
                                ),
                                cancelText: t("dialog.errorLogKnow"),
                                okText: t("dialog.playbackDiagnosticCopy"),
                                onOk() {
                                    Clipboard.setString(diagnosticReport);
                                    Toast.success(t("toast.copiedToClipboard"));
                                },
                            });
                        } catch (error: any) {
                            Toast.warn(
                                error?.message ||
                                    t("dialog.playbackDiagnosticFailed"),
                            );
                        }
                    },
                },
                {
                    title: t("basicSettings.developer.clearLog"),
                    right: undefined,
                    async onPress() {
                        try {
                            await clearLog();
                            await clearCrashDiagnostics();
                            Toast.success(t("toast.logCleared"));
                        } catch {}
                    },
                },
            ],
        },
    ];

    return (
        <View style={styles.wrapper}>
            <FlatList
                style={styles.headerContainer}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.headerContentContainer}
                horizontal
                data={basicOptions.map(it => it.title)}
                renderItem={({ item, index }) => (
                    <TouchableOpacity
                        onPress={() => jump.start(index)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={item}
                        style={[
                            styles.headerItemStyle,
                            { backgroundColor: colors.placeholder },
                        ]}>
                        <ThemeText
                            fontSize="subTitle"
                            fontWeight="semibold"
                            fontColor="primary">
                            {item}
                        </ThemeText>
                    </TouchableOpacity>
                )}
            />
            <SectionList
                sections={basicOptions}
                renderSectionHeader={({ section }) => (
                    <View style={styles.sectionHeader}>
                        <ThemeText
                            accessibilityRole="header"
                            fontSize="description"
                            fontColor="textSecondary">
                            {section.title}
                        </ThemeText>
                    </View>
                )}
                ref={sectionListRef}
                onScrollToIndexFailed={jump.onFailure}
                onScrollBeginDrag={jump.cancel}
                renderSectionFooter={({ section }) => {
                    return section.footer ?? null;
                }}
                renderItem={({ item, index, section }) => {
                    const checked =
                        "checked" in item
                            ? (item as { checked?: boolean }).checked
                            : undefined;

                    // 一个分区的行拼成一张 iOS 分组卡片
                    return (
                        <GroupedCell
                            position={getCardGroupPosition(
                                index,
                                section.data.length,
                            )}>
                            <GroupedRow
                                title={item.title}
                                accessory={item.right ?? "none"}
                                onPress={item.onPress}
                                accessibilityLabel={item.title}
                                accessibilityState={
                                    checked !== undefined
                                        ? { checked }
                                        : undefined
                                }
                            />
                        </GroupedCell>
                    );
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        width: "100%",
        paddingBottom: rpx(24),
        flex: 1,
    },
    centerText: {
        textAlignVertical: "center",
        maxWidth: rpx(400),
    },
    // iOS 分组标题：卡片上方的灰色小字
    sectionHeader: {
        paddingHorizontal: 32,
        paddingTop: 22,
        paddingBottom: 7,
    },
    headerContainer: {
        flexGrow: 0,
    },
    headerContentContainer: {
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 8,
        gap: 8,
    },
    headerItemStyle: {
        minHeight: 48,
        paddingVertical: 6,
        paddingHorizontal: 14,
        borderRadius: 16,
        justifyContent: "center",
        alignItems: "center",
    },
});

function LyricSetting() {
    /**
     * // Lyric
     *     "lyric.showStatusBarLyric": boolean;
     *     "lyric.topPercent": number;
     *     "lyric.leftPercent": number;
     *     "lyric.align": number;
     *     "lyric.color": string;
     *     "lyric.backgroundColor": string;
     *     "lyric.widthPercent": number;
     *     "lyric.fontSize": number;
     *     "lyric.detailFontSize": number;
     *     "lyric.detailSecondaryFontScale": number;
     *     "lyric.statusBarShowTranslation": boolean;
     *     "lyric.statusBarShowRomanization": boolean;
     *     "lyric.statusBarWordByWord": boolean;
     *     "lyric.showMediaNotificationLyric": boolean;
     *     "lyric.autoSearchLyric": boolean;
     */
    const showStatusBarLyric = useAppConfig("lyric.showStatusBarLyric");
    const showMediaNotificationLyric = useAppConfig(
        "lyric.showMediaNotificationLyric",
    );
    const showLiveUpdateLyric = useAppConfig("lyric.showLiveUpdateLyric");
    const showCarLyric = useAppConfig("lyric.showCarLyric");
    const topPercent = useAppConfig("lyric.topPercent");
    const leftPercent = useAppConfig("lyric.leftPercent");
    const align = useAppConfig("lyric.align");
    const color = useAppConfig("lyric.color");
    const backgroundColor = useAppConfig("lyric.backgroundColor");
    const widthPercent = useAppConfig("lyric.widthPercent");
    const fontSize = useAppConfig("lyric.fontSize");
    const detailSecondaryFontScale = useAppConfig(
        "lyric.detailSecondaryFontScale",
    );
    const detailShowTranslation = PersistStatus.useValue(
        "lyric.showTranslation",
        false,
    );
    const detailShowRomanization = PersistStatus.useValue(
        "lyric.showRomanization",
        false,
    );
    const statusBarShowTranslation = useAppConfig(
        "lyric.statusBarShowTranslation",
    );
    const statusBarShowRomanization = useAppConfig(
        "lyric.statusBarShowRomanization",
    );
    const statusBarWordByWord = useAppConfig("lyric.statusBarWordByWord");
    const enableAutoSearchLyric = useAppConfig("lyric.autoSearchLyric");
    const enableWordByWord = useAppConfig("lyric.enableWordByWord");
    const enableWordByWordFloat = useAppConfig("lyric.enableWordByWordFloat");
    const pureWhiteMode = useAppConfig("lyric.pureWhiteMode");
    const enableBreathingDots = useAppConfig("lyric.enableBreathingDots");

    const colors = useColors();

    const { t } = useI18N();

    const autoSearchLyric = createSwitch(
        t("basicSettings.lyric.autoSearchLyric"),
        "lyric.autoSearchLyric",
        enableAutoSearchLyric ?? false,
    );

    const wordByWordLyric = createSwitch(
        t("basicSettings.lyric.enableWordByWord"),
        "lyric.enableWordByWord",
        enableWordByWord ?? true,
    );

    const wordByWordFloat = createSwitch(
        t("basicSettings.lyric.enableWordByWordFloat"),
        "lyric.enableWordByWordFloat",
        enableWordByWordFloat ?? true,
    );

    const lyricPureWhiteMode = createSwitch(
        t("basicSettings.lyric.pureWhiteMode"),
        "lyric.pureWhiteMode",
        pureWhiteMode ?? true,
    );

    const breathingDots = createSwitch(
        t("basicSettings.lyric.enableBreathingDots"),
        "lyric.enableBreathingDots",
        enableBreathingDots ?? true,
    );

    const detailTranslation = createPersistSwitch(
        t("basicSettings.lyric.detailShowTranslation"),
        "lyric.showTranslation",
        detailShowTranslation ?? false,
    );

    const detailRomanization = createPersistSwitch(
        t("basicSettings.lyric.detailShowRomanization"),
        "lyric.showRomanization",
        detailShowRomanization ?? false,
    );

    const openStatusBarLyric = createSwitch(
        t("basicSettings.lyric.showStatusBarLyric"),
        "lyric.showStatusBarLyric",
        showStatusBarLyric ?? false,
        async newValue => {
            try {
                if (newValue) {
                    const hasPermission =
                        await LyricUtil.checkSystemAlertPermission();

                    if (hasPermission) {
                        const statusBarLyricConfig = {
                            topPercent: Config.getConfig("lyric.topPercent"),
                            leftPercent: Config.getConfig("lyric.leftPercent"),
                            align: Config.getConfig("lyric.align"),
                            color: Config.getConfig("lyric.color"),
                            backgroundColor: Config.getConfig(
                                "lyric.backgroundColor",
                            ),
                            widthPercent:
                                Config.getConfig("lyric.widthPercent"),
                            fontSize: Config.getConfig("lyric.fontSize"),
                        };
                        LyricUtil.showStatusBarLyric(
                            "MusicFree",
                            statusBarLyricConfig ?? {},
                        );
                        Config.setConfig("lyric.showStatusBarLyric", true);
                        lyricManager.refreshNativeNotificationLyric();
                    } else {
                        LyricUtil.requestSystemAlertPermission().finally(() => {
                            Toast.warn(t("toast.noFloatWindowPermission"));
                        });
                    }
                } else {
                    LyricUtil.hideStatusBarLyric();
                    Config.setConfig("lyric.showStatusBarLyric", false);
                    lyricManager.refreshNativeNotificationLyric();
                }
            } catch {}
        },
    );

    const statusBarTranslation = createSwitch(
        t("basicSettings.lyric.statusBarShowTranslation"),
        "lyric.statusBarShowTranslation",
        statusBarShowTranslation ?? false,
        newValue => {
            Config.setConfig("lyric.statusBarShowTranslation", newValue);
            lyricManager.refreshNativeNotificationLyric();
        },
    );

    const statusBarRomanization = createSwitch(
        t("basicSettings.lyric.statusBarShowRomanization"),
        "lyric.statusBarShowRomanization",
        statusBarShowRomanization ?? false,
        newValue => {
            Config.setConfig("lyric.statusBarShowRomanization", newValue);
            lyricManager.refreshNativeNotificationLyric();
        },
    );

    const desktopWordByWord = createSwitch(
        t("basicSettings.lyric.statusBarWordByWord"),
        "lyric.statusBarWordByWord",
        statusBarWordByWord ?? true,
        newValue => {
            Config.setConfig("lyric.statusBarWordByWord", newValue);
            lyricManager.refreshNativeNotificationLyric();
        },
    );

    const mediaNotificationLyric = createSwitch(
        t("basicSettings.lyric.showMediaNotificationLyric"),
        "lyric.showMediaNotificationLyric",
        showMediaNotificationLyric ?? false,
        async newValue => {
            Config.setConfig("lyric.showMediaNotificationLyric", newValue);
            if (newValue) {
                Config.setConfig("lyric.showLiveUpdateLyric", false);
                await LyricUtil.setLiveUpdateLyricEnabled?.(false);
                await LyricUtil.clearLiveUpdateLyricText?.();
                lyricManager.refreshNativeNotificationLyric();
            }
            if (!newValue) {
                await LyricUtil.clearMediaNotificationLyricText?.();
                lyricManager.refreshNativeNotificationLyric();
            }
        },
    );

    // 车载蓝牙歌词和上面两种通知歌词互不影响，不用互斥
    const carLyric = createSwitch(
        t("basicSettings.lyric.showCarLyric"),
        "lyric.showCarLyric",
        showCarLyric ?? false,
        newValue => {
            Config.setConfig("lyric.showCarLyric", newValue);
            lyricManager.refreshNativeNotificationLyric();
        },
    );

    const liveUpdateLyric = createSwitch(
        t("basicSettings.lyric.showLiveUpdateLyric"),
        "lyric.showLiveUpdateLyric",
        showLiveUpdateLyric ?? false,
        async newValue => {
            Config.setConfig("lyric.showLiveUpdateLyric", newValue);
            await LyricUtil.setLiveUpdateLyricEnabled?.(newValue);
            if (newValue) {
                Config.setConfig("lyric.showMediaNotificationLyric", false);
                await LyricUtil.clearMediaNotificationLyricText?.();
                lyricManager.refreshNativeNotificationLyric();
            } else {
                await LyricUtil.clearLiveUpdateLyricText?.();
                lyricManager.refreshNativeNotificationLyric();
            }
        },
    );

    const alignStatusBarLyric = createRadio(
        t("basicSettings.lyric.align"),
        "lyric.align",
        [
            NativeTextAlignment.LEFT,
            NativeTextAlignment.CENTER,
            NativeTextAlignment.RIGHT,
        ],
        align ?? NativeTextAlignment.CENTER,
        {
            [NativeTextAlignment.LEFT]: t("basicSettings.lyric.align.left"),
            [NativeTextAlignment.CENTER]: t("basicSettings.lyric.align.center"),
            [NativeTextAlignment.RIGHT]: t("basicSettings.lyric.align.right"),
        },
        newVal => {
            if (showStatusBarLyric) {
                LyricUtil.setStatusBarLyricAlign(newVal as any);
            }
        },
    );

    const detailSecondaryScale = createRadio(
        t("basicSettings.lyric.detailSecondaryFontScale"),
        "lyric.detailSecondaryFontScale",
        [0.65, 0.75, 0.85, 1],
        detailSecondaryFontScale ?? 0.75,
        {
            "0.65": "65%",
            "0.75": "75%",
            "0.85": "85%",
            "1": "100%",
        },
    );

    return (
        // 歌词设置挂在分区的 footer 里，自己包成一张分组卡片
        <View style={[lyricStyles.card, { backgroundColor: colors.card }]}>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={autoSearchLyric.onPress}>
                <ListItem.Content title={autoSearchLyric.title} />
                {autoSearchLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={wordByWordLyric.onPress}>
                <ListItem.Content title={wordByWordLyric.title} />
                {wordByWordLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={wordByWordFloat.onPress}>
                <ListItem.Content title={wordByWordFloat.title} />
                {wordByWordFloat.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={lyricPureWhiteMode.onPress}>
                <ListItem.Content title={lyricPureWhiteMode.title} />
                {lyricPureWhiteMode.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={breathingDots.onPress}>
                <ListItem.Content title={breathingDots.title} />
                {breathingDots.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={detailTranslation.onPress}>
                <ListItem.Content title={detailTranslation.title} />
                {detailTranslation.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={detailRomanization.onPress}>
                <ListItem.Content title={detailRomanization.title} />
                {detailRomanization.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={openStatusBarLyric.onPress}>
                <ListItem.Content title={openStatusBarLyric.title} />
                {openStatusBarLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={desktopWordByWord.onPress}>
                <ListItem.Content title={desktopWordByWord.title} />
                {desktopWordByWord.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={mediaNotificationLyric.onPress}>
                <ListItem.Content title={mediaNotificationLyric.title} />
                {mediaNotificationLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={liveUpdateLyric.onPress}>
                <ListItem.Content title={liveUpdateLyric.title} />
                {liveUpdateLyric.right}
            </ListItem>
            <ListItem withHorizontalPadding onPress={carLyric.onPress}>
                <ListItem.Content
                    title={carLyric.title}
                    description={t("basicSettings.lyric.showCarLyric.desc")}
                />
                {carLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={statusBarTranslation.onPress}>
                <ListItem.Content title={statusBarTranslation.title} />
                {statusBarTranslation.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={statusBarRomanization.onPress}>
                <ListItem.Content title={statusBarRomanization.title} />
                {statusBarRomanization.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={detailSecondaryScale.onPress}>
                <ListItem.Content title={detailSecondaryScale.title} />
                {detailSecondaryScale.right}
            </ListItem>
            <View style={lyricStyles.sliderContainer}>
                <ThemeText>
                    {t("basicSettings.lyric.leftRightDistance")}
                </ThemeText>
                <Slider
                    style={lyricStyles.slider}
                    minimumTrackTintColor={colors.primary}
                    maximumTrackTintColor={colors.text ?? "#999999"}
                    thumbTintColor={colors.primary}
                    minimumValue={0}
                    step={0.01}
                    value={leftPercent ?? 0.5}
                    maximumValue={1}
                    onValueChange={val => {
                        if (showStatusBarLyric) {
                            LyricUtil.setStatusBarLyricLeft(val);
                        }
                    }}
                    onSlidingComplete={val => {
                        Config.setConfig("lyric.leftPercent", val);
                    }}
                />
            </View>
            <View style={lyricStyles.sliderContainer}>
                <ThemeText>
                    {t("basicSettings.lyric.topBottomDistance")}
                </ThemeText>
                <Slider
                    style={lyricStyles.slider}
                    minimumTrackTintColor={colors.primary}
                    maximumTrackTintColor={colors.text ?? "#999999"}
                    thumbTintColor={colors.primary}
                    minimumValue={0}
                    value={topPercent ?? 0}
                    step={0.01}
                    maximumValue={1}
                    onValueChange={val => {
                        if (showStatusBarLyric) {
                            LyricUtil.setStatusBarLyricTop(val);
                        }
                    }}
                    onSlidingComplete={val => {
                        Config.setConfig("lyric.topPercent", val);
                    }}
                />
            </View>
            <View style={lyricStyles.sliderContainer}>
                <ThemeText>{t("basicSettings.lyric.width")}</ThemeText>
                <Slider
                    style={lyricStyles.slider}
                    minimumTrackTintColor={colors.primary}
                    maximumTrackTintColor={colors.text ?? "#999999"}
                    thumbTintColor={colors.primary}
                    minimumValue={0}
                    step={0.01}
                    value={widthPercent ?? 0.5}
                    maximumValue={1}
                    onValueChange={val => {
                        if (showStatusBarLyric) {
                            LyricUtil.setStatusBarLyricWidth(val);
                        }
                    }}
                    onSlidingComplete={val => {
                        Config.setConfig("lyric.widthPercent", val);
                    }}
                />
            </View>
            <View style={lyricStyles.sliderContainer}>
                <ThemeText>{t("basicSettings.lyric.fontSize")}</ThemeText>
                <Slider
                    style={lyricStyles.slider}
                    minimumTrackTintColor={colors.primary}
                    maximumTrackTintColor={colors.text ?? "#999999"}
                    thumbTintColor={colors.primary}
                    minimumValue={Math.round(rpx(18))}
                    step={0.5}
                    maximumValue={Math.round(rpx(56))}
                    value={fontSize ?? Math.round(rpx(24))}
                    onValueChange={val => {
                        if (showStatusBarLyric) {
                            LyricUtil.setStatusBarLyricFontSize(val);
                        }
                    }}
                    onSlidingComplete={val => {
                        Config.setConfig("lyric.fontSize", val);
                    }}
                />
            </View>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={alignStatusBarLyric.onPress}>
                <ListItem.Content title={alignStatusBarLyric.title} />
                {alignStatusBarLyric.right}
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={() => {
                    showPanel("ColorPicker", {
                        closePanelWhenSelected: true,
                        defaultColor: color ?? "transparent",
                        onSelected(color) {
                            if (showStatusBarLyric) {
                                const colorStr = color.hexa();
                                LyricUtil.setStatusBarColors(colorStr, null);
                                Config.setConfig("lyric.color", colorStr);
                            }
                        },
                    });
                }}>
                <ListItem.Content title={t("basicSettings.lyric.textColor")} />
                <ColorBlock color={color ?? "#FFE9D2FF"} />
            </ListItem>
            <ListItem
                withHorizontalPadding
                heightType="small"
                onPress={() => {
                    showPanel("ColorPicker", {
                        closePanelWhenSelected: true,
                        defaultColor: backgroundColor ?? "transparent",
                        onSelected(color) {
                            if (showStatusBarLyric) {
                                const colorStr = color.hexa();
                                LyricUtil.setStatusBarColors(null, colorStr);
                                Config.setConfig(
                                    "lyric.backgroundColor",
                                    colorStr,
                                );
                            }
                        },
                    });
                }}>
                <ListItem.Content
                    title={t("basicSettings.lyric.backgroundColor")}
                />
                <ColorBlock color={backgroundColor ?? "#84888153"} />
            </ListItem>
        </View>
    );
}

const lyricStyles = StyleSheet.create({
    card: {
        marginHorizontal: 16,
        borderRadius: 14,
        overflow: "hidden",
    },
    slider: {
        flex: 1,
        marginLeft: rpx(24),
    },
    sliderContainer: {
        minHeight: Math.max(48, rpx(96)),
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: rpx(24),
    },
});
