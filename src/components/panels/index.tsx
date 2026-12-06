import React from "react";
import { FontScaleScope } from "@/components/base/fontScaleScope";
import { fontScaleMigratedPanels } from "@/constants/fontScaleMigration";
import panels from "./types";
import OverlayErrorBoundary from "@/components/base/overlayErrorBoundary";
import { finishPanel, panelInfoStore } from "./usePanel";

function Panels() {
    const panelInfoState = panelInfoStore.useValue();

    const Component = panelInfoState.name ? panels[panelInfoState.name] : null;

    return Component ? (
        <OverlayErrorBoundary key={panelInfoState.seq} name={panelInfoState.name!}
            onFailure={() => finishPanel(panelInfoState.seq)}>
            <FontScaleScope followSystem={fontScaleMigratedPanels.has(panelInfoState.name!)}>
                <Component {...(panelInfoState.payload ?? {})} />
            </FontScaleScope>
        </OverlayErrorBoundary>
    ) : null;
}

export default React.memo(Panels, () => true);