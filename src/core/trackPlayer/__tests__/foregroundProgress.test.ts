import { atom, createStore } from "jotai";
import { createForegroundProgressStore } from "../foregroundProgress";

it("keeps backend progress live, holds screen snapshots at Home, and reads the latest song on resume", () => {
    const store = createStore();
    const progress = atom({ song: "A", position: 1 });
    const backend = jest.fn();
    const stopBackend = store.sub(progress, backend);
    let visible = true;
    let change: () => void = () => {};
    const stopVisibility = jest.fn();
    const watch = jest.fn((fn: () => void) => store.sub(progress, fn));
    const screen = createForegroundProgressStore(
        () => store.get(progress), watch, () => visible, fn => {
            change = fn;
            return stopVisibility;
        },
    );
    const a = jest.fn(), b = jest.fn();
    const stopA = screen.subscribe(a), stopB = screen.subscribe(b);
    expect(watch).toHaveBeenCalledTimes(1);
    const initial = screen.getSnapshot();
    visible = false;
    change();
    a.mockClear();
    b.mockClear();
    for (let position = 1; position <= 100; position++) store.set(progress, { song: "B", position });
    expect(backend).toHaveBeenCalledTimes(100);
    expect(screen.getSnapshot()).toBe(initial);
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
    stopA();
    visible = true;
    change();
    expect(screen.getSnapshot()).toBe(store.get(progress));
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    stopB();
    expect(stopVisibility).toHaveBeenCalledTimes(1);
    store.set(progress, { song: "C", position: 0 });
    expect(b).toHaveBeenCalledTimes(1);
    expect(screen.getSnapshot()).toBe(store.get(progress));
    stopBackend();
});
