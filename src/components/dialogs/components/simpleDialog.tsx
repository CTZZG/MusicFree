import React, { useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { FontScaleScope } from "@/components/base/fontScaleScope";
import { getCurrentDialog, hideDialog } from "../useDialog";
import Dialog from "./base";
import { useI18N } from "@/core/i18n";

interface ISimpleDialogProps {
    title: string;
    content: string | JSX.Element;
    okText?: string;
    cancelText?: string;
    extraActions?: Array<{
        title: string;
        type?: "normal" | "primary";
        show?: boolean;
        closeOnPress?: boolean;
        onPress?: () => void;
    }>;
    /** 返回 false 时对话框不关（例如输入不合法，提示后让用户改） */
    onOk?: () => void | boolean | Promise<void | boolean>;
    /** Opt in only when the dialog owns the draft until persistence succeeds. */
    waitForOk?: boolean;
    onCancel?: () => void;
    onDismiss?: () => void;
}
export default function SimpleDialog(props: ISimpleDialogProps) {
    const {
        title,
        content,
        onOk,
        onCancel,
        onDismiss,
        okText,
        cancelText,
        extraActions = [],
    } = props;

    const { t } = useI18N();
    const { height, fontScale } = useWindowDimensions();
    const scrollWhole = height < 500 || fontScale >= 1.5 || extraActions.length > 1;
    const pending = useRef(false);
    const [saving, setSaving] = useState(false);
    async function confirmDraft() {
        if (pending.current) return;
        const { id } = getCurrentDialog();
        pending.current = true;
        setSaving(true);
        try {
            if (await onOk?.() !== false) hideDialog(id);
        } catch {
            // Keep the draft. The save handler owns the user-facing error.
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }
    const mappedExtraActions = extraActions.map(action => ({
        ...action,
        onPress() {
            action.onPress?.();
            if (action.closeOnPress) {
                hideDialog();
            }
        },
    }));

    const actions = onOk
        ? [
            {
                title: cancelText ?? t("common.cancel"),
                type: "normal",
                onPress() {
                    if (pending.current) return;
                    onCancel?.();
                    hideDialog();
                },
            },
            ...mappedExtraActions,
            {
                title: okText ?? t("common.confirm"),
                type: "primary",
                onPress() {
                    if (props.waitForOk) {
                        confirmDraft();
                        return;
                    }
                    if (onOk?.() === false) {
                        return;
                    }
                    hideDialog();
                },
            },
        ]
        : ([
            ...mappedExtraActions,
            {
                title: okText ?? t("dialog.errorLogKnow"),
                type: "primary",
                onPress() {
                    hideDialog();
                },
            },
        ] as any);

    const body = (
        <FontScaleScope followSystem>
            <Dialog.Title withDivider>{title}</Dialog.Title>
            <Dialog.Content needScroll={!scrollWhole} style={scrollWhole ? { maxHeight: undefined } : undefined}>
                {props.waitForOk && typeof content !== "string" ? (
                    <View pointerEvents={saving ? "none" : "auto"}
                        accessibilityElementsHidden={saving}
                        importantForAccessibility={saving ? "no-hide-descendants" : "auto"}>
                        {content}
                    </View>
                ) : content}
            </Dialog.Content>
            <Dialog.Actions actions={saving ? [{ title: t("dialog.saving") }] : actions} />
        </FontScaleScope>
    );
    return (
        <Dialog onDismiss={() => {
            if (pending.current) return;
            onDismiss?.();
            hideDialog();
        }}>
            {scrollWhole ? (
                <ScrollView style={{ maxHeight: height * 0.86 }} keyboardShouldPersistTaps="handled">
                    {body}
                </ScrollView>
            ) : body}
        </Dialog>
    );
}
