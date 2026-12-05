import Backup from "@/core/backup";
import Config from "@/core/appConfig";
import { errorLog, trace } from "@/utils/log";
import network from "@/utils/network";
import PersistStatus from "@/utils/persistStatus";
import { validateWebdavUrl } from "./webdavUrl";
import SecureCredential, {
    webdavPasswordCredentialKey,
} from "@/native/secureCredential";
import { createRestrictedWebdavFacade } from "./pluginManager/restrictedWebdav";
import { webdavRuntime as webdav } from "./pluginManager/webdavRuntime";

export type IWebdavAutoBackupInterval = "off" | "daily" | "weekly";
type IWebdavAutoBackupSkipReason = "wifiOnly";
type IWebdavAutoBackupCheckResult =
    | { action: "run" }
    | { action: "idle" }
    | { action: "skip"; reason: IWebdavAutoBackupSkipReason };

const legacyRoot = "/MusicFree";
const webdavRootPath = "/MusicFree-mpv";
const webdavLatestBackupPath = `${webdavRootPath}/MusicFreeBackup.json`;
const webdavHistoryDir = `${webdavRootPath}/Backups`;
const webdavHistoryKeepCount = 10;
const webdavBackupMaxBytes = 32 * 1024 * 1024;
const restrictedWebdav = createRestrictedWebdavFacade(webdav, {
    allowHttp: true,
    allowPrivateHosts: true,
    maxRequestBytes: webdavBackupMaxBytes,
    maxResponseBytes: webdavBackupMaxBytes,
});
type WebdavClient = ReturnType<typeof webdav.createClient>;
const autoBackupIntervalMs: Record<Exclude<IWebdavAutoBackupInterval, "off">, number> = {
    daily: 24 * 60 * 60 * 1000,
    weekly: 7 * 24 * 60 * 60 * 1000,
};
const autoBackupFailureRetryMs = 30 * 60 * 1000;

interface IWebdavBackupFile {
    basename?: string;
    filename?: string;
    type?: string;
}

export interface IWebdavBackupCandidate {
    name: string;
    path: string;
    type: "latest" | "history" | "legacy";
}

export interface IWebdavBackupResult {
    latestPath: string;
    historyPath: string;
}

export function formatBackupTimestamp(date = new Date()) {
    return date.toISOString().replace(/[:.]/g, "-");
}

async function ensureWebdavDirectory(
    client: WebdavClient,
    path: string,
) {
    if (!(await client.exists(path))) {
        await client.createDirectory(path);
    }
}

function getWebdavBackupFileName(item: IWebdavBackupFile) {
    return item.basename ?? item.filename?.split("/").pop() ?? "";
}

function isWebdavHistoryBackupFile(item: IWebdavBackupFile) {
    return item.type !== "directory" &&
        !!item.filename &&
        getWebdavBackupFileName(item).startsWith("MusicFreeBackup-");
}

async function createConfiguredWebdavClient() {
    const username = Config.getConfig("webdav.username");
    const password = await SecureCredential.getCredential(
        webdavPasswordCredentialKey,
    );
    const url = Config.getConfig("webdav.url");

    if (!(username && password && url)) {
        throw new Error("WebDAV settings are incomplete");
    }

    const validation = validateWebdavUrl(url);
    if (!validation.ok) {
        throw new Error(validation.reason);
    }

    return restrictedWebdav.createClient(validation.url, {
        authType: restrictedWebdav.AuthType.Password,
        username,
        password,
    });
}

export async function hasConfiguredWebdav() {
    return !!(
        Config.getConfig("webdav.username") &&
        Config.getConfig("webdav.url") &&
        await SecureCredential.hasCredential(
            webdavPasswordCredentialKey,
        )
    );
}

async function getWebdavHistoryBackups(
    client: WebdavClient,
    directory = webdavHistoryDir,
) {
    if (!(await client.exists(directory))) {
        return [];
    }
    const contents = await client.getDirectoryContents(
        directory,
    ) as IWebdavBackupFile[];
    return contents
        .filter(item => isWebdavHistoryBackupFile(item) &&
            item.filename === directory + "/" + getWebdavBackupFileName(item) &&
            !getWebdavBackupFileName(item).includes("/"))
        .sort((a, b) =>
            getWebdavBackupFileName(b)
                .localeCompare(getWebdavBackupFileName(a)),
        );
}

async function pruneWebdavBackupHistory(client: WebdavClient) {
    try {
        const backupFiles = await getWebdavHistoryBackups(client);

        await Promise.all(
            backupFiles
                .filter(item => /^MusicFreeBackup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/.test(getWebdavBackupFileName(item)))
                .slice(webdavHistoryKeepCount)
                .map(item => item.filename)
                .filter((filename): filename is string => !!filename)
                .map(filename => client.deleteFile(filename)),
        );
    } catch (e) {
        errorLog("清理 WebDAV 备份历史失败", getSafeErrorMessage(e));
    }
}

export async function backupToWebdav(raw = Backup.backup()): Promise<IWebdavBackupResult> {
    const client = await createConfiguredWebdavClient();

    await ensureWebdavDirectory(client, webdavRootPath);
    await ensureWebdavDirectory(client, webdavHistoryDir);

    const historyPath =
        `${webdavHistoryDir}/MusicFreeBackup-${formatBackupTimestamp()}.json`;
    await client.putFileContents(
        historyPath,
        raw,
        {
            overwrite: false,
        },
    );
    await client.putFileContents(
        webdavLatestBackupPath,
        raw,
        {
            overwrite: true,
        },
    );
    await pruneWebdavBackupHistory(client);

    return {
        latestPath: webdavLatestBackupPath,
        historyPath,
    };
}

