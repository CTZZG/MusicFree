// SectionList reports an unmeasured target as a flattened row index.
// Estimate once per failure, then let the list measure before aligning the section.
export function createSectionJump(align: (section: number) => void, estimate: (y: number) => void) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let target: number | null = null;
    let attempts = 0;
    function cancel() {
        clearTimeout(timer);
        timer = undefined;
        target = null;
    }
    function scroll() {
        if (target === null) return;
        timer = undefined;
        align(target);
        // onScrollToIndexFailed is synchronous in VirtualizedList.
        if (timer === undefined) target = null;
    }
    return {
        cancel,
        start(index: number) {
            cancel();
            attempts = 0;
            target = index;
            scroll();
        },
        onFailure({ averageItemLength, index }: { averageItemLength: number; index: number }) {
            if (target === null || attempts >= 3) return;
            attempts += 1;
            estimate(Math.max(0, averageItemLength * index));
            timer = setTimeout(scroll, 100 * attempts);
        },
    };
}
