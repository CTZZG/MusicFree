import { type Atom, getDefaultStore } from "jotai";
import { AppState } from "react-native";

/** Screen-only subscription. The player owns the authoritative progress and keeps updating it. */
export function createForegroundProgressStore<T>(
    read: () => T,
    onProgress: (notify: () => void) => () => void,
    isForeground: () => boolean,
    onVisibilityChange: (listener: () => void) => () => void,
) {
    const listeners = new Set<() => void>();
    let last: T | undefined;
    let stopProgress: (() => void) | undefined;
    let stopVisibility: (() => void) | undefined;

    function getSnapshot() {
        if (last === undefined || isForeground()) last = read();
        return last;
    }

    function notify() {
        getSnapshot();
        for (const listener of listeners) listener();
    }

    function syncVisibility() {
        if (isForeground()) {
            if (!stopProgress) stopProgress = onProgress(notify);
            notify();
        } else {
            stopProgress?.();
            stopProgress = undefined;
        }
    }

    function subscribe(listener: () => void) {
        listeners.add(listener);
        if (listeners.size === 1) {
            stopVisibility = onVisibilityChange(syncVisibility);
            syncVisibility();
        }
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) {
                stopProgress?.();
                stopVisibility?.();
                stopProgress = undefined;
                stopVisibility = undefined;
                last = undefined;
            }
        };
    }

    return { subscribe, getSnapshot };
}

export function createForegroundAtomStore<T>(source: Atom<T>) {
    return createForegroundProgressStore(
        () => getDefaultStore().get(source),
        listener => getDefaultStore().sub(source, listener),
        () => AppState.currentState !== "background" && AppState.currentState !== "inactive",
        listener => {
            const subscription = AppState.addEventListener("change", listener);
            return () => subscription.remove();
        },
    );
}
