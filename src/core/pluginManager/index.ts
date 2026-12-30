import {
    emptyFunction,
    localPluginHash,
    localPluginPlatform,
} from "@/constants/commonConst";
import pathConst from "@/constants/pathConst";
import {
    IInstallPluginConfig,
    IInstallPluginResult,
    IPluginManager,
} from "@/types/core/pluginManager";
import { removeAllMediaExtra } from "@/utils/mediaExtra";
import { compare } from "compare-versions";
import EventEmitter from "eventemitter3";
import { readAsStringAsync } from "expo-file-system/legacy";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useEffect, useState } from "react";
import { ToastAndroid } from "react-native";
import { copyFile, readDir, readFile, unlink, writeFile } from "react-native-fs";
import { devLog, errorLog, trace } from "../../utils/log";
import pluginMeta from "./meta";
import {
    notifyPluginRuntimeChanged,
    usePluginRuntimeRevision,
} from "./enabledRevision";
import {
    builtinLyricPlugins,
    clearInstalledPluginStorage,
    localFilePlugin,
    Plugin,
    PluginErrorReason,
    PluginState,
} from "./plugin";
import i18n from "../i18n";
import getOrCreateMMKV from "@/utils/getOrCreateMMKV";
import { safeParse } from "@/utils/jsonUtil";
import { IInjectable } from "@/types/infra";
import { IAppConfig } from "@/types/core/config";
import delay from "@/utils/delay";
import { recordPluginInstallFailure } from "./diagnostics";
import { validateRemoteInstallUrl } from "@/utils/remoteInstallUrl";
import type { IPluginCapability } from "@/types/core/pluginManager";
import { createRestrictedHttpClient } from "@/utils/restrictedHttpClient";

const pluginsAtom = atom<Plugin[]>([]);
const pluginCacheStore = getOrCreateMMKV("plugin.cache");
const remoteHttpClient = createRestrictedHttpClient();

function getHttpStatus(error: any) {
    return (
        error?.response?.status ??
        error?.response?.statusCode ??
        error?.status ??
        error?.statusCode
    );
}

function getPluginInstallParseFailureReason(plugin: Plugin) {
    return plugin.errorMessage ||
        plugin.errorReason === PluginErrorReason.VersionNotMatch
        ? "parse"
        : "unrecognized";
}

function recordFailedInstallResult(result: IInstallPluginResult) {
    recordPluginInstallFailure(result);
    return result;
}

/**
 * 安装时的能力审批已取消，此函数恒返回 null（即「不拦截」）。
 *
 * 审批的前提是「未批准的能力可以被有效拒绝」，而插件与应用同处一个 JS
 * realm，任何这一层的限制都能被一行代码绕过。真机上的实际后果是：三个上游
 * 官方可用的插件全部卡在这道弹窗后面装不上，而恶意插件完全不受影响。
 *
 * 保留函数与调用点、而不是逐处删除判断：`detectPluginCapabilities` 的结果
 * 仍然写入插件元数据供诊断使用，且若日后把 JS 执行挪到真正隔离的环境
 * （例如原生侧独立引擎 + 宿主代发请求），审批才重新具备意义，届时只需改这里。
 */
function getCapabilityApprovalResult(
    funcCode: string,
    approvedCapabilities: Iterable<IPluginCapability> | undefined,
    sourceType: IInstallPluginResult["sourceType"],
    pluginUrl: string,
): IInstallPluginResult | null {
    void funcCode;
    void approvedCapabilities;
    void sourceType;
    void pluginUrl;
    return null;
}

const ee = new EventEmitter<{
    "order-updated": () => void;
    "enabled-updated": (pluginName: string, enabled: boolean) => void;
}>();

class PluginManager implements IPluginManager, IInjectable {
    private appConfigService!: IAppConfig;

    injectDependencies(config: IAppConfig): void {
        this.appConfigService = config;
    }

