import React from "react";
import { AppState, DeviceEventEmitter } from "react-native";

const counts = { mini: 0, detail: 0 };
const last: Record<string, { title?: string; position?: number }> = {};
DeviceEventEmitter.addListener("ReadUiBaseline", (phase: string) =>
    console.log("E2E_UI_MEASURE " + JSON.stringify({ phase, state: AppState.currentState, counts, last })));
export function useCommitCounter(component: keyof typeof counts, title?: string, position?: number) {
    React.useLayoutEffect(() => {
        counts[component]++;
        last[component] = { title, position };
    });
}
