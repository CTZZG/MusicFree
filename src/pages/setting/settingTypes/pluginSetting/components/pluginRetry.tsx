import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import ThemeText from "@/components/base/themeText";
import { showPanel } from "@/components/panels/usePanel";
import { useI18N } from "@/core/i18n";
import PluginManager, { useSortedPlugins } from "@/core/pluginManager";
import TrackPlayer from "@/core/trackPlayer";
import { playbackRecovery } from "@/core/trackPlayer/playbackRecovery";

export default function PluginRetry({ noticeId }: { noticeId: number }) {
    const notice = playbackRecovery.state.useValue();
    const plugins = useSortedPlugins();
    const navigation = useNavigation<any>();
    const { t } = useI18N();
    if (notice?.id !== noticeId) return null;

    const name = notice.failure.pluginName ?? notice.musicItem.platform;
    const plugin = plugins.find(item => item.name === name);
    const enabled = plugin && PluginManager.isPluginEnabled(plugin);
    const action = (label: string, onPress: () => void) => (
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
            if (playbackRecovery.state.getValue()?.id === noticeId) onPress();
        }}>
            <ThemeText fontWeight="semibold" fontColor="primary">{label}</ThemeText>
        </Pressable>
    );
    const variables = plugin?.instance.userVariables;
    return (
        <View style={styles.container}>
            <ThemeText fontWeight="semibold">{notice.musicItem.title} · {name}</ThemeText>
            {!plugin ? (
                <>
                    <ThemeText>{t("playbackRecovery.missing")}</ThemeText>
                    {action(t("playbackRecovery.sources"), () => navigation.navigate("/pluginsetting/subscribe"))}
                </>
            ) : !enabled ? action(t("playbackRecovery.enable"), () => {
                if (PluginManager.getByName(name) === plugin) PluginManager.setPluginEnabled(plugin, true);
            }) : <>
                {Array.isArray(variables) && variables.length > 0 && action(t("pluginSetting.pluginItem.options.userVariables"), () => {
                    showPanel("SetUserVariables", {
                        variables,
                        initValues: PluginManager.getUserVariables(plugin),
                        async onOk(value, close) {
                            if (PluginManager.getByName(name) === plugin) PluginManager.setUserVariables(plugin, value);
                            close();
                        },
                    });
                })}
                {action(t("common.retry"), () => {
                    if (playbackRecovery.dismiss(noticeId)) {
                        TrackPlayer.retryPlayback(notice.musicItem);
                        navigation.goBack();
                    }
                })}
            </>}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { padding: 16 },
    button: { minHeight: 48, justifyContent: "center" },
});
