/**
 * 标签栏的模糊要成立有两个前提，这组测试锁住它们：
 * - 标签栏在 BlurTargetView 外面：在里面会把自己也录进模糊；
 * - 页面底色和首页背景图在 BlurTargetView 里面：首页标签是透明的，
 *   背景不在里面，模糊出来就是窗口的深色底。
 */
import React from "react";
import { Platform, Text } from "react-native";
import { act, create, ReactTestRenderer } from "react-test-renderer";

jest.mock("expo-blur", () => {
    const mockReact = require("react");
    const { View: MockView } = require("react-native");
    function MockBlurTargetView(props: any) {
        return mockReact.createElement(MockView, props);
    }
    return { BlurTargetView: MockBlurTargetView };
});

jest.mock("../tabBar", () => ({
    __esModule: true,
    default: function MockHomeTabBar() {
        return null;
    },
}));

jest.mock("@/components/base/pageBackground", () => ({
    __esModule: true,
    default: function MockPageBackground() {
        return null;
    },
}));

let mockBackground: { url: string } | null = null;
jest.mock("@/core/router", () => ({ HOME_TAB: { HOME: "home-tab" } }));
jest.mock("@/core/theme", () => ({
    __esModule: true,
    default: { useBackground: () => mockBackground },
}));

import { useOverviewMeasurements } from "../overviewBackdrop";
import HomeTabsLayout from "../tabsLayout";

const { BlurTargetView } = jest.requireMock("expo-blur");
const HomeTabBar = jest.requireMock("../tabBar").default;
const PageBackground = jest.requireMock(
    "@/components/base/pageBackground",
).default;

describe("HomeTabsLayout", () => {
    let renderer: ReactTestRenderer | undefined;

    afterEach(() => {
        act(() => {
            renderer?.unmount();
        });
        renderer = undefined;
    });

    it("keeps the tab bar outside the content it blurs", () => {
        const state = { index: 0, routes: [] } as any;
        const navigation = { emit: jest.fn(), navigate: jest.fn() } as any;

        act(() => {
            renderer = create(
                <HomeTabsLayout state={state} navigation={navigation}>
                    <Text>content</Text>
                </HomeTabsLayout>,
                { createNodeMock: () => ({}) },
            );
        });

        const target = renderer!.root.findByType(BlurTargetView);
        const tabBar = renderer!.root.findByType(HomeTabBar);

        expect(target.findAllByType(HomeTabBar)).toHaveLength(0);
        expect(tabBar.props.blurTarget).toBe(target.props.ref);
        expect(tabBar.props.blurTarget.current).not.toBeNull();
        expect(tabBar.props.state).toBe(state);
        expect(tabBar.props.navigation).toBe(navigation);

        expect(
            target.findAll(node => node.props.children === "content"),
        ).not.toHaveLength(0);
        expect(target.findByType(PageBackground).props.showCustomImage).toBe(
            true,
        );
    });

    it("only skips Android backdrop filtering on a measured, plain overview", () => {
        const original = Platform.OS;
        let events: ReturnType<typeof useOverviewMeasurements>;
        function Overview() {
            events = useOverviewMeasurements();
            return null;
        }
        const layout = (index: number, show = true) => (
            <HomeTabsLayout navigation={{} as any}
                state={{ index, routes: [{ name: "home-tab" }, { name: "library" }] } as any}>
                {show ? <Overview /> : null}
            </HomeTabsLayout>
        );
        const target = () => renderer!.root.findByType(HomeTabBar).props.blurTarget;
        try {
            Object.assign(Platform, { OS: "android" });
            act(() => {
                renderer = create(layout(0));
            });
            expect(target()).toBeDefined();
            act(() => events!.onContentSizeChange(360, 450));
            expect(target()).toBeDefined();
            act(() => events!.onLayout({ nativeEvent: { layout: { height: 500 } } } as any));
            expect(target()).toBeUndefined();
            act(() => renderer!.update(layout(1)));
            expect(target()).toBeDefined();
            mockBackground = { url: "file:///custom" };
            act(() => renderer!.update(layout(0)));
            expect(target()).toBeDefined();
            mockBackground = null;
            act(() => events!.onContentSizeChange(360, 600));
            act(() => renderer!.update(layout(0)));
            expect(target()).toBeDefined();
            act(() => events!.onContentSizeChange(360, 500));
            expect(target()).toBeUndefined();
            act(() => events!.onLayout({ nativeEvent: { layout: { height: 300 } } } as any));
            expect(target()).toBeDefined();
            act(() => events!.onContentSizeChange(360, 240));
            expect(target()).toBeUndefined();
            act(() => renderer!.update(layout(0, false)));
            expect(target()).toBeDefined();
        } finally {
            mockBackground = null;
            Object.assign(Platform, { OS: original });
        }
    });
});
