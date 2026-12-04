import React from "react";
import { errorLog } from "@/utils/log";
import { redactCrashText } from "@/core/crashDiagnostics";

interface Props {
    name: string;
    onFailure: () => void;
    children: React.ReactNode;
}

export default class OverlayErrorBoundary extends React.Component<Props, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: Error) {
        console.log("E2E_OVERLAY_CAUGHT", this.props.name, error.message);
        try {
            errorLog("Overlay render", { name: this.props.name, error: redactCrashText(String(error.message)) });
        } finally {
            try {
                this.props.onFailure();
            } catch (dismissError) {
                errorLog("Overlay dismissal", redactCrashText(String(dismissError)));
            }
        }
    }

    render() {
        return this.state.failed ? null : this.props.children;
    }
}
