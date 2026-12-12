import AppBar from "@/components/base/appBar";
import Input from "@/components/base/input";
import StatusBar from "@/components/base/statusBar";
import VerticalSafeAreaView from "@/components/base/verticalSafeAreaView";
import globalStyle from "@/constants/globalStyle";
import { fontSizeConst } from "@/constants/uiConst";
import { useI18N } from "@/core/i18n";
import { useParams } from "@/core/router";
import useColors from "@/hooks/useColors";
import rpx from "@/utils/rpx";
import React, { useState } from "react";
import { StyleSheet } from "react-native";
import LocalMusicSheet from "@/core/localMusicSheet";
import { useSheetItem } from "@/core/musicSheet";
import SearchResult from "./searchResult";
import { filterPlaylist, indexPlaylist, type SearchIndex } from "./searchIndex";

const emptyList: IMusic.IMusicItem[] = [];

export default function SearchMusicList() {
    const { sheetId, local, musicList, musicSheet } = useParams<"search-music-list">();
    if (sheetId) return <EditableSheetSearch key={sheetId} id={sheetId} />;
    if (local) return <LocalSearch />;
    return <CollectionSearch collection={musicList ?? emptyList} musicSheet={musicSheet} />;
}

function EditableSheetSearch({ id }: { id: string }) {
    const sheet = useSheetItem(id);
    return <CollectionSearch collection={sheet.musicList ?? emptyList} musicSheet={sheet} />;
}

function LocalSearch() {
    return <CollectionSearch collection={LocalMusicSheet.useMusicList() ?? emptyList} />;
}

function CollectionSearch({ collection, musicSheet }: {
    collection: IMusic.IMusicItem[];
    musicSheet?: IMusic.IMusicSheetItem;
}) {
    const [query, setQuery] = useState("");
    const [indexed, setIndexed] = useState<{ list: typeof collection; index: SearchIndex }>();
    const needsPinyin = /[a-z]/i.test(query);
    const index = indexed?.list === collection ? indexed.index : undefined;
    React.useEffect(() => {
        if (needsPinyin && !index) {
            return indexPlaylist(collection, value => setIndexed({ list: collection, index: value }));
        }
    }, [collection, needsPinyin, index]);
    const result = React.useMemo(() => filterPlaylist(collection, query, index), [collection, query, index]);

    const colors = useColors();
    const { t } = useI18N();

    return (
        <VerticalSafeAreaView style={globalStyle.fwflex1}>
            <StatusBar />
            <AppBar>
                <Input
                    style={style.searchBar}
                    fontColor={colors.appBarText}
                    placeholder={t("searchMusicList.searchPlaceHolder")}
                    accessible
                    autoFocus
                    accessibilityLabel={t("searchMusicList.searchPlaceHolder")}
                    accessibilityHint={t("searchMusicList.searchLabel.a11y")}
                    value={query}
                    onChangeText={setQuery}
                />
            </AppBar>
            <SearchResult result={result} collection={collection} musicSheet={musicSheet} />
        </VerticalSafeAreaView>
    );
}

const style = StyleSheet.create({
    appbar: {
        shadowColor: "transparent",
        backgroundColor: "#2b333eaa",
    },
    searchBar: {
        minWidth: rpx(375),
        flex: 1,
        borderRadius: rpx(64),
        minHeight: Math.max(44, rpx(64)),
        fontSize: rpx(32),
    },
    input: {
        padding: 0,
        color: "#666666",
        height: rpx(64),
        fontSize: fontSizeConst.subTitle,
        textAlignVertical: "center",
        includeFontPadding: false,
    },
});
