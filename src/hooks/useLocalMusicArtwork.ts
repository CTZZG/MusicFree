import { useEffect, useMemo, useState } from "react";

import {
    getDirectArtworkUri,
    peekRowArtwork,
    acquireRowArtwork,
} from "@/core/localMusicArtworkManager";
import { getLocalPath } from "@/utils/mediaUtils";

export default function useLocalMusicArtwork(params: {
    artwork?: string | null;
    enabled: boolean;
    localMusicItem?: IMusic.IMusicItem;
}) {
    const { artwork, enabled, localMusicItem } = params;
    const directArtwork = getDirectArtworkUri(artwork);
    const localPath = localMusicItem ? getLocalPath(localMusicItem) : null;
    const path = enabled && !directArtwork ? localPath : null;
    const target = useMemo(
        () => path ? { path, cached: peekRowArtwork(path) ?? "" } : null,
        [path],
    );
    const [resolved, setResolved] = useState<{
        target: { path: string };
        uri: string;
    }>();

    useEffect(() => {
        if (!target) return;
        const request = acquireRowArtwork(target.path);
        if (!request) return;
        let cancelled = false;
        request.promise.then(uri => {
            if (!cancelled && uri !== target.cached) {
                setResolved({ target, uri });
            }
        });
        return () => {
            cancelled = true;
            request.release();
        };
    }, [target]);

    // FlashList reuses the row before the previous effect is cleaned up.
    return directArtwork || (resolved?.target === target ? resolved.uri : target?.cached ?? "");
}