    /**
     * 获取当前存储的插件列表
     * @returns 插件实例数组
     */
    private getPlugins() {
        return getDefaultStore().get(pluginsAtom);
    }

    /**
     * 更新存储中的插件列表
     * @param plugins - 要设置的插件实例数组
     */
    private setPlugins(plugins: Plugin[]) {
        getDefaultStore().set(pluginsAtom, plugins);

        // 清理缓存中已卸载的插件
        const installedPaths = new Set(plugins.map(plugin => plugin.path));
        const cachedKeys = pluginCacheStore.getAllKeys();
        cachedKeys.forEach(key => {
            if (!installedPaths.has(key)) {
                pluginCacheStore.delete(key);
            }
        });

        plugins.forEach(it => {
            this.updatePluginCache(it);
        });
        notifyPluginRuntimeChanged();
    }

    private updatePluginCache(plugin: Plugin) {
        if (plugin.path && plugin.state === PluginState.Mounted) {
            pluginCacheStore.set(
                plugin.path,
                JSON.stringify({
                    name: plugin.name,
                    hash: plugin.hash,
                    path: plugin.path,
                    instance: plugin.instance,
                    supportedMethods: [...plugin.supportedMethods],
                    runtimeCapabilities: [...plugin.runtimeCapabilities],
                }),
            );
        }
    }

    /**
     * 初始化插件管理器，从文件系统加载所有插件
     * 读取插件目录中的所有.js文件并创建插件实例
     * @throws 如果插件初始化失败则抛出异常
     */
    async setup() {
        try {
            await pluginMeta.migratePluginMeta();
            // 加载插件
            const pluginsFileItems = await readDir(pathConst.pluginPath);
            const allPlugins: Array<Plugin> = [];
            const loadedHashes = new Set<string>();


            for (let i = 0; i < pluginsFileItems.length; ++i) {
                const pluginFileItem = pluginsFileItems[i];
                trace("初始化插件", pluginFileItem);
                if (
                    pluginFileItem.isFile() &&
                    (pluginFileItem.name?.endsWith?.(".js") ||
                        pluginFileItem.path?.endsWith?.(".js"))
                ) {
                    // 如果存在缓存信息
                    let plugin: Plugin;
                    let isLazyLoad = false;
                    const lazyLoadPlugin =
                        this.appConfigService.getConfig("basic.lazyLoadPlugin") !==
                        false;
                    if (
                        lazyLoadPlugin &&
                        pluginCacheStore.contains(pluginFileItem.path)
                    ) {
                        isLazyLoad = true;
                        const lazyProps = safeParse(
                            pluginCacheStore.getString(pluginFileItem.path),
                        );
                        if (lazyProps?.name && lazyProps?.hash) {
                            lazyProps.loadFuncCode = async () =>
                                await readFile(pluginFileItem.path, "utf8");
                            plugin = new Plugin(
                                null,
                                pluginFileItem.path,
                                lazyProps,
                                {
                                    grantedCapabilities:
                                        pluginMeta.getApprovedCapabilities(
                                            lazyProps.name,
                                        ),
                                    legacyInstalled:
                                        !pluginMeta.hasCapabilityDecision(
                                            lazyProps.name,
                                        ),
                                },
                            );
                        } else {
                            isLazyLoad = false;
                            pluginCacheStore.delete(pluginFileItem.path);
                            const funcCode = await readFile(
                                pluginFileItem.path,
                                "utf8",
                            );
                            plugin = new Plugin(
                                funcCode,
                                pluginFileItem.path,
                                null,
                                { legacyInstalled: true },
                            );
                        }
                    } else {
                        const funcCode = await readFile(
                            pluginFileItem.path,
                            "utf8",
                        );
                        plugin = new Plugin(
                            funcCode,
                            pluginFileItem.path,
                            null,
                            { legacyInstalled: true },
                        );
                    }

                    if (loadedHashes.has(plugin.hash)) {
                        // 重复插件，直接忽略
                        continue;
                    }
                    if (plugin.state === PluginState.Mounted || isLazyLoad) {
                        loadedHashes.add(plugin.hash);
                        allPlugins.push(plugin);
                        if (plugin.state === PluginState.Mounted) {
                            pluginMeta.setApprovedCapabilities(
                                plugin.name,
                                [...plugin.runtimeCapabilities],
                            );
                        }
                    }
                }
            }

            this.setPlugins(allPlugins);
            // 异步初始化插件

            delay(10_000, true).then(async () => {
                for (let i = 0; i < allPlugins.length; ++i) {
                    const plugin = allPlugins[i];

                    if (plugin.state === PluginState.Initializing) {
                        await plugin.ensureMounted();
                        pluginMeta.setApprovedCapabilities(
                            plugin.name,
                            [...plugin.runtimeCapabilities],
                        );
                        this.updatePluginCache(plugin);
                    }
                }
            });
        } catch (e: any) {
            ToastAndroid.show(
                `插件初始化失败:${e?.message ?? e}`,
                ToastAndroid.LONG,
            );
            errorLog("插件初始化失败", e?.message);
            throw e;
        }

        Plugin.injectDependencies(this);
    }

