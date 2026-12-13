import React, { createContext, useContext, useEffect, useRef, useState } from "react";

const lifetime = 60 * 60 * 1000;
function useAuthorizationSession() {
    const [pending, setPending] = useState<{ token: string; expires: number } | null>(null);
    const [expired, setExpired] = useState(false);
    const [busy, setBusy] = useState(false);
    const generation = useRef(0);

    function clear() {
        generation.current++;
        setPending(null);
        setExpired(false);
    }
    useEffect(() => {
        if (!pending) return;
        const timer = setTimeout(() => {
            setPending(null);
            setExpired(true);
        }, Math.max(0, pending.expires - Date.now()));
        return () => clearTimeout(timer);
    }, [pending]);

    return {
        busy, setBusy, expired, pending: !!pending,
        clear,
        async begin(request: () => Promise<string>) {
            const owner = ++generation.current;
            const token = await request();
            if (owner !== generation.current) return false;
            setPending({ token, expires: Date.now() + lifetime });
            setExpired(false);
            return true;
        },
        take() {
            // Android can suspend JS timers while the browser is foregrounded.
            if (!pending || pending.expires <= Date.now()) {
                setPending(null);
                setExpired(true);
                return null;
            }
            return pending.token;
        },
    };
}

const Session = createContext<ReturnType<typeof useAuthorizationSession> | null>(null);

// A sibling category change remounts the form. Leaving this settings route
// disposes its in-memory handoff without storing it in navigation or config.
export function LastfmAuthorizationProvider({ children }: React.PropsWithChildren) {
    return <Session.Provider value={useAuthorizationSession()}>{children}</Session.Provider>;
}

export function useLastfmAuthorization() {
    const session = useContext(Session);
    if (!session) throw new Error("Missing settings authorization provider");
    return session;
}
