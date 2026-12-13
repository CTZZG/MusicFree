import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import ThemeText from "@/components/base/themeText";
import { showDialog } from "@/components/dialogs/useDialog";
import Config from "@/core/appConfig";
import { useI18N } from "@/core/i18n";
import { EQ_HZ, EQ_PRESETS, normalizeEqualizer, type EqualizerConfig, type EqualizerStatus } from "@/core/playerAdapter/equalizer";
import trackPlayer from "@/core/trackPlayer";
import Toast from "@/utils/toast";

type Translate = ReturnType<typeof useI18N>["t"];
const presets = ["flat", "bass", "voice", "bright"] as const;
const labels = {
    flat: "equalizer.flat", bass: "equalizer.bass", voice: "equalizer.voice", bright: "equalizer.bright",
} as const;

function Control({ label, caption, disabled, selected, onPress }: {
    label: string; caption?: string; disabled?: boolean; selected?: boolean; onPress: () => void;
}) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled, selected: !!selected }}
        disabled={disabled} onPress={onPress} style={styles.button}>
        <ThemeText fontColor={disabled ? "textSecondary" : "text"}>{caption ?? label}</ThemeText>
    </Pressable>;
}

export function EqualizerEditor({ initial, onChange }: {
    initial: EqualizerConfig; onChange: (value: EqualizerConfig) => void;
}) {
    const { t } = useI18N();
    const [draft, setDraft] = useState(initial);
    const [status, setStatus] = useState<EqualizerStatus | null>(null);
    useEffect(() => {
        let mounted = true;
        trackPlayer.getEqualizerStatus().then(s => {
            if (mounted) setStatus(s);
        })
            .catch(() => {
                if (mounted) setStatus("unavailable");
            });
        return () => {
            mounted = false;
        };
    }, []);
    const update = (v: EqualizerConfig) => {
        setDraft(v); onChange(v);
    };
    const band = (i: number, delta: number) => {
        const gains = draft.gains.map((n, j) => i === j ? Math.max(-6, Math.min(6, n + delta)) : n);
        update({ ...draft, gains });
    };
    return <View>
        <View style={styles.row}>
            <ThemeText>{t("equalizer.enable")}</ThemeText>
            <Switch accessibilityLabel={t("equalizer.enable")} value={draft.enabled}
                onValueChange={enabled => update({ ...draft, enabled })}/>
        </View>
        {status !== null && (status === "unavailable" || (initial.enabled && status === "off")) &&
            <ThemeText fontColor="textSecondary">{t("equalizer.unavailable")}</ThemeText>}
        {status === "configured" && <ThemeText fontColor="textSecondary">{t("equalizer.pending")}</ThemeText>}
        <View style={styles.wrap}>{presets.map(key => {
            const selected = draft.gains.every((n, i) => n === EQ_PRESETS[key][i]);
            return <Control key={key} label={t(labels[key])} selected={selected}
                caption={`${selected ? "✓ " : ""}${t(labels[key])}`}
                onPress={() => update({ ...draft, gains: [...EQ_PRESETS[key]] })}/>;
        })}</View>
        {EQ_HZ.map((hz, i) => {
            const value = draft.gains[i];
            const frequency = hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`;
            return <View key={hz} style={styles.row}>
                <ThemeText>{frequency}: {value > 0 ? "+" : ""}{value} dB</ThemeText>
                <View style={styles.wrap}>
                    <Control label={`${frequency} −1 dB`} caption="−" disabled={value <= -6} onPress={() => band(i, -1)}/>
                    <Control label={`${frequency} +1 dB`} caption="+" disabled={value >= 6} onPress={() => band(i, 1)}/>
                </View>
            </View>;
        })}
        <ThemeText fontSize="subTitle" fontColor="textSecondary">{t("equalizer.tip")}</ThemeText>
    </View>;
}

/** Cancel/back never applies a draft. Save only after native has accepted the session effect. */
export function openEqualizerSettings(t: Translate) {
    const initial = normalizeEqualizer(Config.getConfig("basic.equalizer"));
    let draft = initial;
    showDialog("SimpleDialog", {
        title: t("equalizer.title"),
        content: <EqualizerEditor initial={initial} onChange={value => {
            draft = value;
        }}/>,
        waitForOk: true,
        onOk: async () => {
            try {
                await trackPlayer.setEqualizer(draft);
                Config.setConfig("basic.equalizer", draft);
            } catch {
                Toast.warn(t("equalizer.unavailable"));
                return false;
            }
        },
    });
}
const styles = StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
    wrap: { flexDirection: "row", flexWrap: "wrap" },
    button: { minWidth: 48, minHeight: 48, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
});
