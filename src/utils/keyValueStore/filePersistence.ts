import RNFS from "react-native-fs";

import type { IStorePersistence } from "./types";
import { decodeSnapshot } from "./snapshotCodec";
import { checkpointStoreId } from "./playbackCheckpoint";

/**
 * 键值存储的落盘目录。
 *
 * 刻意用 `DocumentDirectoryPath`（Android 上是 /data/data/<pkg>/files，真正的
 * 应用私有内部存储），而不是项目其余部分用的 `ExternalDirectoryPath`
 * （/sdcard/Android/data/<pkg>/files）。
 *
 * 这是抛弃 MMKV 的直接原因：MMKV 依赖 mmap 把内存页写回文件，而外部存储在
 * 现代 Android 上是 FUSE 挂载（sdcardfs/FuseDaemon），并不保证 mmap 的写回
 * 语义。表现就是配置在界面上改了、内存里生效了，文件 mtime 却纹丝不动，
 * 重启后全部还原——而且整个过程没有任何错误可观察。
 *
 * 内部存储是普通 ext4/f2fs，常规文件读写语义完备。代价是用户无法直接用文件
 * 管理器查看，但这些本来就是应用私有状态，不该被手动编辑。
 */
export const KV_STORE_DIR = `${RNFS.DocumentDirectoryPath}/kvstore`;

/**
 * store 的文件路径。
 *
 * store id 里可能出现 `.` 和用户数据派生的片段（LocalSheet.<id>、
 * MediaExtra.<pluginName>），必须编码，否则插件名里的 `/` 会写到别的目录去。
 *
 * 编码后的文件名里不能有 `%`：react-native-fs 在 Android 上读写文件
 * （readFile、writeFile）时把路径当成 file:// 地址解析，`%E6%B5%8B` 这样的转义
 * 会被还原成原来的字符；判断存在、改名、删除（exists、moveFile、unlink）却按
 * 字面路径。文件名带 `%` 时两边对不上：内容写到了还原后的名字，下次启动按字面
 * 的名字找不到，这个 store 每次启动都从空开始（迁移标记也读不回来，旧版数据
 * 每次都重新迁移一遍）。所以 encodeURIComponent 之后把 `%` 换成 `+`；
 * encodeURIComponent 本身会转义 `+`，两个不同的 id 不会得到同一个文件名。
 */
function storeFileName(storeId: string) {
    return encodeURIComponent(storeId).replace(/%/g, "+");
}

function storePath(storeId: string) {
    return `${KV_STORE_DIR}/${storeFileName(storeId)}.json`;
}

/**
 * 这个名字（不带 .json）是不是某个 store 按 storeFileName 编出来的文件名：
 * 把 `+` 换回 `%` 能解码，再编一遍还是它自己。只由新文件名字符组成还不够，
 * 比如 `LXD+`、`Source+Pro` 解不出来，`a+41` 编回去是 `aA`，都不会是谁的
 * 新文件名；`a+20b` 才是（"a b" 的新文件名）。
 */
