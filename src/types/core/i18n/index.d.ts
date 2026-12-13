// 国际化语言数据接口定义
export interface ILanguageData {
    "lastfm.authorizeExpired": string;
    "home.firstListen": string;
    "home.addSource": string;
    "home.importLink": string;
    "pluginSetting.subscription.emptyTitle": string;
    "pluginSetting.subscription.emptyHint": string;
    "pluginSetting.subscription.copyUrl": string;
    "playbackRecovery.missing": string;
    "playbackRecovery.enable": string;
    "playbackRecovery.sources": string;
    "dialog.saving": string;
    "musicList.selection.remove": string;
    "musicList.selection.confirm": string;
    "musicList.selection.removeFailed": string;
    "network.downloadBlocked": string;
    "network.playBlocked": string;
    "network.mobile": string;
    "network.retryDownload": string;
    "localMusic.removeFromLibrary": string;
    "localMusic.inLibrary": string;
    "localMusic.deleteOriginalFile": string;
    "localMusic.deleteAppFile": string;
    "localMusic.confirmDeleteOriginal": string;
    "localMusic.confirmDeleteDownload": string;
    "localMusic.fileChanged": string;
    "download.queueAdded": string;
    "download.queueMixed": string;
    "download.queueExisting": string;
    "lyricEditor.readError": string;
    "lyricEditor.timeOrder": string;
    "lyricEditor.saveFailed": string;
    "lyricEditor.earlier": string;
    "lyricEditor.later": string;
    "backupAndResume.copyFailedTitle": string;
    "backupAndResume.copyRisk": string;
    "backupAndResume.copyRiskAppend": string;
    "backupAndResume.retryCopy": string;
    "backupAndResume.skipCopy": string;
    "backupAndResume.resumedWithoutCopy": string;
    "musicVideo.controls": string;
    "musicVideo.title": string;
    "musicVideo.browse": string;
    "musicVideo.watch": string;
    "musicVideo.retry": string;
    "musicVideo.empty": string;
    "musicVideo.failed": string;
    "musicVideo.returnFailed": string;
    "musicVideo.checkpointUnavailable": string;
    "musicVideo.networkHeld": string;
    "musicVideo.resumeOnMobile": string;
    "musicVideo.returnToSong": string;
    "musicVideo.returning": string;
    "musicVideo.quality": string;
    "musicVideo.options": string;
    "musicVideo.mobileTitle": string;
    "musicVideo.mobileContent": string;
    "musicVideo.mobileDisabled": string;
    "musicVideo.approveOnce": string;
    "musicVideo.restartTitle": string;
    "musicVideo.restartContent": string;
    "musicVideo.restart": string;
    "musicVideo.loadingVideo": string;
    "musicVideo.fullscreen": string;
    "musicVideo.exitFullscreen": string;
    "musicVideo.surface": string;
    "musicVideo.backgroundNotice": string;
    "musicVideo.audioOnly": string;
    "musicVideo.noLyrics": string;
    "musicVideo.provider": string;
    "musicVideo.labelQuality": string;

    "storage.readFailed.title": string;
    "storage.readFailed.message": string;
    "storage.readFailed.retry": string;
    "backupAndResume.includesPreferences": string;
    "backupAndResume.report.preferences": string;
    "backupAndResume.contentsNote": string;
    "backupAndResume.persistenceFailed": string;
    "backupAndResume.incomplete": string;
    // 通用词汇
    "common.setting": string; // 设置
    "common.language": string; // 语言
    "common.theme": string; // 主题
    "panel.timingClose.extend": string;
    "panel.timingClose.waitingForEnd": string;
    "lyricEditor.discard": string;
    "lyricEditor.discardAction": string;
    "lyricEditor.loadFailed": string;
    "backupAndResume.importOriginal": string;
    "backupAndResume.expectedOriginalFile": string;
    "backupAndResume.upstreamPreview": string;
    "backupAndResume.legacyPath": string;
    "common.cancel": string; // 取消
    "common.about": string; // 关于
    "common.batchEdit": string; // 批量编辑
    "common.selectAll": string; // 全选
    "common.unselectAll": string; // 全不选
    "common.save": string; // 保存
    "common.notSave": string; // 不保存
    "common.download": string; // 下载
    "common.add": string; // 添加
    "common.play": string; // 播放
    "common.delete": string; // 删除
    "common.unknownName": string; // 未知名称
    "common.default": string; // 默认
    "common.search": string; // 搜索
    "common.clear": string; // 清除
    "common.singleMusic": string; // 单曲
    "common.album": string; // 专辑
    "common.artist": string; // 艺术家
    "common.sheet": string; // 歌单
    "common.done": string; // 完成
    "common.edit": string; // 编辑
    "common.local": string; // 本地
    "common.sure": string; // 确定
    "common.confirm": string; // 确认
    "common.view": string; // 查看
    "common.open": string; // 打开
    "common.username": string; // 用户名
    "common.password": string; // 密码
    "common.cover": string; // 封面
    "common.name": string; // 名称
    "common.comment": string; // 评论
    "common.sortableItem": string; // 可排序项位置
    "common.sortableItemHint": string; // 可排序项操作提示
    "common.sortableMoveUp": string; // 上移排序项
    "common.sortableMoveDown": string; // 下移排序项
    "common.sortableMoveToTop": string; // 排序项移到顶部
    "common.sortableMoveToBottom": string; // 排序项移到底部
    "common.sortableItemMoved": string; // 排序项移动结果
    "common.emptyList": string; // 空列表
    "common.loading": string; // 加载中
    "common.error": string; // 出错
    "common.clickToRetry": string; // 点击重试
    "common.failToLoad": string; // 加载失败
    "common.listReachEnd": string; // 列表到底

    // 侧边栏相关
    "sidebar.basicSettings": string; // 基本设置
    "sidebar.pluginManagement": string; // 插件管理
    "sidebar.themeSettings": string; // 主题设置
    "sidebar.scheduleClose": string; // 定时关闭
    "sidebar.backupAndResume": string; // 备份与恢复
    "sidebar.permissionManagement": string; // 权限管理
    "sidebar.checkUpdate": string; // 检查更新
    "sidebar.backToDesktop": string; // 返回桌面
    "sidebar.exitApp": string; // 退出应用
    "sidebar.languageSettings": string; // 语言设置
    "tabs.home": string; // 底部标签：首页
    "tabs.library": string; // 底部标签：资料库
    "library.downloadingCount": string; // 资料库：正在下载的数量
    "library.switchToList": string; // 切换到歌单列表
    "library.switchToGrid": string; // 切换到歌单网格
    "settingsHome.versionLine": string; // 设置页应用卡片：版本与检查更新
    "settingsHome.section.common": string; // 设置页分组：常用
    "settingsHome.section.general": string; // 设置页分组：通用
    "settingsHome.section.pluginsAndData": string; // 设置页分组：插件与数据
    "settingsHome.pluginCount": string; // 设置页：已安装插件数量
    "settingsHome.scheduleClose.off": string; // 设置页：定时关闭未开启
    "about.versionLine": string; // 关于页：版本与构建号
    "about.checkUpdate": string; // 关于页：检查更新
    "about.releases": string; // 关于页：本仓库的历史版本（GitHub Releases）
    "about.sourceCode": string; // 关于页：本仓库的源代码
    "about.section.credits": string; // 关于页分组：致谢
    "about.upstreamAuthor": string; // 关于页：上游 MusicFree 的作者
    "about.licenseNotice": string; // 关于页：修改版与开源协议声明
    "about.section.build": string; // 关于页分组：构建信息
    "about.build.version": string; // 关于页：构建版本
    "about.build.commit": string; // 关于页：构建所用的提交
    "about.build.date": string; // 关于页：构建时间
    "about.build.signing": string; // 关于页：安装包签名
    "about.build.signed": string; // 关于页：已用发布密钥签名
    "about.build.unsigned": string; // 关于页：未签名
    "about.build.player": string; // 关于页：播放内核
    "about.build.runtime": string; // 关于页：主要依赖版本
    "about.build.run": string; // 关于页：打开构建记录
    "about.build.copy": string; // 关于页：复制构建信息
    "about.pluginNotice": string; // 关于页：插件说明

    // 检查更新相关
    "checkUpdate.error.latestVersion": string; // 当前已是最新版本
    "checkUpdate.error.failed": string; // 检查更新失败，请稍后再试

    // 首页相关
    "home.recommendSheet": string; // 推荐歌单
    "home.topList": string; // 榜单
    "home.playHistory": string; // 播放历史
    "home.localMusic": string; // 本地音乐
    "home.myPlaylists": string; // 我的歌单
    "home.starredPlaylists": string; // 我喜欢的歌单
    "home.newPlaylist.a11y": string; // 新建歌单
    "home.managePlaylists.a11y": string; // 管理歌单
    "home.managePlaylists.short": string; // 歌单管理
    "home.playlistManagement.a11y": string; // 歌单管理
    "home.importPlaylist.a11y": string; // 导入歌单
    "home.playById.a11y": string; // 通过ID播放
    "home.myPlaylistsCount.a11y": string; // 我的歌单数量
    "home.starredPlaylistsCount.a11y": string; // 我喜欢的歌单数量
    "home.songCount": string; // 歌曲数量
    "home.clickToSearch": string; // 点击搜索
    "home.subtitle": string; // 首页大标题下的副标题
    "home.seeAll": string; // 首页分区右侧的“全部”
    "home.discoverySource": string; // 首页推荐歌单与榜单的音源选择
    "home.discoverySource.a11y": string; // 音源切换按钮读屏文字
    "common.retry": string; // 重试
    "home.allSources": string; // 全部源
    "home.continueListening": string; // 继续听
    "home.recentListening": string; // 最近播放
    "home.musicSources": string; // 音乐源
    "home.enabledSourceCount": string; // 已启用插件源数量
    "home.manageSources": string; // 管理音乐源
    "home.manageSources.short": string; // 音乐源
    "home.quickAccess": string; // 快捷入口
    "home.scanLocal": string; // 扫描本地
    "home.playById.short": string; // 播放ID
    "home.multiSourceSearch": string; // 多源搜索
    "home.sourceSupportedCount": string; // 可搜索源数量
    "home.favoriteSheet": string; // 我喜欢
    "home.localMusicShort": string; // 本地
    "home.starredShort": string; // 收藏
    "home.smartSheets": string; // 智能歌单
    "home.downloadQueueCount": string; // 下载队列数量
    "home.sourceCapability.search": string; // 搜索
    "home.sourceCapability.source": string; // 音源
    "home.sourceCapability.lyric": string; // 歌词
    "home.sourceCapability.wordLyric": string; // 逐字
    "home.sourceCapability.topList": string; // 榜单
    "home.sourceCapability.recommend": string; // 推荐
    "home.sourceCapability.album": string; // 专辑
    "home.sourceCapability.artist": string; // 歌手
    "home.sourceCapability.import": string; // 导入
    "home.sourceCapability.comment": string; // 评论

    // 对话框相关
    "dialog.deleteSheetTitle": string; // 删除歌单
    "dialog.deleteSheetContent": string; // 确定删除该歌单吗？

    "dialog.loading.reinitializeTrackPlayer": string;

