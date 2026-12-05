import { GlobalState } from "@/utils/stateMapper";
import { DeviceEventEmitter } from "react-native";
import type panels from "./types";

type IPanel = typeof panels;
type IPanelkeys = keyof IPanel;

interface IPanelInfo {
    name: IPanelkeys | null;
    payload: any;
    /** Instance key for rendering and for ownership of delayed close callbacks. */
    seq: number;
}

/** 浮层信息 */
export const panelInfoStore = new GlobalState<IPanelInfo>({
    name: null,
    payload: null,
    seq: 0,
});

let panelSeq = 0;
let pending: IPanelInfo | undefined;

export function finishPanel(seq: number) {
    if (panelInfoStore.getValue().seq !== seq) return;
    const next = pending ?? { name: null, payload: null, seq };
    pending = undefined;
    panelInfoStore.setValue(next);
}

export function showPanel<T extends IPanelkeys>(
    name: T,
    payload?: Parameters<IPanel[T]>[0],
) {
    const next = { name, payload, seq: ++panelSeq };
    if (panelInfoStore.getValue().name) {
        pending = next;
        DeviceEventEmitter.emit("hidePanel");
    } else {
        panelInfoStore.setValue(next);
    }
}

export function hidePanel() {
    DeviceEventEmitter.emit("hidePanel");
}
