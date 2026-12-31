import AsyncStorage from "@react-native-async-storage/async-storage";

export async function setStorage(key: string, value: any) {
    try {
        await setStorageStrict(key, value);
    } catch {
        // Preserve the legacy best-effort contract for unrelated callers.
    }
}

export async function setStorageStrict(key: string, value: any) {
    await AsyncStorage.setItem(key, JSON.stringify(value, null, ""));
}

export async function getStorage(key: string) {
    try {
        const result = await AsyncStorage.getItem(key);
        if (result) {
            return JSON.parse(result);
        }
    } catch {}
    return null;
}

export async function getMultiStorage(keys: string[]) {
    if (keys.length === 0) {
        return [];
    }
    const result = await AsyncStorage.multiGet(keys);

    const values = new Map(result);
    return keys.map(key => {
        try {
            const value = values.get(key);
            if (value) {
                return JSON.parse(value);
            }
            return null;
        } catch {
            return null;
        }
    });
}

export async function removeStorage(key: string) {
    return AsyncStorage.removeItem(key);
}