    // 提示消息相关
    "toast.deleteSuccess": string; // 删除成功
    "toast.hasStarred": string; // 已收藏歌单
    "toast.hasUnstarred": string; // 已取消收藏歌单
    "toast.importSuccess": string; // 导入成功
    "toast.saveSuccess": string; // 保存成功
    "toast.syncSuccess": string; // 同步成功
    "toast.syncFail": string; // 同步失败
    "toast.sortHasBeenUpdated": string; // 排序已更新
    "toast.currentQualityNotAvailableForCurrentMusic": string; // 当前音乐的质量在此设备上不可用
    "library.searchPlaylists": string;
    "library.noMatchingPlaylists": string;
    "library.managePlaylist": string;
    "library.pinPlaylist": string;
    "library.unpinPlaylist": string;
    "library.pinned": string;
    "library.assignGroup": string;
    "library.allGroups": string;
    "library.ungrouped": string;
    "library.newGroup": string;
    "library.groupName": string;
    "library.groupPlaylist": string;
    "library.groupNameRequired": string;
    "library.noPlaylists": string;
    "panel.setFontSize.description": string;
    "panel.setFontSize.preview": string;
    "panel.setFontSize.previewLabel": string;
    "panel.setFontSize.reset": string;
    "panel.setFontSize.sliderLabel": string;
    "panel.playList.edit": string;
    "panel.playList.moveUp": string;
    "panel.playList.moveDown": string;
    "panel.playList.moveNext": string;
    "panel.playList.remove": string;
    "panel.playList.undo": string;
    "panel.playList.removed": string;
    "panel.playList.cleared": string;
    "panel.playList.undoHint": string;
    "searchPage.allMusic": string;
    "searchPage.allMusicHint": string;
    "searchPage.allMusicMore": string;
    "searchPage.otherSources": string;
    "searchPage.sourceSeparator": string;
    "searchPage.chooseSourceHeader": string;
    "toast.mediaSourceAccessDenied": string;
    "playbackRecovery.title": string;
    "playbackRecovery.actions": string;
    "playbackRecovery.chooseQuality": string;
    "playbackRecovery.otherSource": string;
    "playbackRecovery.pluginSettings": string;
    "playbackRecovery.accessHint": string;
    "panel.musicQuality.current": string;
    "toast.mediaSourceUnavailable": string; // 音源不可用
    "toast.mediaSourceNetworkError": string; // 音源网络请求失败
    "toast.mediaSourcePluginError": string; // 音源插件错误
    "toast.mediaSourceInvalidUrl": string; // 音源 URL 无效
    "toast.mediaSourcePolicyBlocked": string; // 音源被网络策略阻止
    "toast.mediaSourceEncryptedUnsupported": string; // 加密音源格式不受支持
    "toast.mediaSourceRejected": string; // 音源未通过校验
    "toast.mediaSourceBackendError": string; // 播放器无法加载音源
    "toast.commmentNotAvaliableForCurrentMusic": string; // 当前音乐无法进行评论
    "toast.addToNextPlay": string; // 添加到下一曲
    "toast.beginDownload": string; // 开始下载
    "toast.rememberToSave": string; // 请记得保存

    // 本地音乐相关
    "localMusic.title": string; // 本地歌曲页标题
    "localMusic.scanLocalMusic": string; // 扫描本地音乐
    "localMusic.scanSystemLibrary": string; // 扫描系统音乐库
    "localMusic.scanFolder": string; // 选择文件夹扫描
    "localMusic.scanFailed": string; // 扫描本地音乐失败
    "localMusic.audioPermissionRequired": string; // 需要音频媒体读取权限
    "localMusic.audioPermissionRequiredForPlayback": string; // 播放本地歌曲需要授权
    "localMusic.folderPermissionRequired": string; // 文件夹访问权限失效
    "localMusic.beginScan": string; // 开始扫描
    "localMusic.downloadList": string; // 下载列表
    "localMusic.scanSettings.title": string; // 扫描设置
    "localMusic.scanSettings.affectsFutureScans": string; // 扫描设置生效范围
    "localMusic.scanSettings.minDuration": string; // 最短音频时长
    "localMusic.scanSettings.minFileSize": string; // 最小文件大小
    "localMusic.scanSettings.filterSystemSounds": string; // 过滤系统提示音
    "localMusic.scanSettings.filterSystemSoundsDescription": string; // 系统提示音过滤说明
    "localMusic.scanSettings.noLimit": string; // 不限制
    "localMusic.scanSettings.seconds": string; // 秒数
    "localMusic.scanSettings.kilobytes": string; // KB
    "localMusic.scanSettings.megabytes": string; // MB
    "localMusic.scanResult.summary": string; // 扫描摘要
    "localMusic.scanProgress.discovering": string; // 发现扫描文件
    "localMusic.scanProgress.filtering": string; // 应用扫描策略
    "localMusic.scanProgress.reading-metadata": string; // 读取元数据
    "localMusic.scanProgress.merging": string; // 合并本地音乐
    "localMusic.scanProgress.complete": string; // 扫描完成
    "localMusic.scanResult.title": string; // 扫描结果页标题
    "localMusic.scanResult.metrics": string; // 扫描性能与缓存摘要
    "localMusic.scanResult.reason.fileSize": string; // 文件体积过滤原因
    "localMusic.scanResult.reason.duration": string; // 时长过滤原因
    "localMusic.scanResult.reason.systemSound": string; // 系统提示音过滤原因
    "localMusic.scanResult.filtered": string; // 被过滤文件标题
    "localMusic.scanResult.importFiltered": string; // 恢复导入过滤项
    "localMusic.scanResult.warnings": string; // 元数据警告标题
    "localMusic.scanResult.warningExplanation": string; // 元数据警告说明
    "localMusic.scanResult.retryWarnings": string; // 重试元数据警告项
    "localMusic.scanResult.noIssues": string; // 扫描结果无问题
    "localMusic.sourceFilter.all": string; // 全部来源
    "localMusic.view.songs": string; // 全部歌曲
    "localMusic.view.artists": string; // 歌手
    "localMusic.view.albums": string; // 专辑
    "localMusic.view.folders": string; // 文件夹
    "localMusic.view.downloaded": string; // 已下载
    "localMusic.view.missing": string; // 缺失
    "localMusic.view.hidden": string; // 已隐藏
    "localMusic.group.songCount": string; // 歌曲数量
    "localMusic.unknownArtist": string; // 未知歌手
    "localMusic.unknownAlbum": string; // 未知专辑
    "localMusic.unknownFolder": string; // 未知文件夹
    "localMusic.fileMissing": string; // 文件不存在
    "localMusic.fileMissingTapHint": string; // 文件不存在点击提示
    "localMusic.hideMusic": string; // 隐藏歌曲
    "localMusic.unhideMusic": string; // 取消隐藏歌曲
    "localMusic.hideFolder": string; // 隐藏文件夹
    "localMusic.hideFolderConfirm": string; // 隐藏文件夹确认
    "localMusic.hiddenFolder": string; // 隐藏文件夹
    "localMusic.hideSuccess": string; // 隐藏成功
    "localMusic.unhideSuccess": string; // 取消隐藏成功
    "localMusic.relocateFile": string; // 重新定位文件
    "localMusic.relocateFileAction": string; // 使用此文件
    "localMusic.relocateSuccess": string; // 重新定位成功
    "localMusic.relocateFailed": string; // 重新定位失败
    "localMusic.relocateMismatchTitle": string; // 重新定位不匹配确认标题
    "localMusic.relocateMismatchContent": string; // 重新定位不匹配确认内容
    "localMusic.relocateMismatchConfirm": string; // 重新定位不匹配确认按钮
    "localMusic.artistFilter.all": string; // 全部歌手
    "localMusic.albumFilter.all": string; // 全部专辑
    "localMusic.fileStatusFilter.title": string; // 文件状态
    "localMusic.fileStatusFilter.all": string; // 全部文件状态
    "localMusic.fileStatusFilter.exists": string; // 文件存在
    "localMusic.fileStatusFilter.missing": string; // 文件不存在
    "localMusic.fileStatusFilter.unknown": string; // 状态未知
    "localMusic.librarySummary": string; // 本地音乐列表显示数量
    "localMusic.fileStatusSummary": string; // 文件状态摘要
    "localMusic.sort.title": string; // 本地音乐排序
    "localMusic.sort.default": string; // 本地音乐默认顺序
    "localMusic.sort.byTitle": string; // 本地音乐按歌曲名排序
    "localMusic.sort.byArtist": string; // 本地音乐按歌手名排序
    "localMusic.sort.byAlbum": string; // 本地音乐按专辑名排序
    "localMusic.sort.byFolder": string; // 本地音乐按文件夹排序
    "localMusic.sort.bySource": string; // 本地音乐按来源排序
    "localMusic.clearFilters": string; // 清除本地音乐筛选
    "localMusic.metadataStatus.success": string; // 元数据已写入
    "localMusic.metadataStatus.failed": string; // 元数据失败
    "localMusic.metadataStatus.skipped": string; // 元数据未写入
    "localMusic.lyricFileStatus.success": string; // 歌词已写入
    "localMusic.lyricFileStatus.failed": string; // 歌词失败

    // 歌词相关
    "lyric.lyricLinkedFrom": string; // 歌词来自
    "lyric.unlinkLyric": string; // 取消链接歌词
    "lyric.noLyric": string; // 暂无歌词
    "lyric.a11y.position": string; // 歌词行位置
    "lyric.a11y.current": string; // 当前歌词
    "lyric.a11y.emptyLine": string; // 空歌词行
    "lyric.a11y.timestamp": string; // 歌词时间
    "lyric.a11y.seekHint": string; // 歌词跳转提示
    "lyric.noTranslation": string; // 当前歌曲无翻译
    "lyric.noRomanization": string; // 当前歌曲无音译
    "lyric.searchLyric": string; // 搜索歌词
    "lyric.source.plugin": string; // 插件歌词来源
    "lyric.source.local": string; // 本地歌词来源
    "lyric.source.cache": string; // 缓存歌词来源
    "lyric.source.autoSearch": string; // 自动搜索歌词来源
    "lyric.noLyricReason.noCurrentMusic": string; // 当前无播放歌曲
    "lyric.noLyricReason.pluginNotFound": string; // 歌词插件不存在
    "lyric.noLyricReason.pluginNotSupported": string; // 插件不支持歌词
    "lyric.noLyricReason.pluginEmpty": string; // 插件返回空歌词
    "lyric.noLyricReason.autoSearchEmpty": string; // 自动搜索无歌词
    "lyric.noLyricReason.parseFailed": string; // 歌词解析失败
    "lyric.noLyricReason.timeout": string; // 歌词获取超时
    "lyric.noLyricReason.unknown": string; // 未知无歌词原因

