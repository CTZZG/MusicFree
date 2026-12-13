import type { ResumeMode, SortType } from "@/constants/commonConst.ts";
import type { CustomizedColors } from "@/hooks/useColors";
import type { ILocalMusicScanPolicy } from "@/core/localMusicScanPolicy";
import type { LibraryPlaylistOrganization } from "@/core/libraryPlaylistOrganization";
import type { EqualizerConfig } from "@/core/playerAdapter/equalizer";
import type { ReplayGainMode } from "@/core/playerAdapter/replayGain";

export interface IAppConfigProperties {
    $schema: "2";
    // Basic
    "basic.autoPlayWhenAppStart": boolean;
    "basic.useCelluarNetworkPlay": boolean;
    "basic.useCelluarNetworkDownload": boolean;
    "basic.allowInsecureMediaPlayback": boolean;
    "basic.allowPluginInsecureHttp": boolean;
    "basic.maxDownload": number;
    "basic.clickMusicInSearch": "playMusic" | "playMusicAndReplace";
    "basic.clickMusicInAlbum": "playAlbum" | "playMusic";
    "basic.downloadPath": string;
    "basic.notInterrupt": boolean;
    "basic.tempRemoteDuck": "pause" | "lowerVolume";
    "basic.tempRemoteDuckVolume": 0.3 | 0.5 | 0.8;
    "basic.autoStopWhenError": boolean;
    "basic.pluginCacheControl": string;
    "basic.maxCacheSize": number;
    "basic.defaultPlayQuality": IMusic.IQualityKey;
    "basic.playQualityOrder": "asc" | "desc";
    "basic.defaultDownloadQuality": IMusic.IQualityKey;
    "basic.downloadQualityOrder": "asc" | "desc";
    "basic.tryRememberedSourceWhenDownloadFail": boolean;
    "basic.musicDetailDefault": "album" | "lyric";
    "basic.musicDetailAwake": boolean;
    "basic.musicDetailImmersiveMode": boolean;
    "basic.maxHistoryLen": number;
    "basic.autoUpdatePlugin": boolean;
    "basic.notCheckPluginVersion": boolean;
    "basic.lazyLoadPlugin": boolean;
    "basic.associateLyricType": "input" | "search";
    "basic.showExitOnNotification": boolean;
    "basic.musicOrderInLocalSheet": SortType;
    "basic.tryChangeSourceWhenPlayFail": boolean;
    // 切歌淡入淡出：上一首末尾淡出、下一首开头淡入（不是真正的重叠交叉淡化）
    "basic.crossfadeEnabled": boolean;
    "basic.crossfadeSeconds": number;
    // 音量平衡：按歌曲文件里的 ReplayGain 标签调整音量，默认关
    "basic.equalizer": EqualizerConfig;
    "basic.replayGain": ReplayGainMode;
    "basic.qualityKeysList": string[];
    "basic.qualityTranslations": Record<string, string>;
    "basic.qualityAbbreviations": Record<string, string>;
    "basic.fileNamingType": "preset" | "custom";
    "basic.fileNamingPreset": IFileNaming.IPresetTemplate;
    "basic.fileNamingCustom": string;
    "basic.fileNamingMaxLength": number;
    "basic.fileNamingShowQuality": boolean;
    "basic.writeMetadata": boolean;
    "basic.writeMetadataCover": boolean;
    "basic.writeMetadataLyric": boolean;
    "basic.writeMetadataExtended": boolean;
    "basic.lyricOrder": ("original" | "translation" | "romanization")[];
    "basic.enableWordByWordLyric": boolean;
    "basic.downloadLyricFile": boolean;
    "basic.lyricFileFormat": "lrc" | "txt";

    // Local music
    "localMusic.scanPolicy": ILocalMusicScanPolicy;

    // Library
    "library.playlistView": "grid" | "list";
    "library.playlistOrganization": LibraryPlaylistOrganization;

    // Lyric
    "lyric.showStatusBarLyric": boolean;
    "lyric.showMediaNotificationLyric": boolean;
    "lyric.showLiveUpdateLyric": boolean;
    // 车载蓝牙歌词：连着蓝牙音频或 Android Auto 时，把当前这句放进媒体会话的歌名
    "lyric.showCarLyric": boolean;
    "lyric.topPercent": number;
    "lyric.leftPercent": number;
    "lyric.align": number;
    "lyric.color": string;
    "lyric.backgroundColor": string;
    "lyric.widthPercent": number;
    "lyric.fontSize": number;
    "lyric.detailFontSize": number;
    "lyric.detailSecondaryFontScale": number;
    "lyric.statusBarShowTranslation": boolean;
    "lyric.statusBarShowRomanization": boolean;
    "lyric.statusBarWordByWord": boolean;
    "lyric.autoSearchLyric": boolean;
    "lyric.enableWordByWord": boolean;
    "lyric.enableWordByWordFloat": boolean;
    "lyric.pureWhiteMode": boolean;
    "lyric.enableBreathingDots": boolean;

    // Theme
    "theme.background": string;
    "theme.backgroundOpacity": number;
    "theme.backgroundBlur": number;
    "theme.colors": CustomizedColors;
    "theme.customColors"?: CustomizedColors;
    "theme.followSystem": boolean;
    "theme.selectedTheme": string;
    "theme.musicBarLiquidGlass": boolean;
    "theme.coverStyle": "square" | "circle" | "hero";
    "theme.useEnhancedHome": boolean;
    "theme.hideHomeDiscovery": boolean;
    "theme.hideHomeHeroCard": boolean;
    "theme.hideHomeRecentListening": boolean;
    "theme.hideHomeOperations": boolean;
    /** 首页“推荐歌单 / 榜单”使用的插件名；为空时取排序第一个可用插件 */
    "theme.homeDiscoverySource": string;
    "theme.homeSectionOrder": string[];

    // Last.fm scrobbling（api_secret 与 session key 存在系统安全存储里，不落这里）
    "lastfm.enabled": boolean;
    "lastfm.apiKey": string;
    "lastfm.username": string;
    "lastfm.nowPlaying": boolean;

    // Backup
    "backup.resumeMode": ResumeMode;

    // Plugin
    "plugin.subscribeUrl": string;

    // WebDAV
    "webdav.url": string;
    "webdav.username": string;
    "webdav.autoBackupInterval": "off" | "daily" | "weekly";
    "webdav.autoBackupWifiOnly": boolean;

    // Debug（保持嵌套结构）
    "debug.errorLog": boolean;
    "debug.traceLog": boolean;
    "debug.devLog": boolean;
    "debug.disableTelemetry": boolean;
}

export type AppConfigPropertyKey = keyof IAppConfigProperties;

export interface IAppConfig<
    T extends IAppConfigProperties = IAppConfigProperties,
> {
    setup(): Promise<void>;

    setConfig<K extends keyof T>(key: K, value?: T[K]): void;

    getConfig<K extends keyof T>(key: K): T[K] | undefined;
    onConfigChanged?(key: keyof T, listener: () => void): {remove(): void};
}
