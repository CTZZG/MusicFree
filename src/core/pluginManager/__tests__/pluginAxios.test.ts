import axios from "axios";
import { createPluginAxios } from "../pluginAxios";

it("gives each plugin local defaults, interceptors and a compatible callable export", async () => {
    const original = axios.defaults.timeout;
    const a = createPluginAxios(axios);
    const b = createPluginAxios(axios);
    a.defaults.timeout = 7319;
    a.interceptors.request.use(config => {
        config.headers.set("X-Plugin", "A");
        return config;
    });
    const adapter: import("axios").AxiosAdapter = async config => ({
        config, data: config.headers.get("X-Plugin") ?? null, headers: {}, status: 200, statusText: "OK",
    });
    expect(a.default).toBe(a);
    expect(Reflect.get(a, "isAxiosError")).toBe(axios.isAxiosError);
    expect(b.defaults.timeout).toBe(original);
    expect(axios.defaults.timeout).toBe(original);
    expect(a.create().defaults.timeout).toBe(7319);
    expect((await a("/", { adapter })).data).toBe("A");
    expect((await b("/", { adapter })).data).toBeNull();
});