    // 不喜欢歌曲与稍后播放
    "lastfm.title": string; // Last.fm
    "lastfm.account": string; // 账号
    "lastfm.status": string; // 当前状态
    "lastfm.status.notConfigured": string; // 尚未填写 API Key / Secret
    "lastfm.status.notAuthorized": string; // 已配置，但还没有授权账号
    "lastfm.status.authorized": string; // 已授权：{{username}}
    "lastfm.credentials": string; // API Key / Secret
    "lastfm.credentialsDesc": string; // 申请提示
    "lastfm.credentialsHint": string; // API key 输入提示
    "lastfm.secretStoredHint": string; // 留空保持不变
    "lastfm.secretMissingHint": string; // 尚未保存 Secret
    "lastfm.apiKeyRequired": string; // API Key 不能为空
    "lastfm.saveFailed": string; // 保存失败
    "lastfm.authorizeStep1": string; // 第一步
    "lastfm.authorizeStep1Desc": string; // 第一步说明
    "lastfm.authorizeStep2": string; // 第二步
    "lastfm.authorizeStep2Desc": string; // 第二步说明
    "lastfm.authorizeOpened": string; // 已打开授权页面
    "lastfm.authorizeSuccess": string; // 授权成功：{{username}}
    "lastfm.authorizeFailed": string; // 授权失败
    "lastfm.signOut": string; // 注销 Last.fm 账号
    "lastfm.signOutConfirm": string; // 注销确认
    "lastfm.signOutDone": string; // 已注销
    "lastfm.scrobbling": string; // 听歌记录
    "lastfm.enabled": string; // 启用 Last.fm 听歌记录
    "lastfm.enabledDesc": string; // 判定规则说明
    "lastfm.nowPlaying": string; // 上报「正在播放」
    "lastfm.pending": string; // 待上传记录
    "lastfm.pendingDesc": string; // {{count}} 条待上传
    "lastfm.flushDone": string; // 上传完成
    "lastfm.flushFailed": string; // 上传失败
    "lastfm.clearPending": string; // 清空待上传记录
    "lastfm.clearPendingConfirm": string; // 清空确认
    "dislikeMusic.title": string; // 不喜欢歌曲
    "dislikeMusic.manage": string; // 不喜欢歌曲管理
    "dislikeMusic.empty": string; // 无不喜欢规则
    "dislikeMusic.ruleType.music": string; // 单曲规则
    "dislikeMusic.ruleType.artist-title": string; // 歌手与歌曲规则
    "dislikeMusic.ruleType.artist": string; // 歌手规则
    "dislikeMusic.addMusicRule": string; // 不喜欢这首歌
    "dislikeMusic.addArtistTitleRule": string; // 不喜欢该歌手这首歌
    "dislikeMusic.addArtistRule": string; // 不喜欢该歌手
    "dislikeMusic.removeMatchedRules": string; // 取消不喜欢
    "dislikeMusic.added": string; // 添加不喜欢成功
    "dislikeMusic.removed": string; // 取消不喜欢成功
    "dislikeMusic.addFailed": string; // 添加不喜欢失败
    "dislikeMusic.skipped": string; // 已跳过不喜欢歌曲
    "dislikeMusic.noPlayableMusic": string; // 没有可播放歌曲
    "playLater.title": string; // 稍后播放
    "playLater.add": string; // 添加到稍后播放
    "playLater.empty": string; // 稍后播放空列表
    "playLater.clear": string; // 清空稍后播放
    "playLater.added": string; // 添加到稍后播放成功

    // 音乐列表编辑器相关
    "musicListEditor.selectMusicCount": string; // 选择的音乐数量
    "musicListEditor.addToNextPlay": string; // 添加到下一曲
    "musicListEditor.addToSheet": string; // 添加到歌单
    "musicList.selection.selectedCount": string; // 通用音乐列表选择数量
    "musicList.item.addNext.a11y": string; // 下一首播放 {title}
    "musicList.item.moreOptions.a11y": string; // {title} 更多操作
    "musicList.locateHighlight.a11y": string; // 定位到当前播放
    "musicBar.playPause.a11y": string; // 播放或暂停歌曲
    "musicBar.pauseWhileLoading.a11y": string; // 正在加载，暂停歌曲
    "musicBar.playlist.a11y": string; // 播放列表
    "musicBar.nowPlaying.a11y": string; // 歌曲: {title} 歌手: {artist}
    "musicDetail.playControl.pause.a11y": string; // 暂停
    "musicDetail.playControl.pauseWhileLoading.a11y": string; // 正在加载，暂停
    "musicDetail.playControl.previous.a11y": string; // 上一首
    "musicDetail.playControl.next.a11y": string; // 下一首
    "musicDetail.swipeNextHint": string; // 上滑切换下一首
    "musicDetail.seekBar.a11y": string; // 播放进度
    "musicDetail.nowPlaying": string; // 播放页顶部标题
    "musicDetail.collapse.a11y": string; // 收起播放页按钮
    "musicDetail.shareApp.a11y": string; // 分享应用按钮
    "musicDetail.favorite.a11y": string; // 收藏按钮
    "musicDetail.unfavorite.a11y": string; // 取消收藏按钮
    "musicDetail.more.a11y": string; // 更多操作按钮
    "musicDetail.showLyric.a11y": string; // 切到歌词
    "musicDetail.showCover.a11y": string; // 切回封面
    "musicDetail.quality.a11y": string; // 音质标签
    "musicDetail.alternateSource.tag": string; // 改用{platform}
    "musicDetail.alternateSource.a11y": string; // 原来源「{original}」播放失败，正在用「{platform}」播放
    "musicDetail.rate.a11y": string; // 倍速标签
    "lyricEditor.title": string; // 编辑歌词
    "lyricEditor.addLine": string; // 插入歌词行
    "lyricEditor.stamp": string; // 打点
    "lyricEditor.stamp.a11y": string; // 把当前行的时间设为播放进度，并跳到下一行
    "lyricEditor.stamp.disabledHint.a11y": string; // 需要先播放这首歌才能打点
    "lyricEditor.deleteLine.a11y": string; // 删除歌词行：{text}
    "lyricEditor.editTime.a11y": string; // 编辑时间：{time}
    "lyricEditor.textInputPlaceholder": string; // 输入歌词
    "lyricEditor.textInput.a11y": string; // 第 {index} 行歌词内容
    "lyricEditor.timeInputTitle": string; // 编辑时间（mm:ss.xxx）
    "lyricEditor.timeInputInvalid": string; // 时间格式应为 mm:ss.xxx，例如 01:23.456
    "lyricEditor.emptyHint": string; // 暂无歌词，点击下方按钮添加一行
    "lyricEditor.progress.a11y": string; // 第 {current} 行，共 {total} 行
    "lyricEditor.play.a11y": string; // 播放这首歌以便打点
    "musicSheetEditor.selectSheetCount": string; // 选择的歌单数量

    // 权限设置相关
    "permissionSetting.title": string; // 权限设置
    "permissionSetting.description": string; // 权限设置说明
    "permissionSetting.floatWindowPermission": string; // 悬浮窗权限
    "permissionSetting.floatWindowPermissionDescription": string; // 悬浮窗权限说明
    "permissionSetting.audioPermission": string; // 音乐和音频
    "permissionSetting.audioPermissionDescription": string; // 音乐和音频权限说明
    "permissionSetting.notificationPermission": string; // 通知权限
    "permissionSetting.notificationPermissionDescription": string; // 通知权限说明
    "permissionSetting.ignoreBatteryOptimization": string; // 忽略电池优化
    "permissionSetting.ignoreBatteryOptimizationDescription": string; // 忽略电池优化说明
    "notificationPermission.dialog.title": string; // 通知权限
    "notificationPermission.dialog.content": string; // 通知权限说明
    "notificationPermission.dialog.cancel": string; // 暂不开启
    "notificationPermission.dialog.ok": string; // 开启权限
    "notificationPermission.toast.enabled": string; // 通知权限已开启
    "notificationPermission.toast.disabled": string; // 通知权限未开启
    "notificationPermission.toast.requestFailed": string; // 请求通知权限失败
    "notificationPermission.status.enabled": string; // 通知权限已开启
    "notificationPermission.status.disabled": string; // 通知权限未开启

    // 推荐歌单相关
    "recommendSheet.title": string; // 推荐歌单

    // 搜索音乐列表相关
    "searchMusicList.searchPlaceHolder": string; // 搜索音乐
    "searchMusicList.searchLabel.a11y": string; // 搜索音乐标签

    // 搜索页面相关
    "searchPage.searchPlaceHolder": string; // 搜索
    "searchPage.searchLabel.a11y": string; // 搜索标签
    "searchPage.history": string; // 历史记录
    "searchPage.history.removeItem.a11y": string; // 删除搜索记录 {keyword}
    "searchPage.artistResultWorksNum": string; // 艺术家作品数量
    "searchPage.comingSoon": string; // 敬请期待
    "searchPage.albumDetailFallback": string; // 专辑详情不可用时回退搜索
    "searchPage.sourceEmptyResult": string; // 某来源无搜索结果
    "searchPage.sourceLoadFailed": string; // 某来源加载失败
    "searchPage.sourceTimeoutShort": string; // 来源标签上的超时提示
    "searchPage.sourceTimeout": string; // 某来源响应超时
    "searchPage.sourceTimeoutDescription": string; // 超时说明
    "searchPage.sourceUnavailable": string; // 某来源已不可用
    "searchPage.sourceUnavailableDescription": string; // 来源不可用的说明
    "searchPage.sourceInvalidResult": string; // 来源返回无法识别的结果
    // 榜单相关
    "topList.title": string; // 榜单

    // 歌单详情相关
    "sheetDetail.totalMusicCount": string; // 歌曲总数
    "sheetDetail.editSheetInfo": string; // 编辑歌单信息
    "sheetDetail.batchEditMusic": string; // 批量编辑音乐
    "sheetDetail.sortMusic": string; // 排序音乐
    "sheetDetail.sortMusicOption.byTitle": string; // 按标题排序
    "sheetDetail.sortMusicOption.byArtist": string; // 按艺术家排序
    "sheetDetail.sortMusicOption.byAlbum": string; // 按专辑排序
    "sheetDetail.sortMusicOption.newest": string; // 最新
    "sheetDetail.sortMusicOption.oldest": string; // 最旧
    "sheetDetail.deleteSheet": string; // 删除歌单
    "sheetDetail.deleteSheetContent": string; // 确定删除该歌单吗？
    "sheetDetail.readFailedHint": string;
    "sheetDetail.favoriteEmptyHint": string;
    "sheetDetail.syncPlaylist": string; // 歌单同步

    // 历史记录相关
    "history.title": string; // 历史记录
    "history.clearHistory": string; // 清除历史记录
    "smartSheet.title": string; // 智能歌单
    "smartSheet.forYou": string; // 为你推荐
    "smartSheet.recommended": string; // 个性化推荐
    "smartSheet.recommendedHint": string; // 个性化推荐说明
    "smartSheet.builtInTemplates": string; // 内置模板
    "smartSheet.pluginSources": string; // 插件来源
    "smartSheet.recentPlayed": string; // 最近播放
    "smartSheet.recentAdded": string; // 最近添加
    "smartSheet.mostPlayed": string; // 常听歌曲
    "smartSheet.favorite": string; // 收藏歌曲
    "smartSheet.localMusic": string; // 本地音乐
    "smartSheet.downloaded": string; // 已下载歌曲
    "smartSheet.artists": string; // 歌手
    "smartSheet.albums": string; // 专辑
    "smartSheet.artistTitle": string; // 歌手歌曲
    "smartSheet.albumTitle": string; // 专辑歌曲
    "smartSheet.pluginSourceTitle": string; // 插件来源歌曲
    "smartSheet.saveAsMusicSheet": string; // 保存为普通歌单
    "smartSheet.saveAsMusicSheetEmpty": string; // 智能歌单为空
    "smartSheet.saveAsMusicSheetSuccess": string; // 保存智能歌单成功
    "smartSheet.saveAsMusicSheetFailed": string; // 保存智能歌单失败
    "smartSheet.sort.title": string; // 智能歌单排序
    "smartSheet.sort.default": string; // 智能歌单默认顺序
    "smartSheet.sort.byTitle": string; // 智能歌单按歌曲名排序
    "smartSheet.sort.byArtist": string; // 智能歌单按歌手名排序
    "smartSheet.sort.byAlbum": string; // 智能歌单按专辑名排序
    "smartSheet.limit.title": string; // 智能歌单显示数量
    "smartSheet.limit.all": string; // 智能歌单显示全部
    "smartSheet.limit.count": string; // 智能歌单显示前 N 首

