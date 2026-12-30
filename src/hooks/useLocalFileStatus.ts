import { useEffect, useMemo, useState } from "react";
import { localFileExistsResolver } from "@/utils/localFileStatusCache";
import { resolveContentUriReadable } from "@/utils/androidMediaPermission";

/**
 * 列表行只区分“缺失”和其他情况。检查成功或权限未知时无需刷新整行。
 * 详情等调用保留 true / false / null 三态。
 */
export default function useLocalFileStatus(
    path: string | null,
    mode: "full" | "missing-only" = "full",
) {
    // 每次换行生成独立身份。A → B → A 也不沿用上一次 A 的缺失状态。
    const request = useMemo(() => ({ path, mode }), [path, mode]);
    const [result, setResult] = useState<{
        request: typeof request;
        value: boolean;
    }>();

    useEffect(() => {
        const { path: currentPath, mode: currentMode } = request;
        if (!currentPath) return;
        let active = true;
        function complete(value: boolean | null) {
            if (!active || value === null || (currentMode === "missing-only" && value)) {
                return;
            }
            setResult({ request, value });
        }
        // MediaStore 权限不明时不能判定文件已删除。普通路径复用共享缓存。
        const pending = currentPath.startsWith("content://")
            ? resolveContentUriReadable(currentPath)
            : localFileExistsResolver.resolve(currentPath);
        pending.then(complete, () => complete(null));
        return () => {
            active = false;
        };
    }, [request]);

    return result?.request === request ? result.value : null;
}