    /**
     * 从本地文件安装插件
     * @param pluginPath - 插件文件路径
     * @param config - 安装配置选项
     * @param config.notCheckVersion - 为true时跳过版本检查
     * @param config.useExpoFs - 为true时使用Expo文件系统代替React Native的文件系统
     * @returns 安装结果，包含成功状态和相关信息
     */
    async installPluginFromLocalFile(
        pluginPath: string,
        config?: IInstallPluginConfig & {
            useExpoFs?: boolean;
        },
    ): Promise<IInstallPluginResult> {
        let funcCode: string;
        try {
            if (config?.useExpoFs) {
                funcCode = await readAsStringAsync(pluginPath);
            } else {
                funcCode = await readFile(pluginPath, "utf8");
            }
        } catch (e: any) {
            return recordFailedInstallResult({
                success: false,
                message: e?.message ?? "本地插件读取失败",
                pluginUrl: pluginPath,
                sourceType: "local-file",
                failureReason: "file-read",
                retryable: true,
            });
        }

        try {
            if (funcCode) {
                const approvedCapabilities = new Set([
                    ...(config?.expectedPluginName
                        ? pluginMeta.getApprovedCapabilities(
                            config.expectedPluginName,
                        )
                        : []),
                    ...(config?.approvedCapabilities ?? []),
                ]);
                const approvalResult = getCapabilityApprovalResult(
                    funcCode,
                    approvedCapabilities,
                    "local-file",
                    pluginPath,
                );
                if (approvalResult) {
                    return approvalResult;
                }
                const plugin = new Plugin(funcCode, pluginPath, null, {
                    grantedCapabilities: approvedCapabilities,
                });
                if (
                    config?.expectedPluginName &&
                    plugin.name !== config.expectedPluginName
                ) {
                    return recordFailedInstallResult({
                        success: false,
                        message: `选择的插件是「${plugin.name || "unknown"}」，不是「${config.expectedPluginName}」`,
                        pluginName: plugin.name || undefined,
                        pluginVersion: plugin.instance.version,
                        pluginUrl: pluginPath,
                        sourceType: "local-file",
                        failureReason: "unknown",
                        retryable: true,
                    });
                }
                let allPlugins = [...this.getPlugins()];

                const _pluginIndex = allPlugins.findIndex(
                    p => p.hash === plugin.hash,
                );
                if (_pluginIndex !== -1) {
                    // 静默忽略
                    return {
                        success: true,
                        message: "插件已安装",
                        pluginName: plugin.name,
                        pluginHash: plugin.hash,
                        pluginVersion: plugin.instance.version,
                        sourceType: "local-file",
                    };
                }
                const oldVersionPlugin = allPlugins.find(
                    p => p.name === plugin.name,
                );
                if (oldVersionPlugin && !config?.notCheckVersion) {
                    if (
                        compare(
                            oldVersionPlugin.instance.version ?? "",
                            plugin.instance.version ?? "",
                            ">",
                        )
                    ) {
                        return recordFailedInstallResult({
                            success: false,
                            message: "已安装更新版本的插件",
                            pluginName: plugin.name,
                            pluginHash: plugin.hash,
                            pluginVersion: plugin.instance.version,
                            sourceType: "local-file",
                            failureReason: "newer-version-installed",
                            retryable: false,
                        });
                    }
                }

                if (plugin.state === PluginState.Mounted) {
                    const fn = nanoid();
                    const _pluginPath = `${pathConst.pluginPath}${fn}.js`;
                    if (config?.useExpoFs) {
                        await writeFile(_pluginPath, funcCode, "utf8");
                    } else {
                        await copyFile(pluginPath, _pluginPath);
                    }
                    plugin.path = _pluginPath;
                    pluginMeta.setApprovedCapabilities(
                        plugin.name,
                        [...plugin.runtimeCapabilities],
                    );
                    if (oldVersionPlugin) {
                        allPlugins = allPlugins.filter(
                            _ => _.hash !== oldVersionPlugin.hash,
                        );
                    }
                    allPlugins = allPlugins.concat(plugin);
                    this.setPlugins(allPlugins);
                    if (oldVersionPlugin) {
                        try {
                            await unlink(oldVersionPlugin.path);
                        } catch {}
                    }

                    return {
                        success: true,
                        pluginName: plugin.name,
                        pluginHash: plugin.hash,
                        pluginVersion: plugin.instance.version,
                        sourceType: "local-file",
                    };
                }
                return recordFailedInstallResult({
                    success: false,
                    message: plugin.errorMessage
                        ? `插件无法解析: ${plugin.errorMessage}`
                        : "插件无法解析",
                    pluginName: plugin.name || undefined,
                    pluginVersion: plugin.instance.version,
                    sourceType: "local-file",
                    failureReason: getPluginInstallParseFailureReason(plugin),
                    retryable: false,
                });
            }
            return recordFailedInstallResult({
                success: false,
                message: "插件无法识别",
                sourceType: "local-file",
                failureReason: "unrecognized",
                retryable: false,
            });
        } catch (e: any) {
            return recordFailedInstallResult({
                success: false,
                message: e?.message ?? "插件安装失败",
                pluginUrl: pluginPath,
                sourceType: "local-file",
                failureReason: "unknown",
                retryable: false,
            });
        }
    }