    // 下载相关
    "downloading.title": string; // 下载
    "downloading.filter.all": string; // 全部
    "downloading.filter.active": string; // 进行中
    "downloading.filter.paused": string; // 已暂停
    "downloading.filter.completed": string; // 已完成
    "downloading.filter.error": string; // 失败
    "downloading.sourceFilter.title": string; // 插件来源
    "downloading.sourceFilter.all": string; // 全部来源
    "downloading.artistFilter.title": string; // 歌手筛选
    "downloading.artistFilter.all": string; // 全部歌手
    "downloading.albumFilter.title": string; // 专辑筛选
    "downloading.albumFilter.all": string; // 全部专辑
    "downloading.writeStatusFilter.title": string; // 写入结果
    "downloading.writeStatusFilter.all": string; // 全部写入结果
    "downloading.writeStatusFilter.metadataSuccess": string; // 元数据已写入
    "downloading.writeStatusFilter.metadataFailed": string; // 元数据失败
    "downloading.writeStatusFilter.metadataSkipped": string; // 元数据未写入
    "downloading.writeStatusFilter.lyricSuccess": string; // 歌词已写入
    "downloading.writeStatusFilter.lyricFailed": string; // 歌词失败
    "downloading.fileStatusFilter.title": string; // 文件状态
    "downloading.fileStatusFilter.all": string; // 全部文件状态
    "downloading.fileStatusFilter.exists": string; // 文件存在
    "downloading.fileStatusFilter.missing": string; // 文件不存在
    "downloading.fileStatusFilter.unknown": string; // 状态未知
    "downloading.librarySummary": string; // 下载中心列表显示数量
    "downloading.writeStatusSummary": string; // 写入结果摘要
    "downloading.fileStatusSummary": string; // 文件状态摘要
    "downloading.sort.title": string; // 排序
    "downloading.sort.default": string; // 默认顺序
    "downloading.sort.completedNewest": string; // 完成时间从新到旧
    "downloading.sort.completedOldest": string; // 完成时间从旧到新
    "downloading.sort.titleName": string; // 按歌曲名
    "downloading.sort.artistName": string; // 按歌手名
    "downloading.sort.albumName": string; // 按专辑名
    "downloading.sort.sourceName": string; // 按插件来源
    "downloading.clearFilters": string; // 清除下载中心筛选
    "downloading.actualSource": string; // 实际下载音源
    "downloading.detail.title": string; // 下载记录详情
    "downloading.detail.song": string; // 歌曲
    "downloading.detail.artist": string; // 歌手
    "downloading.detail.source": string; // 插件来源
    "downloading.detail.completedAt": string; // 完成时间
    "downloading.detail.fileName": string; // 文件名
    "downloading.detail.metadataStatus": string; // 元数据
    "downloading.detail.lyricStatus": string; // 歌词文件
    "downloading.detail.pendingWriteStatus": string; // 等待写入结果
    "downloading.detail.unrecordedWriteStatus": string; // 未记录写入结果
    "downloading.detail.metadataSkippedDisabled": string; // 音乐标签开关已关闭
    "downloading.detail.metadataSkippedUnavailable": string; // 元数据写入组件不可用
    "downloading.detail.lyricSkipped": string; // 未写入
    "downloading.detail.lyricSkippedDisabled": string; // 独立歌词文件开关已关闭
    "downloading.detail.lyricSkippedNoContent": string; // 未找到歌词内容
    "downloading.detail.lyricSkippedUnavailable": string; // 歌词写入组件不可用
    "downloading.detail.copy": string; // 复制详情
    "downloading.detail.close": string; // 关闭
    "downloading.detail.copyFolderPath": string; // 复制文件夹路径
    "downloading.detail.copyFilePath": string; // 复制完整位置
    "downloading.detail.copyFolderPathSuccess": string; // 复制文件夹路径成功
    "downloading.detail.copyFilePathSuccess": string; // 复制文件位置成功
    "downloading.detail.filePathUnavailable": string; // 文件位置不可用
    "downloading.detail.fileStatus": string; // 文件状态
    "downloading.detail.fileStatusExists": string; // 文件存在
    "downloading.detail.fileStatusMissing": string; // 文件不存在
    "downloading.detail.fileStatusUnknown": string; // 状态未知
    "downloading.downloadFailReason.networkOffline": string; // 下载失败：无网络连接
    "downloading.downloadFailReason.noWritePermission": string; // 下载失败：没有写入权限
    "downloading.downloadFailReason.failToFetchSource": string; // 下载失败：无法获取源
    "downloading.downloadFailReason.encryptedMediaUnsupported": string; // 下载失败：暂不支持加密音源
    "downloading.downloadFailReason.interrupted": string; // 下载失败：应用退出或重启导致中断
    "downloading.downloadFailReason.unknown": string; // 下载失败：未知原因
    "downloading.downloadStatus.completed": string; // 下载完成
    "downloading.downloadStatus.completedAt": string; // 下载完成时间
    "downloading.downloadStatus.fileMissing": string; // 文件不存在
    "downloading.downloadStatus.downloadProgress": string; // 下载进度
    "downloading.downloadStatus.pending": string; // 等待中
    "downloading.downloadStatus.paused": string; // 已暂停
    "downloading.downloadStatus.preparing": string; // 准备中
    "downloading.downloadStatus.finalizing": string; // 正在完成下载
    "downloading.clearCompleted": string; // 清理已完成
    "downloading.clearCompletedConfirm": string; // 清理已完成确认
    "downloading.clearCompletedSuccess": string; // 清理已完成成功
    "downloading.retryFailed": string; // 重试失败任务
    "downloading.retryFailedSuccess": string; // 重试失败任务成功
    "downloading.batchActionNoTasks": string; // 当前筛选下没有可处理任务
    "downloading.clearFailed": string; // 清理失败记录
    "downloading.clearFailedConfirm": string; // 清理失败记录确认
    "downloading.clearFailedSuccess": string; // 清理失败记录成功
    "downloading.pauseActive": string; // 暂停进行中任务
    "downloading.pauseActiveSuccess": string; // 暂停进行中任务成功
    "downloading.resumePaused": string; // 恢复暂停任务
    "downloading.resumePausedSuccess": string; // 恢复暂停任务成功
    "downloading.selectionRemoveConfirm": string; // 多选删除下载记录确认

    // 艺术家详情相关
    "artistDetail.fansCount": string; // 粉丝数量
    "artistDetail.menu.batchEditMusic": string; // 批量编辑音乐
    "artistDetail.musicSheet": string; // 音乐歌单

    // 插件设置相关
    "pluginSetting.pluginItem.options.updatePlugin": string; // 更新插件
    "pluginSetting.pluginItem.options.viewDetails": string; // 详情
    "pluginSetting.pluginItem.options.reselectLocalFile": string; // 重新选择本地插件文件
    "pluginSetting.pluginItem.options.sharePlugin": string; // 分享插件
    "pluginSetting.pluginItem.options.testSearch": string; // 测试搜索
    "pluginSetting.pluginItem.options.testSearchPlaceHolder": string; // 测试搜索关键词
    "pluginSetting.pluginItem.options.uninstallPlugin": string; // 卸载插件
    "pluginSetting.pluginItem.options.uninstallPluginContent": string; // 确定卸载该插件吗？
    "pluginSetting.pluginItem.options.alternativePlugin": string; // 替代插件
    "pluginSetting.pluginItem.alternativePlugin": string; // 该插件实际使用的插件
    "pluginSetting.pluginItem.dialog.setAlternativePluginTitle": string; // 设置替代插件
    "pluginSetting.pluginItem.dialog.setAlternativePluginTip": string; // 将使用替代插件解析此插件的音乐源提示
    "pluginSetting.pluginItem.dialog.noAlternativePlugin": string; // 不使用重定向
    "pluginSetting.pluginItem.options.importMusic": string; // 导入音乐
    "pluginSetting.pluginItem.options.importMusicPlaceHolder": string; // 导入音乐链接
    "pluginSetting.pluginItem.options.importDialogTitle": string; // 导入音乐对话框标题
    "pluginSetting.pluginItem.options.importMusicDialogContent": string; // 导入音乐对话框内容
    "pluginSetting.pluginItem.options.importMusicToSheetName": string; // 导入音乐到歌单
    "pluginSetting.pluginItem.options.importSheet": string; // 导入歌单
    "pluginSetting.pluginItem.options.importSheetPlaceHolder": string; // 导入歌单链接
    "pluginSetting.pluginItem.options.importSheetDialogContent": string; // 导入歌单对话框内容
    "pluginSetting.pluginItem.options.userVariables": string; // 用户变量
    "pluginSetting.pluginItem.versionHint": string; // 版本提示
    "pluginSetting.pluginItem.author": string; // 作者
    "pluginSetting.pluginItem.userVariablesConfiguredSummary": string; // 用户变量配置摘要
    "pluginSetting.pluginItem.userVariablesMissingSummary": string; // 缺少用户变量配置
    "pluginSetting.pluginItem.recentDiagnostic": string; // 最近错误摘要
    "pluginSetting.pluginItem.diagnosticTime.now": string; // 刚刚
    "pluginSetting.pluginItem.diagnosticTime.minutes": string; // 分钟前
    "pluginSetting.pluginItem.diagnosticTime.hours": string; // 小时前
    "pluginSetting.pluginItem.diagnosticTime.days": string; // 天前
    "pluginSetting.pluginItem.source.network": string; // 网络安装
    "pluginSetting.pluginItem.source.localFile": string; // 本地文件
    "pluginSetting.pluginItem.source.unknown": string; // 来源未知
    "pluginSetting.pluginItem.capability.sync": string; // 同步
    "pluginSetting.pluginItem.detail.version": string; // 版本
    "pluginSetting.pluginItem.detail.author": string; // 作者
    "pluginSetting.pluginItem.detail.source": string; // 来源
    "pluginSetting.pluginItem.detail.sourceDetail": string; // 来源详情
    "pluginSetting.pluginItem.detail.hash": string; // 插件 Hash
    "pluginSetting.pluginItem.detail.status": string; // 状态
    "pluginSetting.pluginItem.detail.enabled": string; // 已启用
    "pluginSetting.pluginItem.detail.disabled": string; // 已禁用
    "pluginSetting.pluginItem.detail.platform": string; // 平台
    "pluginSetting.pluginItem.detail.capabilities": string; // 支持能力
    "pluginSetting.pluginItem.detail.supportedCapabilities": string; // 支持能力
    "pluginSetting.pluginItem.detail.unsupportedCapabilities": string; // 暂不支持
    "pluginSetting.pluginItem.detail.noCapabilities": string; // 暂无可识别能力
    "pluginSetting.pluginItem.detail.noUnsupportedCapabilities": string; // 已支持所有已识别能力
    "pluginSetting.pluginItem.detail.config": string; // 配置
    "pluginSetting.pluginItem.detail.userVariables": string; // 用户变量
    "pluginSetting.pluginItem.detail.userVariablesSummary": string; // 用户变量配置摘要
    "pluginSetting.pluginItem.detail.userVariablesNone": string; // 无用户变量
    "pluginSetting.pluginItem.detail.userVariablesMissing": string; // 未配置用户变量
    "pluginSetting.pluginItem.detail.alternativePlugin": string; // 替代插件
    "pluginSetting.pluginItem.detail.noAlternativePlugin": string; // 未设置替代插件
    "pluginSetting.pluginItem.detail.copyDetails": string; // 复制插件详情
    "pluginSetting.pluginItem.detail.closeDetails": string; // 关闭插件详情
    "pluginSetting.menu.subscriptionSetting": string; // 订阅设置
    "pluginSetting.menu.sort": string; // 排序
    "pluginSetting.menu.uninstallAll": string; // 卸载所有
    "pluginSetting.menu.uninstallAllContent": string; // 确定卸载所有插件吗？
    "pluginSetting.menu.copyDiagnostics": string; // 复制诊断记录
    "pluginSetting.menu.clearDiagnostics": string; // 清除诊断记录
    "pluginSetting.menu.clearDiagnosticsDone": string; // 已清除 {count} 条
    "pluginSetting.menu.installPlugin": string; // 安装插件
    "pluginSetting.menu.installPluginDialogPlaceholder": string; // 插件安装对话框占位符
    "pluginSetting.menu.pluginInstallFailedDialogTitle": string; // 插件安装失败对话框标题
    "pluginSetting.menu.pluginUpdateFailedDialogTitle": string; // 插件更新失败对话框标题
    "pluginSetting.section.installed": string; // 插件管理分组：已安装的插件
    "pluginSetting.section.diagnostics": string; // 插件管理分组：诊断
    "pluginSetting.updateFooter": string; // 插件管理：两种更新的说明
    "pluginSetting.empty": string; // 插件管理：还没有插件时的提示
    "pluginSetting.fabOptions.installFromLocal": string; // 从本地安装
    "pluginSetting.fabOptions.installFromNetwork": string; // 从网络安装
    "pluginSetting.fabOptions.importLxSource": string; // 导入 LX 自定义源
    "pluginSetting.fabOptions.updateAllPlugins": string; // 更新所有插件
    "pluginSetting.fabOptions.updateSubscription": string; // 更新订阅
    "pluginSetting.subscription.urlType.singlePlugin": string; // 单插件订阅
    "pluginSetting.subscription.urlType.collection": string; // 订阅集合
    "pluginSetting.subscription.urlType.invalid": string; // 地址格式无效
    "pluginSetting.testSearch.loading": string; // 测试搜索加载文案
    "pluginSetting.testSearch.selectType": string; // 选择测试搜索类型
    "pluginSetting.testSearch.resultTitle": string; // 测试搜索结果标题
    "pluginSetting.testSearch.resultSummary": string; // 测试搜索结果摘要
    "pluginSetting.testSearch.failureTitle": string; // 测试搜索失败标题
    "pluginSetting.testSearch.failureSummary": string; // 测试搜索失败摘要
    "pluginSetting.testSearch.noResults": string; // 测试搜索无结果
    "pluginSetting.testSearch.isEnd.yes": string; // 测试搜索已到末页
    "pluginSetting.testSearch.isEnd.no": string; // 测试搜索未到末页
    "pluginSetting.testSearch.emptyKeyword": string; // 测试搜索空关键词
    "pluginSetting.testSearch.failed": string; // 测试搜索失败
    "pluginSetting.failReason": string; // 失败原因
    "pluginSetting.installResult.dialogTitle": string; // 插件安装结果
    "pluginSetting.installResult.success": string; // 安装成功
    "pluginSetting.installResult.failed": string; // 安装失败
    "pluginSetting.installResult.source": string; // 来源
    "pluginSetting.installResult.failureType": string; // 失败类型
    "pluginSetting.installResult.retryable": string; // 是否建议重试
    "pluginSetting.installResult.retryable.yes": string; // 建议重试
    "pluginSetting.installResult.retryable.no": string; // 不建议重试
    "pluginSetting.installResult.failureReason.file-read": string; // 本地文件读取失败
    "pluginSetting.installResult.failureReason.network": string; // 网络请求失败
    "pluginSetting.installResult.failureReason.not-found": string; // 插件地址不存在
    "pluginSetting.installResult.failureReason.parse": string; // 插件解析失败
    "pluginSetting.installResult.failureReason.capability-approval-required": string; // 需要确认新增能力
    "pluginSetting.installResult.failureReason.newer-version-installed": string; // 已安装更新版本
    "pluginSetting.installResult.failureReason.unrecognized": string; // 无法识别插件内容
    "pluginSetting.installResult.failureReason.unknown": string; // 未知错误
    "pluginSetting.capabilityApproval.title": string; // 确认插件能力
    "pluginSetting.capabilityApproval.content": string; // 插件能力说明
    "pluginSetting.capabilityApproval.approve": string; // 确认并继续
    "pluginSetting.pluginInstallFailedDialogContent": string; // 插件安装失败对话框内容
    "pluginSetting.pluginUpdateFailedDialogContent": string; // 插件更新失败对话框内容

