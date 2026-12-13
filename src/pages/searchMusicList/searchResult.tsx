import React, { useCallback } from "react";
import TrackPlayer from "@/core/trackPlayer";
import MusicList from "@/components/musicList";
import { RequestStateCode } from "@/constants/commonConst";

interface ISearchResultProps {
    collection: IMusic.IMusicItem[];
    result: IMusic.IMusicItem[];
    musicSheet?: IMusic.IMusicSheetItem;
}

export default function SearchResult(props: ISearchResultProps) {
    const { result, collection, musicSheet } = props;
    const playInCollection = useCallback((song: IMusic.IMusicItem) => {
        TrackPlayer.playWithReplacePlayList(song, collection);
    }, [collection]);
    return (
        <MusicList
            musicList={result}
            onItemPress={playInCollection}
            musicSheet={musicSheet}
            state={RequestStateCode.IDLE}
            showArtwork
            showQuality
            showDuration
        />
    );
}