export async function getWebdavBackupCandidates(): Promise<IWebdavBackupCandidate[]> {
    const client = await createConfiguredWebdavClient();
    // The old directory can be absent or read-only on a shared WebDAV account.
    // Report an inaccessible location only if neither root supplied a usable backup.
    async function latest(root: string, legacy: boolean): Promise<IWebdavBackupCandidate[]> {
        const path = root + "/MusicFreeBackup.json";
        if (!await client.exists(path)) return [];
        return [{ name: legacy ? "MusicFreeBackup.json" : "latest", path, type: legacy ? "legacy" : "latest" }];
    }
    async function history(root: string, legacy: boolean): Promise<IWebdavBackupCandidate[]> {
        const items = await getWebdavHistoryBackups(client, root + "/Backups");
        return items.flatMap(item => item.filename ? [{
            name: getWebdavBackupFileName(item), path: item.filename, type: legacy ? "legacy" : "history",
        }] : []);
    }
    const locations = await Promise.allSettled([
        latest(webdavRootPath, false), history(webdavRootPath, false), latest(legacyRoot, true), history(legacyRoot, true),
    ]);
    const candidates = locations.flatMap(result => result.status === "fulfilled" ? result.value : []);
    for (const result of locations) {
        if (result.status === "rejected") {
            if (!candidates.length) throw result.reason;
            errorLog("读取部分 WebDAV 备份目录失败", getSafeErrorMessage(result.reason));
        }
    }
    return candidates;
}

export async function readWebdavBackup(path: string) {
    const client = await createConfiguredWebdavClient();
    return client.getFileContents(
        path,
        {
            format: "text",
        },
    ) as Promise<string>;
}

function getAutoBackupInterval() {
    return Config.getConfig("webdav.autoBackupInterval") ?? "off";
}

function getAutoBackupWifiOnly() {
    return Config.getConfig("webdav.autoBackupWifiOnly") ?? true;
}

function isAutoBackupFailureRetryDue(now: number) {
    const lastFailedAt =
        PersistStatus.get("backup.webdavAutoBackupLastFailedAt") ?? 0;
    if (!lastFailedAt) {
        return false;
    }

    const lastSuccessAt =
        PersistStatus.get("backup.webdavAutoBackupLastSuccessAt") ?? 0;
    if (lastSuccessAt >= lastFailedAt) {
        return false;
    }

    return Math.abs(now - lastFailedAt) >= autoBackupFailureRetryMs;
}

function getSafeErrorMessage(error: unknown) {
    const rawMessage = error instanceof Error
        ? error.message
        : String(error);
    return rawMessage
        .replace(/https?:\/\/\S+/g, "[url]")
        .replace(/([?&](?:token|access_token|password|pwd|key|secret)=)[^&\s]+/gi, "$1[redacted]")
        .slice(0, 160);
}

async function checkAutoBackup(
    now = Date.now(),
): Promise<IWebdavAutoBackupCheckResult> {
    const interval = getAutoBackupInterval();
    if (interval === "off" || !(await hasConfiguredWebdav())) {
        return { action: "idle" };
    }

    const lastAttempt =
        PersistStatus.get("backup.webdavAutoBackupLastAttemptAt") ?? 0;
    const isIntervalDue =
        Math.abs(now - lastAttempt) >= autoBackupIntervalMs[interval];
    if (!isIntervalDue && !isAutoBackupFailureRetryDue(now)) {
        return { action: "idle" };
    }

    if (getAutoBackupWifiOnly() && !network.isWifi) {
        return { action: "skip", reason: "wifiOnly" };
    }

    return { action: "run" };
}

export async function maybeRunAutoWebdavBackup() {
    const checkResult = await checkAutoBackup();
    if (checkResult.action === "idle") {
        return false;
    }

    const now = Date.now();
    if (checkResult.action === "skip") {
        PersistStatus.set("backup.webdavAutoBackupLastSkippedAt", now);
        PersistStatus.set(
            "backup.webdavAutoBackupLastSkipReason",
            checkResult.reason,
        );
        trace("WebDAV 自动备份跳过", checkResult);
        return false;
    }

    PersistStatus.set("backup.webdavAutoBackupLastAttemptAt", now);
    PersistStatus.set("backup.webdavAutoBackupLastSkippedAt", undefined);
    PersistStatus.set("backup.webdavAutoBackupLastSkipReason", undefined);

    try {
        const result = await backupToWebdav();
        PersistStatus.set("backup.webdavAutoBackupLastSuccessAt", now);
        PersistStatus.set("backup.webdavAutoBackupLastFailedAt", undefined);
        PersistStatus.set("backup.webdavAutoBackupLastError", undefined);
        trace("WebDAV 自动备份完成", result);
        return true;
    } catch (e) {
        PersistStatus.set("backup.webdavAutoBackupLastFailedAt", Date.now());
        PersistStatus.set(
            "backup.webdavAutoBackupLastError",
            getSafeErrorMessage(e),
        );
        errorLog("WebDAV 自动备份失败", getSafeErrorMessage(e));
        return false;
    }
}