    /**
     * 从URL安装插件
     * @param url - 下载插件的URL
     * @param config - 安装配置选项
     * @param config.notCheckVersion - 为true时跳过版本检查
     * @returns 安装结果，包含成功状态和相关信息
     */
    async installPluginFromUrl(
        url: string,
        config?: IInstallPluginConfig,
    ): Promise<IInstallPluginResult> {
        const validation = validateRemoteInstallUrl(url);
        if (!validation.ok) {
            return recordFailedInstallResult({
                success: false,
                message: validation.reason,
                pluginUrl: url,
                sourceType: "network",
                failureReason: "network",
                retryable: false,
            });
        }
        url = validation.url;
        let funcCode: string;
        try {
            funcCode = (
                await remoteHttpClient.get(url, {
                    ...(config?.timeout ? { timeout: config.timeout } : {}),
                    // Do not follow a validated HTTPS URL into an HTTP/private
                    // endpoint. Callers can explicitly provide a new URL.
                    maxRedirects: 0,
                    headers: {
                        "Cache-Control": "no-cache",
                        Pragma: "no-cache",
                        Expires: "0",
                    },
                })
            ).data;
        } catch (e: any) {
            devLog("error", "URL安装插件失败", e, e?.message);
            errorLog("URL安装插件失败", e);

            const isNotFound = getHttpStatus(e) === 404;
            return recordFailedInstallResult({
                success: false,
                message: isNotFound
                    ? "插件不存在，请联系插件作者"
                    : e?.message ?? "",
                pluginUrl: url,
                sourceType: "network",
                failureReason: isNotFound ? "not-found" : "network",
                retryable: !isNotFound,
            });
        }

        try {
            if (funcCode) {
                const sourcePlugin = this.getPlugins().find(plugin => {
                    const sourceUrl = plugin.instance.srcUrl;
                    if (!sourceUrl) {
                        return false;
                    }
                    const sourceValidation =
                        validateRemoteInstallUrl(sourceUrl);
                    return sourceValidation.ok &&
                        sourceValidation.url === url;
                });
                const approvedCapabilities = new Set([
                    ...(sourcePlugin
                        ? pluginMeta.getApprovedCapabilities(
                            sourcePlugin.name,
                        )
                        : []),
                    ...(config?.approvedCapabilities ?? []),
                ]);
                const approvalResult = getCapabilityApprovalResult(
                    funcCode,
                    approvedCapabilities,
                    "network",
                    url,
                );
                if (approvalResult) {
                    return approvalResult;
                }
                const plugin = new Plugin(funcCode, "", null, {
                    grantedCapabilities: approvedCapabilities,
                });
                let allPlugins = [...this.getPlugins()];
                const pluginIndex = allPlugins.findIndex(
                    p => p.hash === plugin.hash,
                );
                if (pluginIndex !== -1) {
                    // 静默忽略
                    return {
                        success: true,
                        message: "插件已安装",
                        pluginName: plugin.name,
                        pluginHash: plugin.hash,
                        pluginUrl: url,
                        pluginVersion: plugin.instance.version,
                        sourceType: "network",
                    };
                }
                const oldVersionPlugin = allPlugins.find(
                    p => p.name === plugin.name,
                );
                if (oldVersionPlugin && !config?.notCheckVersion) {
                    if (
                        compare(
                            oldVersionPlugin.instance.version ?? "",
                            plugin.instance.version ?? "",
                            ">",
                        )
                    ) {
                        return recordFailedInstallResult({
                            success: false,
                            message: "已安装更新版本的插件",
                            pluginName: plugin.name,
                            pluginHash: plugin.hash,
                            pluginUrl: url,
                            pluginVersion: plugin.instance.version,
                            sourceType: "network",
                            failureReason: "newer-version-installed",
                            retryable: false,
                        });
                    }
                }

                if (plugin.state === PluginState.Mounted) {
                    const fn = nanoid();
                    const _pluginPath = `${pathConst.pluginPath}${fn}.js`;
                    await writeFile(_pluginPath, funcCode, "utf8");
                    plugin.path = _pluginPath;
                    pluginMeta.setApprovedCapabilities(
                        plugin.name,
                        [...plugin.runtimeCapabilities],
                    );
                    allPlugins = allPlugins.concat(plugin);
                    if (oldVersionPlugin) {
                        allPlugins = allPlugins.filter(
                            _ => _.hash !== oldVersionPlugin.hash,
                        );
                    }
                    this.setPlugins(allPlugins);
                    if (oldVersionPlugin) {
                        try {
                            await unlink(oldVersionPlugin.path);
                        } catch {}
                    }
                    return {
                        success: true,
                        pluginName: plugin.name,
                        pluginHash: plugin.hash,
                        pluginUrl: url,
                        pluginVersion: plugin.instance.version,
                        sourceType: "network",
                    };
                }
                return recordFailedInstallResult({
                    success: false,
                    message: plugin.errorMessage
                        ? `插件无法解析: ${plugin.errorMessage}`
                        : "插件无法解析",
                    pluginUrl: url,
                    pluginName: plugin.name || undefined,
                    pluginVersion: plugin.instance.version,
                    sourceType: "network",
                    failureReason: getPluginInstallParseFailureReason(plugin),
                    retryable: false,
                });
            } else {
                return recordFailedInstallResult({
                    success: false,
                    message: "插件无法识别",
                    pluginUrl: url,
                    sourceType: "network",
                    failureReason: "unrecognized",
                    retryable: false,
                });
            }
        } catch (e: any) {
            devLog("error", "URL安装插件失败", e, e?.message);
            errorLog("URL安装插件失败", e);

            return recordFailedInstallResult({
                success: false,
                message: e?.message ?? "",
                pluginUrl: url,
                sourceType: "network",
                failureReason: "unknown",
                retryable: false,
            });
        }
    }