function isStoreFileName(name: string) {
    if (!/^[A-Za-z0-9\-_.!~*'()+]*$/.test(name)) {
        return false;
    }
    try {
        return storeFileName(decodeURIComponent(name.replace(/\+/g, "%"))) === name;
    } catch {
        return false;
    }
}

interface ILegacyLocation {
    /** 用来读旧文件的路径：Android 上会被还原成实际写到的名字，其他平台按字面读。 */
    readPath: string;
    /** 旧文件实际可能在的位置（按字面判断存在、删除）。 */
    paths: string[];
}

/**
 * 文件名里还带 `%` 的版本把这个 store 写在哪里（见 storePath）。id 不需要转义
 * 时文件名没变过，返回 null。
 *
 * - Android 上实际写到了还原后的名字，也就是 store id 原样。id 里有 `/` 的写不
 *   出来（目录不存在），不去看；原样的名字正好是另一个 store 的新文件名时
 *   （isStoreFileName），也不去看，免得读错、删错。
 * - 其他平台按字面写到了 encodeURIComponent 的名字。
 */
function legacyLocation(storeId: string): ILegacyLocation | null {
    const encoded = encodeURIComponent(storeId);
    if (!encoded.includes("%")) {
        return null;
    }
    const readPath = `${KV_STORE_DIR}/${encoded}.json`;
    const paths = [readPath];
    if (!storeId.includes("/") && !isStoreFileName(storeId)) {
        paths.push(`${KV_STORE_DIR}/${storeId}.json`);
    }
    return { readPath, paths };
}

/** 读到过旧文件、还没清理的 store：新文件写成功后删掉旧文件。 */
const legacyToCleanUp = new Map<string, ILegacyLocation>();

async function removeLegacyFiles(location: ILegacyLocation) {
    for (const path of location.paths) {
        // 旧版写入时留下的临时文件也在还原后的名字上
        for (const candidate of [path, `${path}.tmp`]) {
            try {
                if (await RNFS.exists(candidate)) {
                    await RNFS.unlink(candidate);
                }
            } catch {
                // 清理失败不影响正确性：新文件已经在了，读的时候先读新文件
            }
        }
    }
}

let ensureDirPromise: Promise<void> | null = null;

async function ensureDir() {
    ensureDirPromise ??= (async () => {
        if (!(await RNFS.exists(KV_STORE_DIR))) {
            await RNFS.mkdir(KV_STORE_DIR);
        }
    })();
    try {
        await ensureDirPromise;
    } catch (error) {
        // 失败后允许下次重试，否则一次瞬时错误会永久禁用落盘。
        ensureDirPromise = null;
        throw error;
    }
}

async function quarantineFile(path: string) {
    const quarantine = path + ".corrupt";
    if (await RNFS.exists(quarantine)) await RNFS.unlink(quarantine);
    await RNFS.moveFile(path, quarantine);
}

export function createFilePersistence(): IStorePersistence {
    // Recovery reads must retain their good source until a new primary commits.
    const recoveredFrom = new Map<string, string>();
    async function readFallback(storeId: string, firstCheckpoint = false) {
        const filePath = storePath(storeId);
        recoveredFrom.delete(storeId);
        let malformed: string | null = null;
        for (const candidate of [`${filePath}.bak`, `${filePath}.tmp`]) {
            if (await RNFS.exists(candidate)) {
                const contents = await RNFS.readFile(candidate, "utf8");
                const decoded = decodeSnapshot(contents);
                if (decoded.recovered) {
                    // Do not bypass a newer format, even for an older valid temp.
                    if (decoded.reason?.startsWith("unsupported-version:")) return contents;
                    // A truncated first checkpoint has no published predecessor. The
                    // migration still owns its original fields until its first flush succeeds.
                    if (firstCheckpoint && malformed === null && candidate === `${filePath}.tmp` &&
                        decoded.reason === "invalid-json") {
                        await quarantineFile(candidate);
                        return null;
                    }
                    malformed ??= contents;
                    continue;
                }
                recoveredFrom.set(storeId, candidate);
                return contents;
            }
        }
        // Malformed files are not an absent store. Let hydration reject rather
        // than starting an empty, writable store when no candidate is complete.
        return malformed;
    }
    return {
        async read(storeId) {
            await ensureDir();
            const filePath = storePath(storeId);
            if (await RNFS.exists(filePath)) {
                recoveredFrom.delete(storeId);
                return await RNFS.readFile(filePath, "utf8");
            }
            const fallback = await readFallback(storeId, storeId === checkpointStoreId);
            if (fallback !== null) return fallback;
            // 新文件还没有：把旧版本写下的内容接过来，下次写入新文件后删掉旧的
            const legacy = legacyLocation(storeId);
            if (!legacy) {
                return null;
            }
            for (const path of legacy.paths) {
                if (await RNFS.exists(path)) {
                    try {
                        const contents = await RNFS.readFile(legacy.readPath, "utf8");
                        legacyToCleanUp.set(storeId, legacy);
                        return contents;
                    } catch (error) {
                        // A literal legacy % path may not have a decoded counterpart.
                        // Other I/O failures are not evidence that the store is empty.
                        if ((error as { code?: string }).code === "ENOENT") return null;
                        throw error;
                    }
                }
            }
            return null;
        },
        readBackup: readFallback,
        async quarantineMalformed(storeId) {
            const primary = storePath(storeId);
            for (const path of [primary, primary + ".bak", primary + ".tmp"]) {
                if (await RNFS.exists(path)) await quarantineFile(path);
            }
            recoveredFrom.delete(storeId);
        },
        getRecoverySource(storeId) {
            const source = recoveredFrom.get(storeId);
            return source?.endsWith(".bak") ? "backup" : source?.endsWith(".tmp") ? "temporary" : undefined;
        },
        async write(storeId, contents) {
            await ensureDir();
            const filePath = storePath(storeId);
            const tempPath = `${filePath}.tmp`;
            const backupPath = `${filePath}.bak`;
            const recovery = recoveredFrom.get(storeId);
            if (recovery) {
                // A completed first-write temp can be the only surviving snapshot.
                if (recovery === tempPath) {
                    await RNFS.moveFile(tempPath, backupPath);
                    recoveredFrom.set(storeId, backupPath);
                }
                if (!(await RNFS.exists(backupPath))) {
                    throw new Error("Recovery snapshot is unavailable");
                }
                if (await RNFS.exists(filePath)) {
                    // Keep one malformed primary for diagnosis; never rotate it over .bak.
                    const corruptPath = `${filePath}.corrupt`;
                    if (await RNFS.exists(corruptPath)) await RNFS.unlink(corruptPath);
                    await RNFS.moveFile(filePath, corruptPath);
                }
            }
            await RNFS.writeFile(tempPath, contents, "utf8");
            if (!recovery && await RNFS.exists(filePath)) {
                // The old primary is still intact while the older backup is removed.
                if (await RNFS.exists(backupPath)) await RNFS.unlink(backupPath);
                await RNFS.moveFile(filePath, backupPath);
            }
            try {
                await RNFS.moveFile(tempPath, filePath);
            } catch (error) {
                // Retain both .bak and .tmp across retries and process death. Some RNFS
                // implementations can leave a partial destination after a failed copy.
                if (await RNFS.exists(backupPath)) recoveredFrom.set(storeId, backupPath);
                throw error;
            }
            recoveredFrom.delete(storeId);
            const legacy = legacyToCleanUp.get(storeId);
            if (legacy) {
                legacyToCleanUp.delete(storeId);
                await removeLegacyFiles(legacy);
            }
        },
        async remove(storeId) {
            const filePath = storePath(storeId);
            for (const candidate of [filePath, `${filePath}.bak`, `${filePath}.tmp`, `${filePath}.corrupt`]) {
                if (await RNFS.exists(candidate)) await RNFS.unlink(candidate);
            }
            recoveredFrom.delete(storeId);
            const legacy = legacyLocation(storeId);
            if (legacy) {
                legacyToCleanUp.delete(storeId);
                await removeLegacyFiles(legacy);
            }
        },
    };
}
