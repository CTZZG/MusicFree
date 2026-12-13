import React from "react";
import { StyleSheet } from "react-native";
import settingTypes from "./settingTypes";
import { SafeAreaView } from "react-native-safe-area-context";
import StatusBar from "@/components/base/statusBar";
import { ROUTE_PATH, useNavigate, useParams } from "@/core/router";
import { useNavigation } from "@react-navigation/native";
import { TabletPanes, useTabletPaneWidth } from "@/components/base/tabletPanes";
import { LastfmAuthorizationProvider } from "./lastfmAuthorization";
import CategoryRail from "./categoryRail";
import HorizontalSafeAreaView from "@/components/base/horizontalSafeAreaView.tsx";
import AppBar from "@/components/base/appBar";
import { useI18N } from "@/core/i18n";

export default function Setting() {
    const { type } = useParams<"setting">();
    const resolvedType = settingTypes[type] ? type : "basic";
    const settingItem = settingTypes[resolvedType];

    const { t } = useI18N();
    const railWidth = useTabletPaneWidth();
    const navigation = useNavigation<any>();
    const navigate = useNavigate();

    return (
        <SafeAreaView edges={["bottom", "top"]} style={style.wrapper}>
            <StatusBar />
            {settingItem.showNav === false ? null : (
                <AppBar>
                    {t(settingItem.i18nKey as any)}
                </AppBar>
            )}

            {resolvedType === "plugin" ? (
                <settingItem.component />
            ) : (
                <HorizontalSafeAreaView style={style.wrapper}>
                    <LastfmAuthorizationProvider>
                        <TabletPanes railWidth={railWidth} rail={
                            <CategoryRail active={resolvedType} onSelect={next => {
                            // Sibling categories share the same stack entry; child screens still push normally.
                                if (next === "plugin") {
                                    navigate(ROUTE_PATH.SETTING, { type: next });
                                } else {
                                    navigation.setParams({ type: next });
                                }
                            }} />
                        }>
                            <settingItem.component key={resolvedType} />
                        </TabletPanes>
                    </LastfmAuthorizationProvider>
                </HorizontalSafeAreaView>
            )}
        </SafeAreaView>
    );
}

const style = StyleSheet.create({
    wrapper: {
        width: "100%",
        flex: 1,
    },
    appbar: {
        shadowColor: "transparent",
        backgroundColor: "#2b333eaa",
    },
    header: {
        backgroundColor: "transparent",
        shadowColor: "transparent",
    },
});
