interface EntryDependencies {
    listen: (receive: (url: string) => void) => { remove(): void };
    initial: () => Promise<string | null>;
    revision: () => number;
    route: () => string | undefined;
    handle: (url: string) => void;
    autoplay: () => void;
}

/** Live intents supersede the cold intent. Never replay an old startup URL after
 * the user has navigated or changed playback while the bridge was answering. */
export function bindStartupLinks(deps: EntryDependencies) {
    let active = true;
    let received = false;
    const revision = deps.revision();
    const route = deps.route();
    const subscription = deps.listen(url => {
        if (!active || !url) return;
        received = true;
        deps.handle(url);
    });
    deps.initial().catch(() => null).then(url => {
        if (!active || received || revision !== deps.revision()) return;
        const current = deps.route();
        if (route !== current && current !== undefined && (route !== undefined || !["home", "home-tab"].includes(current))) return;
        if (url) deps.handle(url);
        else deps.autoplay();
    });
    return {
        remove() {
            active = false;
            subscription.remove();
        },
    };
}
