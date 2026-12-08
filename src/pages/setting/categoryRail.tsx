import React from "react";
import { ScrollView } from "react-native";
import { GroupedRow, GroupedSection } from "@/components/base/groupedList";
import useMusicBarFloatingOffset from "@/components/musicBar/useMusicBarFloatingOffset";
import { useI18N } from "@/core/i18n";
import settingTypes from "./settingTypes";

const categories = ["basic", "theme", "plugin", "backup", "lastfm", "about"] as const;

export default function CategoryRail({ active, onSelect }: { active: string; onSelect: (type: string) => void }) {
    const { t } = useI18N();
    const bottom = useMusicBarFloatingOffset(16);
    return (
        <ScrollView contentContainerStyle={{ paddingBottom: Math.max(16, bottom) }}>
            <GroupedSection title={t("common.setting")}>
                {categories.map(type => (
                    <GroupedRow key={type} title={t(settingTypes[type].i18nKey as any)}
                        accessory={active === type ? "check" : "chevron"}
                        accessibilityState={{ selected: active === type }}
                        onPress={() => {
                            if (type !== active) onSelect(type);
                        }} />
                ))}
            </GroupedSection>
        </ScrollView>
    );
}