    /**
     * 通过哈希值卸载插件
     * @param hash - 要卸载的插件哈希值
     */
    async uninstallPlugin(hash: string) {
        let plugins = [...this.getPlugins()];
        const targetIndex = plugins.findIndex(_ => _.hash === hash);
        if (targetIndex !== -1) {
            try {
                const pluginName = plugins[targetIndex].name;
                await unlink(plugins[targetIndex].path);
                plugins = plugins.filter(_ => _.hash !== hash);
                this.setPlugins(plugins);
                // 防止其他重名
                if (plugins.every(_ => _.name !== pluginName)) {
                    removeAllMediaExtra(pluginName);
                    pluginMeta.clearApprovedCapabilities(pluginName);
                    clearInstalledPluginStorage(pluginName);
                }
            } catch {}
        }
    }

    /**
     * 卸载系统中的所有插件
     * 同时清理媒体额外数据并删除插件文件
     */
    async uninstallAllPlugins() {
        await Promise.all(
            this.getPlugins().map(async plugin => {
                try {
                    await unlink(plugin.path);
                } catch {}
                const pluginName = plugin.name;
                removeAllMediaExtra(pluginName);
                pluginMeta.clearApprovedCapabilities(pluginName);
                clearInstalledPluginStorage(pluginName);
            }),
        );
        this.setPlugins([]);

        /** 清除空余文件，异步做就可以了 */
        readDir(pathConst.pluginPath)
            .then(fns => {
                fns.forEach(fn => {
                    unlink(fn.path).catch(emptyFunction);
                });
            })
            .catch(emptyFunction);
    }

