import { useI18N } from "@/core/i18n";
import { showDialog } from "@/components/dialogs/useDialog";

export function useLanguagePicker() {
    const { t, getSupportedLanguages, getLanguage, setLanguage } = useI18N();
    return () => {
        showDialog("RadioDialog", {
            content: getSupportedLanguages().map(item => ({
                title: item.name, value: item.locale, label: item.name,
            })),
            title: t("sidebar.languageSettings"),
            onOk(value) {
                setLanguage(value as string);
            },
            defaultSelected: getLanguage().locale,
        });
    };
}
