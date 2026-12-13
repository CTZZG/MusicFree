import React from "react";
import renderer, { act } from "react-test-renderer";
import { Text } from "react-native";
import OverlayErrorBoundary from "@/components/base/overlayErrorBoundary";

jest.mock("@/utils/log", () => ({ errorLog: jest.fn() }));
jest.mock("@/core/crashDiagnostics", () => ({ redactCrashText: (message: string) => message }));

it("dismisses just the failing overlay and renders its replacement over the same page", () => {
    const dismissed = jest.fn();
    const Broken = (): never => {
        throw new Error("render failed");
    };
    const page = (broken: boolean) => <>
        <Text testID="underlying">Now playing</Text>
        <OverlayErrorBoundary key={String(broken)} name="panel" onFailure={dismissed}>
            {broken ? <Broken /> : <Text testID="replacement">Next panel</Text>}
        </OverlayErrorBoundary>
    </>;
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    let tree: renderer.ReactTestRenderer;
    try {
        act(() => {
            tree = renderer.create(page(true));
        });
        const underlying = tree!.root.findByProps({ testID: "underlying" });
        expect(underlying.props.children).toBe("Now playing");
        expect(dismissed).toHaveBeenCalledTimes(1);
        act(() => {
            tree!.update(page(false));
        });
        expect(tree!.root.findByProps({ testID: "underlying" })).toBe(underlying);
        expect(tree!.root.findByProps({ testID: "replacement" }).props.children).toBe("Next panel");
    } finally {
        act(() => tree?.unmount());
        consoleError.mockRestore();
    }
});
