import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { LastfmAuthorizationProvider, useLastfmAuthorization } from "../lastfmAuthorization";

let auth: ReturnType<typeof useLastfmAuthorization>;
function Form() {
    auth = useLastfmAuthorization();
    return null;
}
function Settings({ active = true }) {
    return <LastfmAuthorizationProvider>{active ? <Form /> : null}</LastfmAuthorizationProvider>;
}
let tree: ReactTestRenderer;
beforeEach(() => {
    jest.useFakeTimers();
    act(() => {
        tree = create(<Settings />);
    });
});
afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
});

it("keeps the handoff across category changes but discards it when leaving the route", async () => {
    await act(async () => {
        await auth.begin(async () => "sample");
    });
    act(() => tree.update(<Settings active={false} />));
    act(() => tree.update(<Settings />));
    expect(auth.take()).toBe("sample");
    act(() => tree.update(<Settings key="another-route" />));
    expect(auth.pending).toBe(false);
});

it("rejects expired handoffs even if the JS timer was suspended", async () => {
    await act(async () => {
        await auth.begin(async () => "sample");
    });
    jest.setSystemTime(Date.now() + 3600001);
    act(() => {
        expect(auth.take()).toBeNull();
    });
    expect(auth.expired).toBe(true);
    expect(auth.pending).toBe(false);
});

it("ignores a late response following cancellation or a credentials change", async () => {
    let finish!: (value: string) => void;
    let result!: Promise<boolean>;
    act(() => {
        result = auth.begin(() => new Promise(resolve => {
            finish = resolve;
        }));
        auth.clear();
    });
    finish("old");
    expect(await result).toBe(false);
    expect(auth.pending).toBe(false);
});