    /**
     * 使用插件的源URL更新插件
     * @param plugin - 要更新的插件实例
     * @throws 如果插件没有源URL或更新失败时抛出错误
     */
    async updatePlugin(
        plugin: Plugin,
        approvedCapabilities: IPluginCapability[] = [],
    ) {
        const updateUrl = plugin.instance.srcUrl;
        if (!updateUrl) {
            throw new Error("没有更新源");
        }
        try {
            const result = await this.installPluginFromUrl(updateUrl, {
                approvedCapabilities: [
                    ...pluginMeta.getApprovedCapabilities(plugin.name),
                    ...approvedCapabilities,
                ],
            });
            if (result.message === "插件已安装") {
                throw new Error("插件已安装");
            }
            if (!result.success) {
                const error = new Error(
                    result.message || "插件更新失败",
                ) as Error & {
                    requiredCapabilities?: IPluginCapability[];
                };
                error.requiredCapabilities = result.requiredCapabilities;
                throw error;
            }
        } catch (e: any) {
            if (e.message === "插件已安装") {
                throw new Error(i18n.t("checkUpdate.error.latestVersion"));
            } else {
                throw e;
            }
        }
    }

    /**
     * 通过媒体项的平台信息获取对应的插件
     * @param mediaItem - 包含平台信息的媒体项
     * @returns 与媒体平台匹配的插件实例或undefined
     */
    getByMedia(mediaItem: ICommon.IMediaBase) {
        return this.getByName(mediaItem?.platform);
    }

