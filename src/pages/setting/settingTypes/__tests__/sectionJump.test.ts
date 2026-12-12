import { createSectionJump } from "../sectionJump";

beforeEach(() => {
    jest.useFakeTimers(); 
});
afterEach(() => {
    jest.useRealTimers(); 
});

it("estimates from the flattened row and realigns the selected category when measured", () => {
    const estimate = jest.fn();
    const align = jest.fn();
    const jump = createSectionJump(align, estimate);
    align.mockImplementationOnce(() => jump.onFailure({ averageItemLength: 56, index: 48 }));
    jump.start(7);
    expect(estimate).toHaveBeenCalledWith(2688);
    jest.runAllTimers();
    expect(align.mock.calls).toEqual([[7], [7]]);
});
it("cancels obsolete requests and caps retries on unmeasurable sections", () => {
    const align = jest.fn();
    const jump = createSectionJump(align, jest.fn());
    align.mockImplementation(() => jump.onFailure({ averageItemLength: 1, index: 1 }));
    jump.start(7);
    jump.start(2);
    jest.runAllTimers();
    jump.start(3);
    jump.cancel();
    jest.runAllTimers();
    expect(align.mock.calls).toEqual([[7], [2], [2], [2], [2], [3]]);
});
