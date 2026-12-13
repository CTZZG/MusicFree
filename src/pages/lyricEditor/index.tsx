import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { useNavigation, usePreventRemove } from "@react-navigation/native";
import { nanoid } from "nanoid";

import AppBar from "@/components/base/appBar";
import Empty from "@/components/base/empty";
import IconButton from "@/components/base/iconButton";
import SortableFlashList from "@/components/base/sortableFlashList";
import ThemeText from "@/components/base/themeText";
import VerticalSafeAreaView from "@/components/base/verticalSafeAreaView";
import globalStyle from "@/constants/globalStyle";
import { fontSizeConst } from "@/constants/uiConst";
import { useI18N } from "@/core/i18n";
import lyricManager, { getCurrentPositionMsShared, readLocalLyricRawText } from "@/core/lyricManager";
import { useParams } from "@/core/router";
import TrackPlayer, { useCurrentMusic, useMusicState } from "@/core/trackPlayer";
import useColors from "@/hooks/useColors";
import { isSameMediaItem } from "@/utils/mediaUtils";
import { musicIsPaused } from "@/utils/trackUtils";
import rpx from "@/utils/rpx";
import Toast from "@/utils/toast";
import {
    formatEditableLyricTime,
    IEditableLyricLine,
    insertLyricLine,
    nudgeLyricLineTime,
    parseEditableLyricTime,
    parseLyricForEditing,
    removeLyricLine,
    serializeLyricForEditing,
    sortLyricLinesByTime,
    updateLyricLineText,
    updateLyricLineTime,
} from "./lyricEditorPolicy";

const ROW_HEIGHT = rpx(112);
const NUDGE_MS = 100;

export default function LyricEditor() {
    const { musicItem } = useParams<"lyric-editor">();
    return <LyricDraft key={JSON.stringify([musicItem.platform, musicItem.id])} musicItem={musicItem} />;
}

