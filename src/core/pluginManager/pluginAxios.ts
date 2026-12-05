import type { AxiosStatic } from "axios";

/** axios.create isolates defaults and interceptors, but omits the root module's static APIs. */
export function createPluginAxios(axios: AxiosStatic) {
    const client = axios.create();
    for (const key of Object.keys(axios)) {
        if (key !== "default" && !(key in client)) {
            Object.defineProperty(client, key, Object.getOwnPropertyDescriptor(axios, key)!);
        }
    }
    return Object.assign(client, { default: client });
}
