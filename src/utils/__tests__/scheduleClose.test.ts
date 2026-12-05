import { EventEmitter } from "events";

const mockPlayer = new EventEmitter();
const mockExit = jest.fn();
jest.mock("@/core/trackPlayer", () => ({ __esModule: true, default: mockPlayer }));
jest.mock("@/utils/forceExitApp", () => ({ __esModule: true, default: mockExit }));
jest.mock("react-native-background-timer", () => ({
    setTimeout: (fn: () => void, delay: number) => setTimeout(fn, delay),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
}));
const { setScheduleClose, setCloseAfterPlayEnd, extendScheduleClose } =
    require("../scheduleClose") as typeof import("../scheduleClose");

beforeEach(() => {
    jest.useFakeTimers();
    mockExit.mockClear();
    setCloseAfterPlayEnd(true);
});

afterEach(() => {
    setScheduleClose(null);
    jest.useRealTimers();
});

it("cancels an already armed end-of-track exit, including a captured late callback", () => {
    setScheduleClose(Date.now() + 500);
    jest.advanceTimersByTime(500);
    const [lateEnd] = mockPlayer.listeners("play-end");
    expect(lateEnd).toBeDefined();
    setScheduleClose(null);
    expect(mockPlayer.listenerCount("play-end")).toBe(0);
    lateEnd();
    mockPlayer.emit("play-end");
    expect(mockExit).not.toHaveBeenCalled();
});

it("replaces a waiting exit and extends from the new deadline", () => {
    setScheduleClose(Date.now() + 500);
    jest.advanceTimersByTime(500);
    setScheduleClose(Date.now() + 5000);
    jest.advanceTimersByTime(1000);
    extendScheduleClose();
    jest.advanceTimersByTime(603999);
    mockPlayer.emit("play-end");
    expect(mockExit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    mockPlayer.emit("play-end");
    mockPlayer.emit("play-end");
    expect(mockExit).toHaveBeenCalledTimes(1);
});
