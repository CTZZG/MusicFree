import { TrackPlayerEvents } from "@/constants/trackPlayerConst";
import TrackPlayer from "@/core/trackPlayer";
import forceExitApp from "@/utils/forceExitApp";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import BackgroundTimer from "react-native-background-timer";


const deadlineAtom = atom<number | null>(null);
const closeAfterPlayEndAtom = atom(false);

let timerId: number | undefined;
let generation = 0;
let onEnd: (() => void) | undefined;

function disarm() {
    generation++;
    if (timerId !== undefined) BackgroundTimer.clearTimeout(timerId);
    timerId = undefined;
    if (onEnd) TrackPlayer.off(TrackPlayerEvents.PlayEnd, onEnd);
    onEnd = undefined;
}

function setScheduleClose(deadline: number | null) {
    disarm();
    const remaining = (deadline ?? 0) - Date.now();
    getDefaultStore().set(deadlineAtom, remaining > 0 ? deadline : null);
    if (remaining <= 0) return;
    const owner = generation;
    const finish = () => {
        if (generation !== owner) return;
        setScheduleClose(null);
        forceExitApp();
    };
    timerId = BackgroundTimer.setTimeout(() => {
        if (generation !== owner) return;
        timerId = undefined;
        if (getDefaultStore().get(closeAfterPlayEndAtom)) {
            onEnd = finish;
            TrackPlayer.on(TrackPlayerEvents.PlayEnd, finish);
        } else {
            finish();
        }
    }, remaining);
}

function extendScheduleClose() {
    const deadline = getDefaultStore().get(deadlineAtom);
    if (deadline !== null) setScheduleClose(Math.max(Date.now(), deadline) + 10 * 60000);
}

function setCloseAfterPlayEnd(closeAfterPlayEnd: boolean) {
    if (!closeAfterPlayEnd && onEnd) setScheduleClose(null);
    getDefaultStore().set(closeAfterPlayEndAtom, closeAfterPlayEnd);
}

function useScheduleCloseCountDown() {
    const deadline = useAtomValue(deadlineAtom);

    const [countDown, setCountDown] = useState(
        deadline === null ? null : Math.max(0, deadline - Date.now()) / 1000);

    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    useEffect(() => {
        // deadline改变时，更新定时器
        // 清除原有的定时器
        intervalRef.current && clearInterval(intervalRef.current);
        intervalRef.current = null;

        // 清空定时
        if (deadline === null) {
            setCountDown(null);
            return;
        } else {
            // 更新倒计时
            setCountDown(Math.max(deadline - Date.now(), 0) / 1000);
            intervalRef.current = setInterval(() => {
                setCountDown(Math.max(deadline - Date.now(), 0) / 1000);
            }, 1000);
        }

        return () => {
            // 清除定时器
            intervalRef.current && clearInterval(intervalRef.current);
            intervalRef.current = null;
        };
    }, [deadline]);

    return countDown;
}


const useCloseAfterPlayEnd = () => useAtomValue(closeAfterPlayEndAtom);


export { setScheduleClose, extendScheduleClose, useScheduleCloseCountDown, setCloseAfterPlayEnd, useCloseAfterPlayEnd };
