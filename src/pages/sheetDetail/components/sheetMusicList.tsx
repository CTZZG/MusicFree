import React from "react";
import PlaylistPanes from "@/components/musicSheetPage/playlistPanes";
import Header from "./header";
import MusicList from "@/components/musicList";
import { useParams } from "@/core/router";
import MusicSheet, { useSheetItem } from "@/core/musicSheet";
import { useI18N } from "@/core/i18n";
import { RequestStateCode } from "@/constants/commonConst";
import { useCurrentMusic } from "@/core/trackPlayer";

export default function SheetMusicList() {
    const { id = "favorite" } = useParams<"local-sheet-detail">();
    const musicSheet = useSheetItem(id);
    const unavailable = MusicSheet.isUnavailable(id);
    const currentMusic = useCurrentMusic();
    const { t } = useI18N();

    return (
        <PlaylistPanes header={<Header />}>
            {inlineHeader => <MusicList
                Header={inlineHeader}
                musicList={musicSheet?.musicList}
                musicSheet={musicSheet}
                showIndex
                showArtwork
                showQuality
                showDuration
                state={RequestStateCode.IDLE}
                highlightMusicItem={currentMusic}
                // 空的「我喜欢」说明歌从哪来
                emptyTitle={unavailable ? t("storage.readFailed.title") : undefined}
                emptyDescription={unavailable ? t("sheetDetail.readFailedHint") : (
                    id === MusicSheet.defaultSheet.id
                        ? t("sheetDetail.favoriteEmptyHint")
                        : undefined
                )}
            />}
        </PlaylistPanes>
    );
}
