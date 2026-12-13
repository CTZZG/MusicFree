import { finishPanel, panelInfoStore, showPanel } from "../usePanel";

it("can dismiss an unmounted broken panel and retain its queued replacement", () => {
    showPanel("TimingClose");
    const old = panelInfoStore.getValue().seq;
    showPanel("TimingClose");
    finishPanel(old);
    const next = panelInfoStore.getValue();
    expect(next.name).toBe("TimingClose");
    expect(next.seq).not.toBe(old);
    finishPanel(old);
    expect(panelInfoStore.getValue()).toBe(next);
    finishPanel(next.seq);
    expect(panelInfoStore.getValue().name).toBeNull();
});
