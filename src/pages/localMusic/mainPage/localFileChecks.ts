import type { IPathValueResolver } from "@/utils/localFileStatusCache";

export type LocalMusicFileStatus = "exists" | "missing" | "unknown" | "unavailable";
export type FileStatuses = Record<string, LocalMusicFileStatus>;
interface Entry {
    key: string;
    fsPath: string | null;
}

// Leave the shared file resolver available to visible rows and the player.
// Never enqueue the entire library or publish a full map for every file.
export function watchLocalFileChecks(
    entries: readonly Entry[],
    resolver: Pick<IPathValueResolver<boolean>, "peek" | "resolve">,
    publish: (statuses: FileStatuses) => void,
) {
    const statuses: FileStatuses = {};
    const pending: Entry[] = [];
    for (const entry of entries) {
        const { key, fsPath } = entry;
        if (!fsPath) {
            statuses[key] = "unavailable";
        } else if (fsPath.startsWith("content://")) {
            // A missing read grant cannot tell us whether a document was deleted.
            statuses[key] = "unknown";
        } else {
            const cached = resolver.peek(fsPath);
            if (cached === undefined) pending.push(entry);
            else statuses[key] = cached ? "exists" : "missing";
        }
    }
    publish({ ...statuses });

    let stopped = false;
    let next = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function flush() {
        timer = undefined;
        if (!stopped) publish({ ...statuses });
    }
    async function checkNext() {
        while (!stopped && next < pending.length) {
            const { key, fsPath } = pending[next++];
            if (!fsPath) continue;
            let exists: boolean;
            try {
                exists = await resolver.resolve(fsPath);
            } catch {
                continue;
            }
            if (stopped) return;
            statuses[key] = exists ? "exists" : "missing";
            if (timer === undefined) timer = setTimeout(flush, 100);
        }
    }
    // Keep at most four of the resolver's six slots occupied by this screen.
    const workers = Array.from({ length: Math.min(pending.length, 4) }, checkNext);
    Promise.all(workers).then(() => {
        if (timer !== undefined) {
            clearTimeout(timer);
            flush();
        }
    });
    return () => {
        stopped = true;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    };
}