    // 提示消息相关 - 插件操作
    "toast.pluginUpdateSuccess": string; // 插件更新成功
    "toast.failToUpdatePlugin": string; // 插件更新失败
    "toast.copiedToClipboard": string; // 已复制到剪贴板
    "toast.copiedToClipboardFailed": string; // 复制失败
    "toast.failToSharePlugin": string; // 插件分享失败
    "toast.failToShareMusic": string; // 歌曲分享失败
    "toast.pluginUninstalled": string; // 插件已卸载
    "toast.toast.pluginUninstalled": string; // 插件已卸载
    "toast.failToImportMusic": string; // 音乐导入失败
    "toast.importing": string; // 正在导入
    "toast.failToImportSheet": string; // 歌单导入失败
    "toast.settingSuccess": string; // 设置成功
    "toast.installPluginSuccess": string; // 插件安装成功
    "toast.updatePluginSuccess": string; // 插件更新成功
    "toast.installPluginFail": string; // 插件安装失败
    "toast.allPluginInstallFailed": string; // 所有插件安装失败
    "toast.partialPluginInstallFailed": string; // 部分插件安装失败
    "toast.partialPluginInstallFailedWithReason": string; // 部分插件安装失败，原因：
    "toast.allPluginUpdateFailed": string; // 所有插件更新失败
    "toast.partialPluginUpdateFailed": string; // 部分插件更新失败
    "toast.noSubscription": string; // 没有订阅
    "toast.subscriptionInvalid": string; // 订阅无效
    "toast.subscriptionHaveToEndWithJs": string; // 订阅必须以.js结尾
    "toast.unknownError": string; // 未知错误

    // 主题设置相关
    "themeSettings.appearance": string; // 外观
    "themeSettings.appearance.system": string; // 外观跟随系统深浅色
    "themeSettings.lightMode": string; // 明亮模式
    "themeSettings.darkMode": string; // 黑暗模式
    "themeSettings.homeBackground": string; // 首页背景图片
    "themeSettings.homeBackground.on": string; // 首页背景图片：已设置
    "themeSettings.homeBackground.off": string; // 首页背景图片：未设置
    "themeSettings.homeBackground.choose": string; // 从相册选择背景图片
    "themeSettings.homeBackground.footer": string; // 首页背景图片说明
    "themeSettings.musicBarLiquidGlass": string; // 播放条液态玻璃
    "themeSettings.musicBarLiquidGlass.desc": string; // 液态玻璃开关说明
    "themeSettings.removeCustomBackground": string; // 移除背景图片
    "themeSettings.removeCustomBackground.confirm": string; // 移除背景图片确认
    "themeSettings.removeCustomBackground.success": string; // 移除背景图片成功
    "themeSettings.coverStyle": string; // 封面样式
    "themeSettings.coverStyleSquare": string; // 方形
    "themeSettings.coverStyleCircle": string; // 圆形
    "themeSettings.coverStyleHero": string; // 沉浸大图
    "themeSettings.homeDisplay": string; // 首页显示
    "themeSettings.useEnhancedHome": string; // 使用信息流首页
    "themeSettings.useEnhancedHome.desc": string; // 信息流首页开关说明
    "themeSettings.hideHomeDiscovery": string; // 隐藏推荐歌单与榜单
    "themeSettings.hideHomeHeroCard": string; // 隐藏首页继续听卡片
    "themeSettings.hideHomeRecentListening": string; // 隐藏首页最近播放
    "themeSettings.hideHomeOperations": string; // 隐藏首页快捷入口

    // 首页背景图片相关
    "setCustomTheme.blur": string; // 模糊
    "setCustomTheme.opacity": string; // 不透明度

    // 备份与恢复相关
    "backupAndResume.beginBackup": string; // 开始备份
    "backupAndResume.backupDialogTitle": string; // 备份对话框标题
    "backupAndResume.backuping": string; // 正在备份
    "toast.backupSuccess": string; // 备份成功
    "toast.backupFail": string; // 备份失败
    "backupAndResume.resumeFromLocalFile": string; // 从本地文件恢复
    "backupAndResume.resuming": string; // 正在恢复
    "toast.resumeSuccess": string; // 恢复成功
    "toast.resumeFail": string; // 恢复失败
    "backupAndResume.resumeFromUrlDialogTitle": string; // 从URL恢复对话框标题
    "backupAndResume.resumeFromUrlDialogPlaceHolder": string; // 从URL恢复对话框占位符
    "toast.backupFileNotFound": string; // 备份文件未找到
    "toast.resumePreCheckFailed": string; // 恢复前检查失败
    "backupAndResume.setResumeMode": string; // 设置恢复模式
    "backupAndResume.resumeMode": string; // 恢复模式
    "backupAndResume.localBackup": string; // 本地备份
    "backupAndResume.backupToLocal": string; // 备份到本地
    "backupAndResume.webdavSettings": string; // WebDAV设置
    "backupAndResume.webdavUrl": string; // WebDAV URL
    "backupAndResume.webdavHttpWarningTitle": string;
    "backupAndResume.webdavHttpWarningContent": string;
    "backupAndResume.webdavHttpWarningConfirm": string;
    "backupAndResume.webdavPasswordStoredHint": string; // 密码已安全保存
    "backupAndResume.webdavPasswordMissingHint": string; // 请输入密码
    "backupAndResume.credentialMigrationFailed": string; // 凭据迁移失败
    "backupAndResume.credentialMigrationFailedDesc": string; // 迁移失败说明
    "backupAndResume.credentialMigrationRetrySuccess": string; // 重试成功
    "backupAndResume.credentialMigrationRetryFailed": string; // 重试失败
    "backupAndResume.backupToWebdav": string; // 备份到WebDAV
    "backupAndResume.resumeFromWebdav": string; // 从WebDAV恢复
    "backupAndResume.selectWebdavBackup": string; // 选择 WebDAV 备份
    "backupAndResume.webdavLatestBackup": string; // 最新备份
    "backupAndResume.webdavAutoBackup": string; // WebDAV自动备份
    "backupAndResume.webdavAutoBackup.off": string; // 关闭
    "backupAndResume.webdavAutoBackup.daily": string; // 每天
    "backupAndResume.webdavAutoBackup.weekly": string; // 每周
    "backupAndResume.webdavAutoBackupWifiOnly": string; // 仅 Wi-Fi 时自动备份
    "backupAndResume.webdavAutoBackupStatus": string; // 自动备份状态
    "backupAndResume.webdavAutoBackupStatus.never": string; // 尚未自动备份
    "backupAndResume.webdavAutoBackupStatus.success": string; // 上次成功
    "backupAndResume.webdavAutoBackupStatus.failed": string; // 上次失败
    "backupAndResume.webdavAutoBackupStatus.skipped": string; // 上次跳过
    "backupAndResume.webdavAutoBackupStatus.failureReason": string; // 失败原因
    "backupAndResume.webdavAutoBackupStatus.skipReason": string; // 跳过原因
    "backupAndResume.webdavAutoBackupStatus.skipReason.wifiOnly": string; // 当前不是 Wi-Fi 网络
    "backupAndResume.resumePreviewTitle": string; // 恢复前预览
    "backupAndResume.resumeReportTitle": string; // 恢复结果
    "backupAndResume.copyResumePreview": string; // 复制恢复预览
    "backupAndResume.copyResumeReport": string; // 复制恢复报告
    "backupAndResume.startResume": string; // 开始恢复
    "backupAndResume.report.musicSheets": string; // 歌单
    "backupAndResume.report.musicItems": string; // 歌曲
    "backupAndResume.report.localMusic": string; // 本地音乐
    "backupAndResume.report.starredMusicSheets": string; // 收藏歌单
    "backupAndResume.report.plugins": string; // 插件
    "backupAndResume.report.pluginConfigs": string; // 插件配置
    "backupAndResume.report.preRestoreBackup": string; // 恢复前备份
    "backupAndResume.report.invalidPlugins": string; // 无效插件项
    "backupAndResume.report.success": string; // 成功
    "backupAndResume.report.skipped": string; // 跳过
    "backupAndResume.report.failed": string; // 失败
    "backupAndResume.report.failureReasons": string; // 失败原因
    "backupAndResume.resumeMode.append": string; // 附加
    "backupAndResume.resumeMode.overwrite-default": string; // 覆盖（默认）
    "backupAndResume.resumeMode.overwrite": string; // 覆盖