    /**
     * 通过名称获取插件
     * @param name - 要查找的插件名称
     * @returns 匹配名称的插件实例或本地文件插件
     */
    getByName(name: string) {
        return name === localPluginPlatform
            ? localFilePlugin
            : builtinLyricPlugins.find(_ => _.name === name) ??
                this.getPlugins().find(_ => _.name === name);
    }

    /**
     * 通过哈希值获取插件
     * @param hash - 要查找的插件哈希值
     * @returns 匹配哈希的插件实例或本地文件插件
     */
    getByHash(hash: string) {
        return hash === localPluginHash
            ? localFilePlugin
            : builtinLyricPlugins.find(_ => _.hash === hash) ??
                this.getPlugins().find(_ => _.hash === hash);
    }

    /**
     * 获取所有已启用的插件
     * @returns 已启用的插件实例数组
     */
    getEnabledPlugins() {
        return this.getPlugins().filter(it =>
            pluginMeta.isPluginEnabled(it.name),
        );
    }

    /**
     * 获取按顺序排序的所有插件
     * @returns 按定义顺序排序的插件实例数组
     */
    getSortedPlugins() {
        const order = pluginMeta.getPluginOrder();
        return [...this.getPlugins()].sort((a, b) =>
            (order[a.name] ?? Infinity) - (order[b.name] ?? Infinity) < 0
                ? -1
                : 1,
        );
    }

    /**
     * 获取所有支持搜索功能的已启用插件
     * @param supportedSearchType - 可选的搜索媒体类型过滤器
     * @returns 可搜索的插件实例数组
     */
    getSearchablePlugins(supportedSearchType?: ICommon.SupportMediaType) {
        const pluginMatches = (it: Plugin) =>
            it.supportedMethods.has("search") &&
            (supportedSearchType && it.instance.supportedSearchType
                ? it.instance.supportedSearchType.includes(
                    supportedSearchType,
                )
                : true);

        const installedPlugins = this.getPlugins().filter(
            it =>
                pluginMeta.isPluginEnabled(it.name) &&
                pluginMatches(it),
        );
        const builtinPlugins = supportedSearchType === "lyric"
            ? builtinLyricPlugins.filter(pluginMatches)
            : [];
        return installedPlugins.concat(builtinPlugins);
    }

    /**
     * 获取所有支持搜索功能的已启用插件，并按顺序排序
     * @param supportedSearchType - 可选的搜索媒体类型过滤器
     * @returns 按顺序排序的可搜索插件实例数组
     */
    getSortedSearchablePlugins(supportedSearchType?: ICommon.SupportMediaType) {
        const order = pluginMeta.getPluginOrder();
        return [...this.getSearchablePlugins(supportedSearchType)].sort(
            (a, b) => {
                const aOrder = order[a.name] ?? Number.MAX_SAFE_INTEGER;
                const bOrder = order[b.name] ?? Number.MAX_SAFE_INTEGER;
                const diff = aOrder - bOrder;
                if (diff === 0) {
                    return 0;
                }
                return diff < 0 ? -1 : 1;
            },
        );
    }

    /**
     * 获取所有实现特定功能的已启用插件
     * @param ability - 要检查的方法/功能名称
     * @returns 具有指定功能的插件实例数组
     */
    getPluginsWithAbility(ability: keyof IPlugin.IPluginInstanceMethods) {
        return this.getPlugins().filter(
            it =>
                pluginMeta.isPluginEnabled(it.name) &&
                it.supportedMethods.has(ability),
        );
    }

    /**
     * 获取所有实现特定功能的已启用插件，并按顺序排序
     * @param ability - 要检查的方法/功能名称
     * @returns 按顺序排序的具有指定功能的插件实例数组
     */
    getSortedPluginsWithAbility(ability: keyof IPlugin.IPluginInstanceMethods) {
        const order = pluginMeta.getPluginOrder();
        return [...this.getPluginsWithAbility(ability)].sort((a, b) =>
            (order[a.name] ?? Infinity) - (order[b.name] ?? Infinity) < 0
                ? -1
                : 1,
        );
    }

