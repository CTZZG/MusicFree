import React, { ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import useColors from "@/hooks/useColors";

/** This is a window breakpoint, not a hardware/tablet detection flag. Measurements are dp. */
export function tabletPaneWidth(width: number, height: number, fontScale: number): number {
    const textExtra = Math.max(0, Math.min(1, fontScale - 1));
    const minRail = 320 + Math.ceil(textExtra * 80);
    const minDetail = 520 + Math.ceil(textExtra * 120);
    if (height < 480 || width < minRail + minDetail) return 0;
    return Math.max(minRail, Math.min(420, Math.round(width * 0.34)));
}

export function useTabletPaneWidth() {
    const { width, height, fontScale } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    return tabletPaneWidth(width - insets.left - insets.right, height - insets.top - insets.bottom, fontScale);
}

/** Keep the keyed detail mounted on both sides of the breakpoint (forms, selection, scroll). */
export function TabletPanes({ railWidth, rail, children }: {
    railWidth: number;
    rail?: ReactNode;
    children: ReactNode;
}) {
    const colors = useColors();
    return (
        <View style={styles.row}>
            {railWidth > 0 ? (
                <View key="rail" testID="tablet-primary"
                    style={[styles.rail, { width: railWidth, borderEndColor: colors.divider }]}>
                    {rail}
                </View>
            ) : null}
            <View key="detail" testID="tablet-detail" style={styles.detail}>{children}</View>
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flex: 1, flexDirection: "row", minWidth: 0 },
    rail: { borderEndWidth: StyleSheet.hairlineWidth, minWidth: 0 },
    detail: { flex: 1, minWidth: 0 },
});
