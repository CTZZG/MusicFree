import Toast from "./toast";
import type { useI18N } from "@/core/i18n";

/** Policy refusals are reported once by DownloadError. Keep the selection for retry. */
export function showDownloadResult(
    { added, existing, blocked }: { added: number; existing: number; blocked: number },
    t: ReturnType<typeof useI18N>["t"],
) {
    if (blocked) return false;
    if (!added) {
        if (existing) Toast.warn(t("download.queueExisting"));
        return false;
    }
    Toast.success(t(existing ? "download.queueMixed" : "download.queueAdded", { added, existing }));
    return true;
}
