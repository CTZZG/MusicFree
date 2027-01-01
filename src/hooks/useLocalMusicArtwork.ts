import { useEffect, useMemo, useState } from "react";

import {
    getDirectArtworkUri,
    peekRowArtwork,
    acquireRowArtwork,
} from "@/core/localMusicArtworkManager";
import { getLocalPath } from "@/utils/mediaUtils";

interface ArtworkRequest {
    artwork?: string | null;
    enabled: boolean;
    localMusicItem?: IMusic.IMusicItem;
}

// A row can opt out of loading the fallback bitmap until a lookup has settled.
function useLocalMusicArtwork(params: ArtworkRequest): string;
function useLocalMusicArtwork(params: ArtworkRequest, pending: null): string | null;
function useLocalMusicArtwork(params: ArtworkRequest, pending: null | "" = "") {
    const { artwork, enabled, localMusicItem } = params;
    const directArtwork = getDirectArtworkUri(artwork);
    const localPath = localMusicItem ? getLocalPath(localMusicItem) : null;
    const path = enabled && !directArtwork ? localPath : null;
    const target = useMemo(
        () => path ? { path, cached: peekRowArtwork(path) } : null,
        [path],
    );
    const [resolved, setResolved] = useState<{
        target: { path: string };
        uri: string;
    }>();

    useEffect(() => {
        if (!target) return;
        const request = acquireRowArtwork(target.path);
        if (!request) {
            setResolved({ target, uri: "" });
            return;
        }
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
    if (!target) return directArtwork;
    return resolved?.target === target ? resolved.uri : target.cached ?? pending;
}

export default useLocalMusicArtwork;
