import { bindStartupLinks } from "../startupLinks";

function setup() {
    let receive!: (url: string) => void;
    let resolve!: (url: string | null) => void;
    const initial = new Promise<string | null>(done => {
        resolve = done; 
    });
    const handle = jest.fn();
    const autoplay = jest.fn();
    const revision = jest.fn(() => 1);
    const route = jest.fn(() => "home-tab");
    const remove = jest.fn();
    const sub = bindStartupLinks({
        listen(handler) {
            receive = handler; return { remove }; 
        },
        initial: () => initial, handle, autoplay, revision, route,
    });
    return { receive, resolve, handle, autoplay, revision, route, sub, remove };
}

it("handles a live widget click immediately and consumes the duplicate launch intent only once", async () => {
    const s = setup();
    s.receive("musicfree://now-playing");
    expect(s.handle).toHaveBeenCalledTimes(1);
    s.resolve("musicfree://now-playing");
    await Promise.resolve();
    await Promise.resolve();
    expect(s.handle).toHaveBeenCalledTimes(1);
    expect(s.autoplay).not.toHaveBeenCalled();
});
it("preserves newer pauses, navigation and bootstrap ownership", async () => {
    const pause = setup(), page = setup(), retired = setup();
    pause.revision.mockReturnValue(2);
    page.route.mockReturnValue("music-detail");
    retired.sub.remove();
    pause.resolve(null);
    page.resolve("musicfree://now-playing");
    retired.resolve("musicfree://play");
    await Promise.resolve();
    await Promise.resolve();
    expect(pause.autoplay).not.toHaveBeenCalled();
    expect(page.handle).not.toHaveBeenCalled();
    expect(retired.handle).not.toHaveBeenCalled();
    expect(retired.remove).toHaveBeenCalled();
});
it("opens a file or applies ordinary autoplay, never both", async () => {
    const file = setup(), plain = setup();
    file.resolve("file:///sample.flac");
    plain.resolve(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(file.handle).toHaveBeenCalledWith("file:///sample.flac");
    expect(file.autoplay).not.toHaveBeenCalled();
    expect(plain.autoplay).toHaveBeenCalledTimes(1);
});