function LyricDraft({ musicItem }: {musicItem: IMusic.IMusicItem}) {
    const { t } = useI18N();
    const colors = useColors();

    const [document, setDocument] = useState<
        Pick<ReturnType<typeof parseLyricForEditing>, "meta" | "source">
    >({ meta: {} });
    const [lines, setLines] = useState<IEditableLyricLine[]>([]);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [editingTime, setEditingTime] = useState<{id: string; value: string} | null>(null);
    const { width, fontScale } = useWindowDimensions();
    const stacked = width < 460 || fontScale > 1.3;
    const rowHeight = stacked ? Math.max(112, 64 + 32 * fontScale) : Math.max(56, ROW_HEIGHT);
    const [baseline, setBaseline] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const inFlight = useRef(false);
    const [activeIndex, setActiveIndex] = useState(0);

    const currentMusic = useCurrentMusic();
    const musicState = useMusicState();
    const isActiveTrack = !!(currentMusic && isSameMediaItem(currentMusic, musicItem));
    const isPlaying = isActiveTrack && !musicIsPaused(musicState);

    useEffect(() => {
        let cancelled = false;
        readLocalLyricRawText(musicItem)
            .then(raw => {
                if (cancelled) {
                    return;
                }
                const parsed = parseLyricForEditing(raw, nanoid);
                setBaseline(serializeLyricForEditing(parsed));
                setDocument({ meta: parsed.meta, source: parsed.source });
                setLines(parsed.lines);
            })
            .catch(() => {
                if (!cancelled) {
                    setFailed(true);
                }
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt]);

    const clampActiveIndex = useCallback(
        (index: number, length: number) => (length === 0 ? 0 : Math.min(Math.max(index, 0), length - 1)),
        [],
    );

    const handleTogglePlay = useCallback(() => {
        if (!isActiveTrack) {
            TrackPlayer.play(musicItem);
            return;
        }
        if (isPlaying) {
            TrackPlayer.pause();
        } else {
            TrackPlayer.play();
        }
    }, [isActiveTrack, isPlaying, musicItem]);

    const handleStamp = useCallback(() => {
        setLines(prev => {
            if (!prev.length) {
                return prev;
            }
            const index = clampActiveIndex(activeIndex, prev.length);
            const positionMs = getCurrentPositionMsShared().value;
            const next = updateLyricLineTime(prev, prev[index].id, positionMs);
            setActiveIndex(clampActiveIndex(index + 1, next.length));
            return next;
        });
    }, [activeIndex, clampActiveIndex]);

    const handleAddLine = useCallback(() => {
        setLines(prev => {
            const lastMs = prev.length ? prev[prev.length - 1].timeMs ?? 0 : 0;
            const next = insertLyricLine(prev, prev.length, {
                id: nanoid(),
                timeMs: prev.length ? lastMs + 1000 : 0,
                text: "",
            });
            setActiveIndex(next.length - 1);
            return next;
        });
    }, []);

    const handleDeleteLine = useCallback(
        (id: string) => {
            setLines(prev => {
                const next = removeLyricLine(prev, id);
                setActiveIndex(current => clampActiveIndex(current, next.length));
                return next;
            });
        },
        [clampActiveIndex],
    );

    const handleChangeText = useCallback((id: string, text: string) => {
        setLines(prev => updateLyricLineText(prev, id, text));
    }, []);

    const handleCommitTime = useCallback(
        (id: string, text: string) => {
            const parsedMs = parseEditableLyricTime(text);
            setEditingTime(null);
            if (parsedMs === null) {
                Toast.warn(t("lyricEditor.timeInputInvalid"));
                return;
            }
            setLines(prev => updateLyricLineTime(prev, id, parsedMs));
        },
        [t],
    );

    const handleNudge = useCallback((id: string, deltaMs: number) => {
        setLines(prev => nudgeLyricLineTime(prev, id, deltaMs));
    }, []);

    const handleSortEnd = useCallback((next: IEditableLyricLine[]) => {
        setLines(next);
    }, []);

    const loaded = baseline !== null;
    const fullyTimed = lines.length > 0 && lines.every(line => line.timeMs !== null);
    const manualMs = editingTime ? parseEditableLyricTime(editingTime.value) : null;
    const invalidTime = !!editingTime && manualMs === null;
    const pendingLines = useMemo(
        () =>
            editingTime && manualMs !== null ? updateLyricLineTime(lines, editingTime.id, manualMs) : lines,
        [editingTime, lines, manualMs],
    );
    const serialized = useMemo(
        () => serializeLyricForEditing({ ...document, lines: pendingLines }),
        [document, pendingLines],
    );
    const dirty = loaded && (invalidTime || serialized !== baseline);
    const navigation = useNavigation();
    usePreventRemove(dirty || saving, ({ data }) => {
        if (inFlight.current) return;
        Alert.alert(t("lyricEditor.discard"), undefined, [
            { text: t("common.cancel"), style: "cancel" },
            {
                text: t("lyricEditor.discardAction"),
                style: "destructive",
                onPress: () => navigation.dispatch(data.action),
            },
        ]);
    });
    const handleSave = useCallback(async () => {
        if (!dirty || invalidTime || inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        try {
            await lyricManager.uploadLocalLyric(musicItem, serialized, "raw");
            const sorted = sortLyricLinesByTime(pendingLines);
            setLines(sorted);
            setActiveIndex(
                Math.max(
                    0,
                    sorted.findIndex(line => line.id === pendingLines[activeIndex]?.id),
                ),
            );
            setEditingTime(null);
            setBaseline(serialized);
            Toast.success(t("toast.saveSuccess"));
        } catch {
            Toast.warn(t("lyricEditor.saveFailed"));
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    }, [dirty, invalidTime, serialized, pendingLines, activeIndex, musicItem, t]);

    const keyExtractor = useCallback((item: IEditableLyricLine) => item.id, []);
    const getItemAccessibilityLabel = useCallback(
        (item: IEditableLyricLine, index: number) =>
            t("lyricEditor.progress.a11y", {
                current: index + 1,
                total: lines.length,
            }) + (item.text ? `, ${item.text}` : ""),
        [lines.length, t],
    );

    const renderItem = useCallback(
        ({ item, index }: {item: IEditableLyricLine; index: number}) => (
            <LyricEditorRow
                line={item}
                stacked={stacked}
                height={rowHeight}
                disabled={saving}
                timeDraft={editingTime?.id === item.id ? editingTime.value : undefined}
                onEditTime={value => setEditingTime({ id: item.id, value })}
                index={index}
                active={index === activeIndex}
                onFocus={() => setActiveIndex(index)}
                onChangeText={handleChangeText}
                onCommitTime={handleCommitTime}
                onNudge={handleNudge}
                onDelete={handleDeleteLine}
            />
        ),
        [
            activeIndex,
            stacked,
            rowHeight,
            saving,
            editingTime,
            handleChangeText,
            handleCommitTime,
            handleDeleteLine,
            handleNudge,
        ],
    );

    const progressText = useMemo(
        () =>
            lines.length
                ? t("lyricEditor.progress.a11y", {
                    current: clampActiveIndex(activeIndex, lines.length) + 1,
                    total: lines.length,
                })
                : "",
        [activeIndex, clampActiveIndex, lines.length, t],
    );

    return (
        <VerticalSafeAreaView style={globalStyle.fwflex1}>
            <AppBar
                actions={[
                    {
                        icon: "save-outline",
                        accessibilityLabel: t("common.save"),
                        disabled: !dirty || invalidTime || saving,
                        onPress: handleSave,
                    },
                ]}>
                {t("lyricEditor.title")}
            </AppBar>
            {loaded ? (
                <>
                    <View style={styles.toolbar} pointerEvents={saving ? "none" : "auto"}>
                        <IconButton
                            name={isPlaying ? "pause" : "play"}
                            sizeType="normal"
                            onPress={handleTogglePlay}
                            accessibilityLabel={
                                isActiveTrack
                                    ? isPlaying
                                        ? t("musicDetail.playControl.pause.a11y")
                                        : t("common.play")
                                    : t("lyricEditor.play.a11y")
                            }
                        />
                        <IconButton
                            name="crosshair"
                            sizeType="normal"
                            color={isActiveTrack && lines.length ? colors.primary : colors.textSecondary}
                            onPress={isActiveTrack && lines.length ? handleStamp : undefined}
                            accessibilityLabel={
                                isActiveTrack
                                    ? t("lyricEditor.stamp.a11y")
                                    : t("lyricEditor.stamp.disabledHint.a11y")
                            }
                        />
                        <ThemeText fontColor="textSecondary" fontSize="description">
                            {progressText}
                        </ThemeText>
                        <View style={globalStyle.fwflex1} />
                        <IconButton
                            name="plus"
                            sizeType="normal"
                            onPress={handleAddLine}
                            accessibilityLabel={t("lyricEditor.addLine")}
                        />
                    </View>
                    {fullyTimed && (
                        <ThemeText style={styles.hint} fontColor="textSecondary" fontSize="description">
                            {t("lyricEditor.timeOrder")}
                        </ThemeText>
                    )}
                    {lines.length ? (
                        <SortableFlashList
                            data={lines}
                            estimatedItemSize={rowHeight}
                            activeBackgroundColor={colors.placeholder}
                            keyExtractor={keyExtractor}
                            getItemAccessibilityLabel={getItemAccessibilityLabel}
                            renderItem={renderItem}
                            onSortEnd={fullyTimed || saving ? undefined : handleSortEnd}
                        />
                    ) : (
                        <Empty content={t("lyricEditor.emptyHint")} />
                    )}
                </>
            ) : failed ? (
                <View style={styles.retry}>
                    <ThemeText>{t("lyricEditor.readError")}</ThemeText>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("common.retry")}
                        style={styles.retryButton}
                        onPress={() => {
                            setFailed(false);
                            setAttempt(n => n + 1);
                        }}>
                        <ThemeText fontColor="primary">{t("common.retry")}</ThemeText>
                    </Pressable>
                </View>
            ) : (
                <View style={globalStyle.fwflex1} />
            )}
        </VerticalSafeAreaView>
    );
}

interface ILyricEditorRowProps {
    line: IEditableLyricLine;
    height: number;
    stacked: boolean;
    disabled: boolean;
    timeDraft?: string;
    onEditTime: (value: string) => void;
    index: number;
    active: boolean;
    onFocus: () => void;
    onChangeText: (id: string, text: string) => void;
    onCommitTime: (id: string, text: string) => void;
    onNudge: (id: string, deltaMs: number) => void;
    onDelete: (id: string) => void;
}

function LyricEditorRow(props: ILyricEditorRowProps) {
    const { line, index, active, onFocus, onChangeText, onCommitTime, onNudge, onDelete } = props;
    const { t } = useI18N();
    const colors = useColors();
    const formattedTime = line.timeMs === null ? "" : formatEditableLyricTime(line.timeMs);

    return (
        <View
            style={[
                styles.row,
                { height: props.height },
                props.stacked && styles.stacked,
                active ? { backgroundColor: colors.listActive } : null,
            ]}>
            <View style={[styles.timeChip, { backgroundColor: colors.placeholder }]}>
                <IconButton
                    name="minus"
                    sizeType="small"
                    onPress={props.disabled ? undefined : () => onNudge(line.id, -NUDGE_MS)}
                    accessibilityLabel={t("lyricEditor.earlier", { index: index + 1 })}
                />
                <TextInput
                    placeholder="--:--"
                    value={props.timeDraft ?? formattedTime}
                    editable={!props.disabled}
                    onChangeText={props.onEditTime}
                    style={[styles.timeInput, { color: colors.text }]}
                    accessibilityLabel={t("lyricEditor.editTime.a11y", {
                        time: formattedTime,
                    })}
                    onFocus={onFocus}
                    onEndEditing={event => {
                        if (props.timeDraft !== undefined) onCommitTime(line.id, event.nativeEvent.text);
                    }}
                />
                <IconButton
                    name="plus"
                    sizeType="small"
                    onPress={props.disabled ? undefined : () => onNudge(line.id, NUDGE_MS)}
                    accessibilityLabel={t("lyricEditor.later", { index: index + 1 })}
                />
            </View>
            <View style={styles.verse}>
                <TextInput
                    value={line.text}
                    editable={!props.disabled}
                    style={[styles.textInput, { color: colors.text, backgroundColor: colors.placeholder }]}
                    placeholder={t("lyricEditor.textInputPlaceholder")}
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={t("lyricEditor.textInput.a11y", {
                        index: index + 1,
                    })}
                    onFocus={onFocus}
                    onChangeText={text => onChangeText(line.id, text)}
                />
                <IconButton
                    name="trash-outline"
                    sizeType="normal"
                    onPress={props.disabled ? undefined : () => onDelete(line.id)}
                    accessibilityLabel={t("lyricEditor.deleteLine.a11y", {
                        text: line.text || formattedTime,
                    })}
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    retry: { flex: 1, justifyContent: "center", alignItems: "center", padding: 16 },
    retryButton: { minHeight: 48, padding: 12 },
    hint: { paddingHorizontal: 12, paddingBottom: 4 },
    stacked: { flexDirection: "column", alignItems: "stretch", justifyContent: "center", gap: 2 },
    verse: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
    toolbar: {
        width: "100%",
        minHeight: 48,
        flexWrap: "wrap",
        paddingHorizontal: rpx(24),
        flexDirection: "row",
        alignItems: "center",
        gap: rpx(20),
    },
    row: {
        width: "100%",

        paddingLeft: rpx(16),
        // SortableFlashList 的拖拽手柄绝对定位在每一行的最右侧（约 right: 12rpx
        // 宽 74rpx），行内容如果铺到底会被手柄盖住——删除按钮之前就是被这样叠住
        // 的。这里在行内容右侧多留出比手柄区域更宽的间距，两者不再抢占同一块。
        paddingRight: rpx(108),
        flexDirection: "row",
        alignItems: "center",
        gap: rpx(12),
    },
    timeChip: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: rpx(16),
        paddingHorizontal: rpx(4),
    },
    timeInput: {
        minWidth: 96,
        flexShrink: 1,
        minHeight: 48,
        textAlign: "center",
        fontVariant: ["tabular-nums"],
        fontSize: fontSizeConst.description,
    },
    textInput: {
        flex: 1,
        minHeight: 48,
        borderRadius: rpx(16),
        paddingHorizontal: rpx(20),
    },
});