    // 基本设置相关
    "basicSettings.addPlaybackWidget": string;
    "basicSettings.playbackWidgetPicker": string;
    "basicSettings.common": string; // 通用
    "basicSettings.maxHistoryLength": string; // 最大历史记录长度
    "basicSettings.musicDetailDefault": string; // 音乐详情默认
    "basicSettings.musicDetailDefault.album": string; // 专辑
    "basicSettings.musicDetailDefault.lyric": string; // 歌词
    "basicSettings.musicDetailAwake": string; // 唤醒音乐详情
    "basicSettings.musicDetailImmersiveMode": string; // 播放详情沉浸模式
    "basicSettings.associateLyricType": string; // 关联歌词类型
    "basicSettings.associateLyricType.input": string; // 输入
    "basicSettings.associateLyricType.search": string; // 搜索
    "basicSettings.showExitOnNotification": string; // 通知中显示退出
    "basicSettings.sheetAndAlbum": string; // 歌单和专辑
    "basicSettings.clickMusicInSearch": string; // 点击搜索中的音乐
    "basicSettings.clickMusicInSearch.playMusic": string; // 播放歌曲
    "basicSettings.clickMusicInSearch.playMusicAndReplace": string; // 播放歌曲并替换播放列表
    "basicSettings.clickMusicInAlbum": string; // 点击专辑内单曲时
    "basicSettings.clickMusicInAlbum.playMusic": string; // 播放歌曲
    "basicSettings.clickMusicInAlbum.playAlbum": string; // 播放专辑

    "basicSettings.musicOrderInLocalSheet": string; // 新建歌单时默认歌曲排序
    "basicSettings.musicOrderInLocalSheet.title": string; // 按歌曲名排序
    "basicSettings.musicOrderInLocalSheet.artist": string; // 按作者名排序
    "basicSettings.musicOrderInLocalSheet.album": string; // 按专辑名排序
    "basicSettings.musicOrderInLocalSheet.newest": string; // 按收藏时间从新到旧排序
    "basicSettings.musicOrderInLocalSheet.oldest": string; // 按收藏时间从旧到新排序

    "basicSettings.plugin": string; // 插件
    "basicSettings.autoUpdatePlugin": string; // 软件启动时自动更新插件
    "basicSettings.notCheckPluginVersion": string; // 安装插件时不校验版本
    "basicSettings.lazyLoadPlugin": string; // 启用插件懒加载
    "basicSettings.clearPluginCache": string; // 清除插件懒加载缓存

    "basicSettings.playback": string; // 播放
    "basicSettings.notInterrupt": string; // 允许与其他应用同时播放
    "basicSettings.autoPlayWhenAppStart": string; // 软件启动时自动播放歌曲
    "basicSettings.tryChangeSourceWhenPlayFail": string; // 播放失败时尝试更换音源
    "basicSettings.autoStopWhenError": string; // 播放失败时自动暂停
    "basicSettings.crossfadeEnabled": string; // 切歌淡入淡出
    "basicSettings.crossfadeEnabled.desc": string; // 上一首末尾淡出、下一首开头淡入
    "basicSettings.crossfadeSeconds": string; // 淡化时长
    "basicSettings.crossfadeSeconds.unit": string; // {{seconds}} 秒
    "equalizer.title": string;
    "equalizer.pending": string;
    "equalizer.enable": string;
    "equalizer.flat": string;
    "equalizer.bass": string;
    "equalizer.voice": string;
    "equalizer.bright": string;
    "equalizer.unavailable": string;
    "equalizer.tip": string;
    "basicSettings.replayGain": string; // 音量平衡
    "basicSettings.replayGain.off": string; // 关闭
    "basicSettings.replayGain.track": string; // 按单曲
    "basicSettings.replayGain.album": string; // 按专辑
    "basicSettings.replayGain.tip": string; // 按歌曲文件里的 ReplayGain 标签调整音量……
    "basicSettings.tempRemoteDuck": string; // 播放被暂时打断时
    "basicSettings.tempRemoteDuck.pause": string; // 暂停播放
    "basicSettings.tempRemoteDuck.lowerVolume": string; // 降低音量
    "basicSettings.tempRemoteDuck.volumeDecreaseLevel": string; // 音量降低幅度
    "basicSettings.qualityManagement": string; // 音质管理
    "basicSettings.qualityManagement.custom": string; // 自定义
    "basicSettings.defaultPlayQuality": string; // 默认播放音质
    "basicSettings.playQualityOrder": string; // 默认播放音质缺失时
    "basicSettings.playQualityOrder.asc": string; // 播放更高音质
    "basicSettings.playQualityOrder.desc": string; // 播放更低音质

    "basicSettings.download": string; // 下载
    "basicSettings.downloadPath": string; // 下载路径
    "basicSettings.downloadPathAppScoped": string; // Android 应用专属下载路径提示
    "basicSettings.fileSelector.selectFolder": string; // 选择文件夹
    "basicSettings.maxDownload": string; // 最大同时下载数目
    "basicSettings.defaultDownloadQuality": string; // 默认下载音质
    "basicSettings.tryRememberedSourceWhenDownloadFail": string; // 下载失败时使用已记住的备用音源
    "basicSettings.downloadQualityOrder": string; // 默认下载音质缺失时
    "basicSettings.downloadQualityOrder.asc": string; // 下载更高音质
    "basicSettings.downloadQualityOrder.desc": string; // 下载更低音质
    "basicSettings.metadataSettings": string; // 音乐标签设置

    "basicSettings.network": string; // 网络
    "basicSettings.useCelluarNetworkPlay": string; // 使用移动网络播放
    "basicSettings.useCelluarNetworkDownload": string; // 使用移动网络下载
    "basicSettings.allowInsecureMediaPlayback": string;
    "basicSettings.allowInsecureMediaPlayback.confirmTitle": string;
    "basicSettings.allowInsecureMediaPlayback.confirmContent": string;
    "basicSettings.allowPluginInsecureHttp": string; // 允许插件使用 HTTP
    "basicSettings.allowPluginInsecureHttp.confirmTitle": string;
    "basicSettings.allowPluginInsecureHttp.confirmContent": string;

    "basicSettings.lyric": string; // 歌词
    "basicSettings.lyric.autoSearchLyric": string; // 歌词缺失时自动搜索歌词
    "basicSettings.lyric.showStatusBarLyric": string; // 开启桌面歌词
    "basicSettings.lyric.showMediaNotificationLyric": string; // 开启媒体通知歌词
    "basicSettings.lyric.showLiveUpdateLyric": string; // 开启 Live Update 歌词（实验）
    "basicSettings.lyric.showCarLyric": string; // 车载蓝牙歌词
    "basicSettings.lyric.showCarLyric.desc": string; // 连着蓝牙音频或 Android Auto 时……
    "basicSettings.lyric.align": string; // 对齐方式
    "basicSettings.lyric.align.left": string; // 左对齐
    "basicSettings.lyric.align.center": string; // 居中对齐
    "basicSettings.lyric.align.right": string; // 右对齐
    "basicSettings.lyric.leftRightDistance": string; // 左右距离
    "basicSettings.lyric.topBottomDistance": string; // 上下距离
    "basicSettings.lyric.width": string; // 歌词宽度
    "basicSettings.lyric.fontSize": string; // 字体大小
    "basicSettings.lyric.detailSecondaryFontScale": string; // 详情页副行字号
    "basicSettings.lyric.detailShowTranslation": string; // 详情页显示翻译
    "basicSettings.lyric.detailShowRomanization": string; // 详情页显示音译
    "basicSettings.lyric.statusBarShowTranslation": string; // 桌面歌词显示翻译
    "basicSettings.lyric.statusBarShowRomanization": string; // 桌面歌词显示音译
    "basicSettings.lyric.statusBarWordByWord": string; // 桌面歌词逐字高亮
    "basicSettings.lyric.enableWordByWord": string; // 详情页逐字歌词
    "basicSettings.lyric.enableWordByWordFloat": string; // 逐字歌词浮动动画
    "basicSettings.lyric.pureWhiteMode": string; // 歌词纯白高亮
    "basicSettings.lyric.enableBreathingDots": string; // 空白歌词呼吸点
    "basicSettings.lyric.textColor": string; // 文本颜色
    "basicSettings.lyric.backgroundColor": string; // 文本背景色

    "basicSettings.cache": string; // 缓存
    "basicSettings.cache.musicCacheLimit": string; // 音乐缓存上限
    "basicSettings.cache.clearMusicCache": string; // 清除音乐缓存
    "basicSettings.cache.clearLyricCache": string; // 清除歌词缓存
    "basicSettings.cache.clearImageCache": string; // 清除图片缓存

    "cacheManagement.title": string; // 缓存管理
    "cacheManagement.playbackCache": string; // 播放缓存
    "cacheManagement.pluginCache": string; // 插件缓存
    "cacheManagement.lyricCache": string; // 歌词缓存
    "cacheManagement.imageCache": string; // 图片缓存
    "cacheManagement.totalCache": string; // 总缓存
    "cacheManagement.localFileCount": string; // 本地文件数量
    "cacheManagement.cacheSummary": string; // 缓存概要
    "cacheManagement.pluginCacheCount": string; // 插件缓存数量
    "cacheManagement.fileCount": string; // 文件数量
    "cacheManagement.actions": string; // 操作
    "cacheManagement.clearPlaybackCache": string; // 清理播放缓存
    "cacheManagement.clearPlaybackCacheConfirm": string; // 清理播放缓存确认
    "cacheManagement.clearPluginCache": string; // 清理插件缓存
    "cacheManagement.clearAllSafeCaches": string; // 清理全部安全缓存
    "cacheManagement.clearAllSafeCachesConfirm": string; // 清理全部安全缓存确认
    "cacheManagement.allSafeCachesCleared": string; // 全部安全缓存已清理
    "cacheManagement.refresh": string; // 刷新缓存统计
    "cacheManagement.cacheCleared": string; // 缓存已清理
    "cacheManagement.cachedEntries": string; // 缓存条目列表
    "cacheManagement.searchPlaceholder": string; // 缓存搜索占位
    "cacheManagement.allPlatforms": string; // 全部缓存来源
    "cacheManagement.allQualities": string; // 全部缓存音质
    "cacheManagement.quality.default": string; // 默认缓存音质
    "cacheManagement.listSummary": string; // 缓存列表显示数量
    "cacheManagement.clearFilters": string; // 清除缓存筛选
    "cacheManagement.noCachedEntries": string; // 无缓存条目
    "cacheManagement.noMatchedEntries": string; // 无匹配缓存条目
    "cacheManagement.clearEntry": string; // 清理单条缓存
    "cacheManagement.clearEntryConfirm": string; // 清理单条缓存确认
    "cacheManagement.entryCleared": string; // 单条缓存已清理
    "cacheManagement.clearFilteredEntries": string; // 清理当前缓存列表
    "cacheManagement.clearFilteredEntriesConfirm": string; // 清理当前缓存列表确认
    "cacheManagement.filteredEntriesCleared": string; // 当前缓存列表已清理

