import React from "react";
import components from "./components";
import OverlayErrorBoundary from "@/components/base/overlayErrorBoundary";
import { dismissBrokenDialog, dialogInfoStore } from "./useDialog";

export default function () {
    const dialogInfoState = dialogInfoStore.useValue();

    const Component = dialogInfoState.name
        ? components[dialogInfoState.name]
        : null;

    return (
        Component ? (
            <OverlayErrorBoundary key={dialogInfoState.id} name={dialogInfoState.name!}
                onFailure={() => dismissBrokenDialog(dialogInfoState.id)}>
                <Component {...(dialogInfoState.payload ?? {})} />
            </OverlayErrorBoundary>
        ) : null
    );
}
