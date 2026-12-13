import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import rpx from "@/utils/rpx";
import Config, { useAppConfig } from "@/core/appConfig";
import { FlatList } from "react-native-gesture-handler";
import { Button } from "@/components/base/button";
import ThemeText from "@/components/base/themeText";
import ListItem from "@/components/base/listItem";
import Toast from "@/utils/toast";
import Clipboard from "@react-native-clipboard/clipboard";
import HorizontalSafeAreaView from "@/components/base/horizontalSafeAreaView.tsx";
import globalStyle from "@/constants/globalStyle";
import { showDialog } from "@/components/dialogs/useDialog";
import AppBar from "@/components/base/appBar";
import Fab from "@/components/base/fab";
import { useI18N } from "@/core/i18n";
import Loading from "@/components/base/loading";
import {
    getPluginSubscriptionUrlKind,
    installPluginFromUrlText,
    isPluginSubscriptionUrlSupported,
    PluginSubscriptionUrlKind,
    showPluginInstallResults,
} from "../installPluginUtils";

interface ISubscribeItem {
    name: string;
    url: string;
}

const ITEM_HEIGHT = rpx(108);

export default function PluginSubscribe() {
    const urls = useAppConfig("plugin.subscribeUrl") ?? "";
    const [subscribes, setSubscribes] = useState<Array<ISubscribeItem>>([]);
    const [loading, setLoading] = useState(false);

    const { t } = useI18N();

    useEffect(() => {
        try {
            const parsed = JSON.parse(urls);
            if (Array.isArray(parsed)) {
                setSubscribes(
                    parsed
                        .map((item, index) => ({
                            name:
                                `${item?.name ?? ""}`.trim() ||
                                `${t("common.default")} ${index + 1}`,
                            url: `${item?.url ?? ""}`.trim(),
                        }))
                        .filter(item => item.url),
                );
            } else {
                throw new Error();
            }
        } catch {
            if (urls.length) {
                setSubscribes([
                    {
                        name: t("common.default"),
                        url: urls,
                    },
                ]);
            } else {
                setSubscribes([]);
            }
        }
    }, [t, urls]);

    const onSubmit = (
        subscribeItem: ISubscribeItem,
        hideDialog: () => void,
        editingIndex?: number,
    ) => {
        if (isPluginSubscriptionUrlSupported(subscribeItem.url)) {
            if (editingIndex !== undefined) {
                Config.setConfig(
                    "plugin.subscribeUrl",
                    JSON.stringify([
                        ...subscribes.slice(0, editingIndex),
                        subscribeItem,
                        ...subscribes.slice(editingIndex + 1),
                    ]),
                );
            } else {
                Config.setConfig(
                    "plugin.subscribeUrl",
                    JSON.stringify([...subscribes, subscribeItem]),
                );
            }
            hideDialog();
        } else {
            Toast.warn(t("toast.subscriptionHaveToEndWithJs"));
        }
    };

    const addSubscription = () => {
        showDialog("SubscribePluginDialog", { onSubmit });
    };

    function getSubscribeKindLabel(kind: PluginSubscriptionUrlKind) {
        if (kind === "single-plugin") {
            return t("pluginSetting.subscription.urlType.singlePlugin");
        }
        if (kind === "collection") {
            return t("pluginSetting.subscription.urlType.collection");
        }
        return t("pluginSetting.subscription.urlType.invalid");
    }

    async function onUpdateSubscribe(subscribeItem: ISubscribeItem) {
        if (loading) {
            return;
        }
        setLoading(true);
        try {
            const installResults = await installPluginFromUrlText(
                subscribeItem.url,
                {
                    requireSupportedExtension: true,
                },
            );
            const successResults = installResults.filter(it => it.success);
            const failResults = installResults.filter(it => !it.success);
            showPluginInstallResults(successResults, failResults, t);
        } finally {
            setLoading(false);
        }
    }

    return (
        <>
            <AppBar backgroundColor="transparent" spacious>
                {t("pluginSetting.menu.subscriptionSetting")}
            </AppBar>
            <HorizontalSafeAreaView style={globalStyle.flex1}>
                {loading ? (
                    <Loading />
                ) : (
                    <FlatList
                        style={style.listWrapper}
                        ListEmptyComponent={
                            <View style={style.empty}>
                                <ThemeText fontSize="title" fontWeight="semibold" style={style.center}>
                                    {t("pluginSetting.subscription.emptyTitle")}
                                </ThemeText>
                                <ThemeText fontColor="textSecondary" style={style.center}>
                                    {t("pluginSetting.subscription.emptyHint")}
                                </ThemeText>
                                <Button
                                    type="primary"
                                    text={t("common.add")}
                                    style={style.add}
                                    onPress={addSubscription}
                                />
                            </View>
                        }
                        data={subscribes}
                        renderItem={({ item, index }) => {
                            const urlKind = getPluginSubscriptionUrlKind(
                                item.url,
                            );
                            const kindLabel = getSubscribeKindLabel(urlKind);
                            return (
                                <ListItem
                                    withHorizontalPadding
                                    rightPadding={rpx(4)}
                                    onPress={() => {
                                        showDialog("SubscribePluginDialog", {
                                            subscribeItem: item,
                                            onSubmit,
                                            editingIndex: index,
                                            onDelete(editingIndex, hideDialog) {
                                                Config.setConfig(
                                                    "plugin.subscribeUrl",
                                                    JSON.stringify([
                                                        ...subscribes.slice(
                                                            0,
                                                            editingIndex,
                                                        ),
                                                        ...subscribes.slice(
                                                            editingIndex + 1,
                                                        ),
                                                    ]),
                                                );
                                                hideDialog();
                                                Toast.success(t("toast.deleteSuccess"));
                                            },
                                        });
                                    }}>
                                    <ListItem.Content
                                        title={item.name}
                                        description={`${kindLabel} · ${item.url}`}
                                    />
                                    {urlKind === "invalid" ? (
                                        <ListItem.ListItemIcon
                                            icon="exclamation-circle"
                                            position="right"
                                        />
                                    ) : (
                                        <ListItem.ListItemIcon
                                            icon="arrow-path"
                                            accessibilityLabel={t("pluginSetting.fabOptions.updateSubscription")}
                                            position="right"
                                            onPress={() => {
                                                void onUpdateSubscribe(item);
                                            }}
                                        />
                                    )}
                                    <ListItem.ListItemIcon
                                        icon="share"
                                        accessibilityLabel={t("pluginSetting.subscription.copyUrl")}
                                        position="right"
                                        onPress={() => {
                                            Clipboard.setString(item.url);
                                            Toast.success(t("toast.copiedToClipboard"));
                                        }}
                                    />
                                </ListItem>
                            );
                        }}
                        getItemLayout={(_, index) => ({
                            length: ITEM_HEIGHT,
                            offset: ITEM_HEIGHT * index,
                            index,
                        })}
                    />
                )}
            </HorizontalSafeAreaView>
            {subscribes.length > 0 ? (
                <Fab
                    icon="plus"
                    accessibilityLabel={t("common.add")}
                    onPress={addSubscription}
                />
            ) : null}
        </>
    );
}

const style = StyleSheet.create({
    listWrapper: {
        marginTop: rpx(24),
    },
    empty: {
        alignSelf: "center",
        alignItems: "center",
        width: "100%",
        maxWidth: 440,
        paddingHorizontal: 24,
        paddingVertical: 32,
        gap: 12,
    },
    center: {
        textAlign: "center",
    },
    add: {
        height: "auto",
        minHeight: 48,
        minWidth: 120,
        paddingVertical: 10,
        marginTop: 4,
    },
});