    "basicSettings.developer": string; // 开发选项
    "basicSettings.developer.errorLog": string; // 记录错误日志
    "basicSettings.developer.traceLog": string; // 记录详细日志
    "basicSettings.developer.devLog": string; // 调试面板
    "basicSettings.developer.viewErrorLog": string; // 查看错误日志
    "basicSettings.developer.copyPlaybackDiagnostic": string; // 复制播放诊断
    "basicSettings.developer.playAttempts": string; // 播放统计
    "playAttempts.summary": string; // 最近 {days} 天播放 {total} 次
    "playAttempts.empty": string; // 最近 {days} 天还没有播放记录。之后播放的歌会记在这里（只记来源和结果，不记歌名，只存在本机）。
    "playAttempts.source": string; // {platform}：{total} 次，正常播放 {played}
    "playAttempts.sourceAlternate": string; // ，换源播放 {count}
    "playAttempts.sourceFailed": string; // ，失败 {count}
    "playAttempts.alternateVia": string; //   · 换到 {platform}：{count} 次
    "playAttempts.failureReason": string; //   · {reason}：{count} 次
    "playAttempts.recentFailures": string; // 最近的失败
    "playAttempts.recentFailure": string; // {time}  {platform}：{reason}
    "playAttempts.note": string; // “换源播放”是原来源取不到地址、自动换到其他来源的同一首歌。只记来源和结果，不记歌名，只存在本机，最多 500 次。
    "playAttempts.copy": string; // 复制
    "basicSettings.developer.clearLog": string; // 清空日志
    "basicSettings.developer.disableTelemetry": string; // 禁止自动上报性能和异常信息

    // 编辑歌单信息弹窗
    "editMusicSheetInfo.title": string; // 编辑歌单信息
    "editMusicSheetInfo.changeCoverImageButton": string; // 更换封面
    "editMusicSheetInfo.resetCoverImageButton": string; // 恢复默认
    "editMusicSheetInfo.sheetName": string; // 歌单名
    "editMusicSheetInfo.changeSheetName": string; // 修改歌单名
    "editMusicSheetInfo.toast.success": string; // 更新歌单信息成功
    "editMusicSheetInfo.toast.defaultSheetRenameFail": string; // 默认歌单名称不可修改

    // 对话框相关 - 缓存设置
    "dialog.setCacheTitle": string; // 设置缓存
    "dialog.setCachePlaceholder": string; // 输入缓存占用上限提示
    "dialog.clearMusicCacheTitle": string; // 清除音乐缓存
    "dialog.clearMusicCacheContent": string; // 清除音乐缓存确认内容
    "dialog.clearLyricCacheTitle": string; // 清除歌词缓存
    "dialog.clearLyricCacheContent": string; // 清除歌词缓存确认内容
    "dialog.clearImageCacheTitle": string; // 清除图片缓存
    "dialog.clearImageCacheContent": string; // 清除图片缓存确认内容
    "dialog.clearPluginCacheTitle": string; // 清除插件懒加载缓存
    "dialog.clearPluginCacheContent": string; // 清除插件懒加载缓存确认内容
    "dialog.errorLogTitle": string; // 错误日志
    "dialog.errorLogNoRecord": string; // 暂无记录
    "dialog.errorLogKnow": string; // 我知道了
    "dialog.errorLogCopy": string; // 复制日志
    "dialog.playbackDiagnosticTitle": string; // 播放诊断
    "dialog.playbackDiagnosticCopy": string; // 复制诊断
    "dialog.playbackDiagnosticFailed": string; // 生成播放诊断失败
    "dialog.setScheduleCloseTime.title": string; // 设置定时关闭时间
    "dialog.setScheduleCloseTime.placeholder": string; // 请输入时间
    "dialog.setScheduleCloseTime.unit": string; // 分钟
    "dialog.setScheduleCloseTime.hint": string; // 最长支持设置24小时（1440分钟）

    // 提示消息相关 - 缓存和日志
    "toast.cacheSetSuccess": string; // 设置成功
    "toast.pluginCacheCleared": string; // 插件缓存已清除
    "toast.musicCacheCleared": string; // 已清除音乐缓存
    "toast.lyricCacheCleared": string; // 已清除歌词缓存
    "toast.imageCacheCleared": string; // 已清除图片缓存
    "toast.logCleared": string; // 日志已清空
    "toast.noFloatWindowPermission": string; // 无悬浮窗权限
    "toast.folderNotExistOrNoPermission": string; // 文件夹不存在或无权限
    "toast.telemetryNotAvailable": string; // 自动上报性能、异常信息功能暂不可用

    // 音质相关
    "musicQuality.low": string; // 低音质
    "musicQuality.standard": string; // 标准音质
    "musicQuality.high": string; // 高音质
    "musicQuality.super": string; // 超高音质
    "quality.96k": string; // 96K
    "quality.128k": string; // 128K
    "quality.192k": string; // 192K
    "quality.320k": string; // 320K
    "quality.flac": string; // FLAC
    "quality.flac24bit": string; // 24-bit FLAC
    "quality.hires": string; // Hi-Res
    "quality.vinyl": string; // 黑胶音质
    "quality.dolby": string; // 杜比音质
    "quality.atmos": string; // 沉浸声
    "quality.atmos_plus": string; // 沉浸声 2.0
    "quality.master": string; // 母带音质

    // 播放全部栏相关
    "playAllBar.play": string; // 播放按钮
    "playAllBar.shuffle": string; // 随机播放按钮
    "playAllBar.favorite": string; // 收藏
    "playAllBar.favorited": string; // 已收藏
    "playAllBar.addToSheet": string; // 加入歌单
    "playAllBar.batchEdit": string; // 批量编辑

    // 无插件相关
    "noPlugin.title": string; // 还没有安装插件
    "noPlugin.titleWithType": string; // 还没有安装支持类型的插件
    "noPlugin.description": string; // 无插件描述

    // 对话框相关 - 存储权限

    // 对话框相关 - 下载
    "dialog.downloadDialog.title": string; // 发现新版本
    "dialog.downloadDialog.skipThisVersion": string; // 跳过此版本
    "dialog.downloadDialog.downloadUsingBrowser": string; // 从浏览器下载
    "dialog.downloadDialog.backupUrl": string; // 备用链接
    "dialog.editSheetDetail.sheetName": string; // 歌单名
    "dialog.subscriptionPluginDialog.title": string; // 订阅
    "dialog.markdownDialog.openExternalLink": string; // Markdown对话框打开外部链接
    "dialog.markdownDialog.clickToShowImage": string; // 点击展示图片
    "dialog.markdownDialog.loadFailed": string; // 图片加载失败
    "dialog.simpleDialog.hasUnsavedChange.title": string; // 未保存的更改
    "dialog.simpleDialog.hasUnsavedChange.content": string; // 未保存的更改提示

    // 面板相关 - 播放列表
    "panel.playList.title": string; // 播放列表
    "panel.playList.count": string; // 歌曲数量
    "panel.artistSelect.title": string; // 选择歌手
    "panel.artistSelect.description": string; // 选择歌手说明
    "panel.searchLrc.inputPlaceholder": string; // 搜索歌词输入占位符
    "panel.searchLrc.toast.settingSuccess": string; // 设置成功
    "panel.searchLrc.toast.failToSearch": string; // 设置失败
    "panel.searchLrc.previewLoading": string; // 歌词预览加载中
    "panel.searchLrc.previewEmpty": string; // 无可预览歌词
    "panel.searchLrc.previewFailed": string; // 歌词预览失败
    "panel.searchLrc.previewContentTypes": string; // 歌词预览包含内容
    "panel.searchLrc.previewPart.original": string; // 原文歌词
    "panel.searchLrc.previewPart.translation": string; // 翻译歌词
    "panel.searchLrc.previewPart.romanization": string; // 音译歌词
    "panel.searchLrc.useThisLyric": string; // 使用这条歌词
    "panel.searchLrc.match.exact": string; // 标题和歌手匹配
    "panel.searchLrc.match.title": string; // 标题匹配
    "panel.searchLrc.match.artist": string; // 歌手匹配
    "panel.searchLrc.match.possible": string; // 可能匹配

    // 面板相关 - 添加到歌单
    "panel.addToMusicSheet.title": string; // 添加到歌单
    "panel.addToMusicSheet.newMusicSheet": string; // 新建歌单
    "panel.addToMusicSheet.count": string; // 歌曲数量
    "panel.addToMusicSheet.toast.success": string; // 已添加到歌单
    "panel.addToMusicSheet.toast.fail": string; // 添加到歌单失败
    "panel.associateLrc.title": string; // 关联歌词
    "panel.associateLrc.inputPlaceholder": string; // 输入要关联歌词的歌曲ID
    "panel.associateLrc.targetExpired": string; // 地址失效
    "panel.associateLrc.toast.success": string; // 关联歌词成功
    "panel.associateLrc.toast.fail": string; // 关联歌词失败
    "panel.associateLrc.toast.unlinkSuccess": string; // 取消关联歌词成功
    "panel.createMusicSheet.title": string; // 新建歌单
    "panel.setUserVariables.title": string; // 设置用户变量

    // 面板相关 - 图片查看器
    "panel.imageViewer.saveImage": string; // 保存图片
    "panel.imageViewer.saveImageSuccess": string; // 图片已保存
    "panel.imageViewer.saveImageFail": string; // 保存图片失败

    // 面板相关 - 颜色选择器
    "panel.colorPicker.title": string; // 选择颜色
    "panel.createMusicSheet.inputLabel": string; // 输入框
    "panel.importMusicSheet.title": string; // 导入歌单
    "panel.importMusicSheet.placeholder": string; // 输入目标歌单
    "panel.importMusicSheet.importing": string; // 正在导入中
    "panel.importMusicSheet.prepareImport": string; // 准备导入
    "panel.importMusicSheet.foundSongs": string; // 发现歌曲
    "panel.importMusicSheet.invalidLink": string; // 链接有误或目标歌单为空

    // 面板相关 - 音乐项歌词选项
    "panel.musicItemLyricOptions.author": string; // 作者
    "panel.musicItemLyricOptions.album": string; // 专辑
    "panel.musicItemLyricOptions.toggleDesktopLyric": string; // 桌面歌词开关
    "panel.musicItemLyricOptions.enableDesktopLyric": string; // 开启
    "panel.musicItemLyricOptions.disableDesktopLyric": string; // 关闭
    "panel.musicItemLyricOptions.desktopLyricPermissionError": string; // 桌面歌词权限错误
    "panel.musicItemLyricOptions.uploadLocalLyric": string; // 上传本地歌词
    "panel.musicItemLyricOptions.uploadLocalLyricTranslation": string; // 上传本地歌词翻译
    "panel.musicItemLyricOptions.uploadLocalLyricRomanization": string; // 上传本地音译歌词
    "panel.musicItemLyricOptions.deleteLocalLyric": string; // 删除本地歌词
    "panel.musicItemLyricOptions.settingFail": string; // 设置失败
    "panel.musicItemLyricOptions.deleteFail": string; // 删除失败

