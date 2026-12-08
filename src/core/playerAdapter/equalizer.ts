export type EqualizerConfig = { enabled: boolean; gains: number[] };
export type EqualizerStatus = "on" | "off" | "configured" | "unavailable";
export const EQ_HZ = [60, 230, 910, 3600, 14000] as const;
export const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    bass: [5, 2, 0, 0, 0],
    voice: [-2, -1, 3, 2, -1],
    bright: [0, 0, 0, 2, 4],
} as const;
export function normalizeEqualizer(value: unknown): EqualizerConfig {
    const raw = value as Partial<EqualizerConfig> | null;
    if (!Array.isArray(raw?.gains) || raw.gains.length !== EQ_HZ.length ||
        !raw.gains.every(n => Number.isInteger(n) && n >= -6 && n <= 6)) {
        return { enabled: false, gains: [...EQ_PRESETS.flat] };
    }
    return { enabled: raw.enabled === true, gains: [...raw.gains] };
}
