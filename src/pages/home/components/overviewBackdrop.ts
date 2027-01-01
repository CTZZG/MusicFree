import { createContext, useContext, useLayoutEffect, useMemo } from "react";
import type { LayoutChangeEvent } from "react-native";

// Only the overview reserves the full bottom inset inside its scroll content.
// If even that padded content fits, there is nothing behind the tab bar to blur.
export const OverviewFitContext = createContext<((fits: boolean) => void) | null>(null);

export function useOverviewMeasurements() {
    const publish = useContext(OverviewFitContext);
    useLayoutEffect(() => () => publish?.(false), [publish]);
    return useMemo(() => {
        if (!publish) return undefined;
        let viewport = 0;
        let content = 0;
        const report = () => publish(content > 0 && content <= viewport);
        return {
            onLayout(event: LayoutChangeEvent) {
                viewport = event.nativeEvent.layout.height;
                report();
            },
            onContentSizeChange(_width: number, height: number) {
                content = height;
                report();
            },
        };
    }, [publish]);
}