    // 面板相关 - 音乐项选项
    "panel.musicItemOptions.author": string; // 作者
    "panel.musicItemOptions.album": string; // 专辑
    "panel.musicItemOptions.share": string; // 分享歌曲
    "panel.musicItemOptions.shareTitle": string; // 歌曲分享标题
    "panel.musicItemOptions.shareDialogTitle": string; // 歌曲分享面板标题
    "panel.musicItemOptions.downloaded": string; // 已下载
    "panel.musicItemOptions.readComment": string; // 查看评论
    "panel.musicItemOptions.deleteLocalDownload": string; // 删除本地下载
    "panel.musicItemOptions.deleteLocalDownloadConfirm": string; // 删除本地下载确认
    "panel.musicItemOptions.associatedLyric": string; // 已关联歌词
    "panel.musicItemOptions.associateLyric": string; // 关联歌词
    "panel.musicItemOptions.unassociateLyric": string; // 解除关联歌词
    "panel.musicItemOptions.unassociateLyricSuccess": string; // 已解除关联歌词
    "panel.musicItemOptions.timingClose": string; // 定时关闭
    "panel.musicItemOptions.clearPluginCache": string; // 清除插件缓存
    "panel.musicItemOptions.cacheCleared": string; // 缓存已清除
    "panel.musicItemOptions.deleteFailed": string; // 删除失败

    // 面板相关 - 音质设置
    "panel.musicQuality.title": string; // 设置音质
    "panel.musicQuality.status.resolved": string; // 已解析播放地址
    "panel.musicQuality.status.metadata": string; // 歌曲元数据声明支持
    "panel.musicQuality.status.declared": string; // 插件声明支持
    "panel.musicQuality.status.unknown": string; // 兼容模式待验证

    // 面板相关 - 音质管理
    "panel.qualityTranslation.title": string; // 音质管理
    "panel.qualityTranslation.description": string; // 音质管理说明
    "panel.qualityTranslation.customKeyPlaceholder": string; // 自定义音质键提示
    "panel.qualityTranslation.builtin": string; // 内置
    "panel.qualityTranslation.labelLabel": string; // 标签
    "panel.qualityTranslation.abbrLabel": string; // 缩写
    "panel.qualityTranslation.resetDefault": string; // 恢复默认
    "panel.qualityTranslation.saveSuccess": string; // 保存成功
    "panel.qualityTranslation.resetTitle": string; // 恢复默认标题
    "panel.qualityTranslation.resetContent": string; // 恢复默认说明
    "panel.qualityTranslation.resetSuccess": string; // 恢复默认成功
    "panel.qualityTranslation.emptyList": string; // 空音质列表
    "panel.qualityTranslation.addInvalid": string; // 添加失败
    "panel.qualityTranslation.addDuplicate": string; // 重复音质键
    "panel.qualityTranslation.deleteSuccess": string; // 删除成功
    "panel.qualityTranslation.deleteBuiltinTitle": string; // 删除内置音质标题
    "panel.qualityTranslation.deleteBuiltinContent": string; // 删除内置音质说明

    // 面板相关 - 音乐标签设置
    "panel.musicMetadataSettings.title": string; // 音乐标签设置
    "panel.musicMetadataSettings.section.basic": string; // 基础
    "panel.musicMetadataSettings.section.lyric": string; // 歌词
    "panel.musicMetadataSettings.section.actions": string; // 操作
    "panel.musicMetadataSettings.writeMetadata": string; // 下载时写入音乐标签
    "panel.musicMetadataSettings.writeCover": string; // 写入封面
    "panel.musicMetadataSettings.writeLyric": string; // 写入歌词
    "panel.musicMetadataSettings.enableWordByWord": string; // 保留逐字歌词
    "panel.musicMetadataSettings.downloadLyricFile": string; // 下载独立歌词文件
    "panel.musicMetadataSettings.lyricFileFormat": string; // 歌词文件格式
    "panel.musicMetadataSettings.lyricFileFormatLrc": string; // LRC
    "panel.musicMetadataSettings.lyricFileFormatTxt": string; // TXT
    "panel.musicMetadataSettings.resetDefault": string; // 恢复默认
    "panel.musicMetadataSettings.saveSuccess": string; // 保存成功
    "panel.musicMetadataSettings.resetSuccess": string; // 恢复默认成功
    "panel.musicMetadataSettings.emptyLyricOrder": string; // 歌词顺序为空
    "panel.musicMetadataSettings.currentLyricOrder": string; // 当前歌词顺序
    "panel.musicMetadataSettings.noLyricOrder": string; // 未选择歌词内容
    "panel.musicMetadataSettings.lyric.original": string; // 原文歌词
    "panel.musicMetadataSettings.lyric.translation": string; // 翻译歌词
    "panel.musicMetadataSettings.lyric.romanization": string; // 音译歌词

    // 面板相关 - 通过ID播放
    "panel.playById.title": string; // 通过ID播放
    "panel.playById.selectPlugin": string; // 选择插件
    "panel.playById.inputLabel": string; // 输入ID
    "panel.playById.placeholder": string; // 输入提示
    "panel.playById.hint": string; // 使用提示
    "panel.playById.qqHint": string; // QQ音乐提示
    "panel.playById.selectPluginFirst": string; // 请先选择插件
    "panel.playById.inputIdFirst": string; // 请先输入ID
    "panel.playById.unknownArtist": string; // 未知歌手
    "panel.playById.playingNow": string; // 开始播放
    "panel.playById.fetchFailed": string; // 获取歌曲信息失败

    // 面板相关 - 搜索歌词
    "panel.searchLrc.unnamed": string; // 未命名
    "panel.searchLrc.notSupported": string; // 搜索歌词

    // 面板相关 - 字体大小设置
    "panel.setFontSize.title": string; // 设置字体大小
    "panel.setFontSize.small": string; // 小
    "panel.setFontSize.standard": string; // 标准
    "panel.setFontSize.large": string; // 大
    "panel.setFontSize.extraLarge": string; // 超大

    // 面板相关 - 歌词偏移设置
    "panel.setLyricOffset.title": string; // 设置歌词进度
    "panel.setLyricOffset.normal": string; // 正常
    "panel.setLyricOffset.delay": string; // 延后
    "panel.setLyricOffset.advance": string; // 提前
    "panel.setLyricOffset.reset": string; // 重置

    // 面板相关 - 简单输入
    "panel.simpleInput.inputLabel": string; // 输入框

    // 面板相关 - 定时关闭
    "panel.timingClose.countdown": string; // 关闭倒计时
    "panel.timingClose.customize": string; // 自定义
    "panel.timingClose.cancelScheduleClose": string; // 取消定时关闭
    "panel.timingClose.closeAfterPlay": string; // 播放完歌曲再关闭

    // 面板相关 - 播放速度
    "panel.playRate.title": string; // 播放速度

    // 面板相关 - 歌单标签
    "panel.sheetTags.title": string; // 歌单类别

    // LX 自定义源相关
    "lxSource.title": string; // LX 自定义源
    "lxSource.import": string; // 导入 LX 自定义源
    "lxSource.importFromUrl": string; // 从 URL 导入 LX 自定义源
    "lxSource.importFromLocal": string; // 从本地文件导入 LX 自定义源
    "lxSource.importUrlPlaceholder": string; // LX 自定义源 URL 输入提示
    "lxSource.empty": string; // LX 自定义源空列表
    "lxSource.enabled": string; // 已启用
    "lxSource.disabled": string; // 已停用
    "lxSource.delete": string; // 删除 LX 自定义源
    "lxSource.deleteConfirm": string; // 删除 LX 自定义源确认
    "lxSource.update": string; // 更新 LX 自定义源
    "lxSource.updateSuccess": string; // LX 自定义源更新成功
    "lxSource.updateFailed": string; // LX 自定义源更新失败
    "lxSource.installSuccess": string; // LX 自定义源安装成功
    "lxSource.installFailed": string; // LX 自定义源安装失败
    "lxSource.missingName": string; // LX 自定义源缺少名称
    "lxSource.invalid": string; // LX 自定义源无效
    "lxSource.sourceUrl": string; // LX 自定义源来源 URL
    "lxSource.author": string; // LX 自定义源作者
    "lxSource.version": string; // LX 自定义源版本
    "lxSource.redirectTargetName": string; // LX 自定义源重定向目标名称
    "lxSource.redirectTargetUnavailable": string; // LX 自定义源重定向目标不可用

    // 播放模式相关
    "repeatMode.SHUFFLE": string; // 随机播放
    "repeatMode.QUEUE": string; // 列表循环
    "repeatMode.SINGLE": string; // 单曲循环

    "scheme.searchPlayFailed": string; // Scheme 搜索播放失败
    "scheme.confirmSearchPlayTitle": string;
    "scheme.confirmSearchPlayContent": string;
    "scheme.confirmSearchPlayOk": string;
    "scheme.confirmRemoteInstallTitle": string;
    "scheme.confirmRemoteInstallContent": string;
    "scheme.confirmInstallOk": string;
    "scheme.kindLxSource": string;
    "scheme.kindPlugin": string;
    "scheme.localPluginUnsupportedScheme": string;
    "scheme.confirmLocalPluginTitle": string;
    "scheme.confirmLocalPluginContent": string;
    "scheme.confirmLocalPluginNamedContent": string;
    "shareCard.title": string;
    "shareCard.preview": string;
    "shareCard.select": string;
    "shareCard.selected": string;
    "shareCard.line": string;
    "shareCard.noLyrics": string;
    "shareCard.reloadLyrics": string;
    "shareCard.translation": string;
    "shareCard.preparing": string;
    "shareCard.link": string;
    "shareCard.save": string;
    "shareCard.image": string;
    "shareCard.saved": string;
    "shareCard.failed": string;
    "shareCard.cancel": string;
    "shareCard.stage.preparing": string;
    "shareCard.stage.saving": string;
    "shareCard.stage.sharing": string;
    "shareCard.failed.capture": string;
    "shareCard.failed.file": string;
    "shareCard.failed.save": string;
    "shareCard.failed.share": string;
    "lyricTools.title": string;
    "lyricTools.focus": string;
    "lyricTools.translation": string;
    "lyricTools.romanization": string;
    "lyricTools.offset": string;
    "lyricTools.search": string;
    "lyricTools.manage": string;
    "homeOrder.title": string;
    "homeOrder.description": string;
    "homeOrder.continue": string;
    "homeOrder.discovery": string;
    "homeOrder.recent": string;
    "homeOrder.shortcuts": string;
    "homeOrder.reset": string;
    "homeOrder.up": string;
    "homeOrder.down": string;
    "playbackInfo.title": string;
    "playbackInfo.unknown": string;
    "playbackInfo.noTrack": string;
    "playbackInfo.note": string;
    "playbackInfo.loading": string;
    "playbackInfo.originalSource": string;
    "playbackInfo.playbackSource": string;
    "playbackInfo.qualityLabel": string;
    "playbackInfo.codec": string;
    "playbackInfo.sampleRate": string;
    "playbackInfo.channelCount": string;
    "playbackInfo.bitrate": string;
    "playbackInfo.refresh": string;
}

// 语言接口定义
export interface ILanguage {
    locale: string; // 语言代码
    name: string; // 语言名称
    languageData: ILanguageData; // 语言数据
}
