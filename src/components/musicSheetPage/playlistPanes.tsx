import React, { ReactElement, ReactNode } from "react";
import { ScrollView } from "react-native";
import { TabletPanes, useTabletPaneWidth } from "@/components/base/tabletPanes";
import useMusicBarFloatingOffset from "@/components/musicBar/useMusicBarFloatingOffset";

/** Wide: scrollable sheet artwork and actions beside the virtualized track list.
 * Compact: the same single header scrolls as part of the list as before. */
export default function PlaylistPanes({ header, children }: {
    header: ReactElement;
    children: (inlineHeader: ReactElement | undefined) => ReactNode;
}) {
    const railWidth = useTabletPaneWidth();
    const bottom = useMusicBarFloatingOffset(16);
    return (
        <TabletPanes railWidth={railWidth} rail={
            <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>{header}</ScrollView>
        }>
            {children(railWidth ? undefined : header)}
        </TabletPanes>
    );
}