    /**
     * 设置插件的启用状态并发送事件通知
     * @param plugin - 要修改的插件实例
     * @param enabled - 是否启用插件
     */
    setPluginEnabled(plugin: Plugin, enabled: boolean) {
        // 先落盘再通知：监听方会马上用 isPluginEnabled 重新算
        pluginMeta.setPluginEnabled(plugin.name, enabled);
        ee.emit("enabled-updated", plugin.name, enabled);
        notifyPluginRuntimeChanged();
    }

    /**
     * 检查插件是否已启用
     * @param plugin - 要检查的插件实例
     * @returns 表示插件是否启用的布尔值
     */
    isPluginEnabled(plugin: Plugin) {
        return pluginMeta.isPluginEnabled(plugin.name);
    }

    /**
     * 设置插件的排序顺序并发送顺序更新事件
     * @param sortedPlugins - 按期望顺序排列的插件实例数组
     */
    setPluginOrder(sortedPlugins: Plugin[]) {
        const orderMap: Record<string, number> = {};
        sortedPlugins.forEach((plugin, index) => {
            orderMap[plugin.name] = index;
        });
        pluginMeta.setPluginOrder(orderMap);
        ee.emit("order-updated");
    }

    setUserVariables(plugin: Plugin, userVariables: Record<string, string>) {
        pluginMeta.setUserVariables(plugin.name, userVariables);
        notifyPluginRuntimeChanged();
    }

    getUserVariables(plugin: Plugin) {
        return pluginMeta.getUserVariables(plugin.name);
    }

    setAlternativePluginName(plugin: Plugin, alternativePluginName: string | null) {
        pluginMeta.setAlternativePlugin(plugin.name, alternativePluginName);
    }

    getAlternativePluginName(plugin: Plugin) {
        return pluginMeta.getAlternativePlugin(plugin.name);
    }

    getAlternativePlugin(plugin: Plugin) {
        const alternativePluginName = this.getAlternativePluginName(plugin);
        if (alternativePluginName) {
            return this.getByName(alternativePluginName);
        }
        return null;
    }

    getPluginsCount() {
        return this.getPlugins().length;
    }

    clearPluginCache() {
        pluginCacheStore.clearAll();
    }

    getPluginCacheCount() {
        return pluginCacheStore.getAllKeys().length;
    }
}

const pluginManager = new PluginManager();

export const usePlugins = () => useAtomValue(pluginsAtom);

export { usePluginRuntimeRevision };

/** 排好序的插件；插件启用或停用时也会换成新数组，依赖它的计算会重新算 */
export function useSortedPlugins() {
    const plugins = useAtomValue(pluginsAtom);
    const runtimeRevision = usePluginRuntimeRevision();
    const [sortedPlugins, setSortedPlugins] = useState<Plugin[]>(
        pluginManager.getSortedPlugins(),
    );

    useEffect(() => {
        const callback = () => {
            const order = pluginMeta.getPluginOrder();
            setSortedPlugins(
                [...plugins].sort((a, b) =>
                    (order[a.name] ?? Infinity) - (order[b.name] ?? Infinity) <
                    0
                        ? -1
                        : 1,
                ),
            );
        };

        ee.on("order-updated", callback);
        callback();
        return () => {
            ee.off("order-updated", callback);
        };
    }, [plugins, runtimeRevision]);

    return sortedPlugins;
}

export function usePluginEnabled(plugin: Plugin) {
    const [enabled, setEnabled] = useState(
        pluginManager.isPluginEnabled(plugin),
    );

    useEffect(() => {
        const callback = (pluginName: string, _enabled: boolean) => {
            if (pluginName === plugin?.name) {
                setEnabled(_enabled);
            }
        };

        ee.on("enabled-updated", callback);
        return () => {
            ee.off("enabled-updated", callback);
        };
    }, [plugin]);

    return enabled;
}

export default pluginManager;
export { Plugin };
