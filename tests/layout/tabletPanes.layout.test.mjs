// Real RN screen composition / Yoga geometry; native stacks and platform services are stubbed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createModuleLoader, findAll, findOne, renderLayout, strictStub} from './harness.mjs';
import {createEnv, createPageStubs} from './stubs.mjs';

const h = React.createElement;
const noop = () => {};
const byId = id => n => n.props.testID === id;
const byLabel = label => n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button';
const keys = {
    basic: 'sidebar.basicSettings', theme: 'sidebar.themeSettings', plugin: 'sidebar.pluginManagement',
    backup: 'sidebar.backupAndResume', lastfm: 'lastfm.title', about: 'common.about',
};
const types = Object.fromEntries(Object.entries(keys).map(([type, i18nKey]) => [type, {
    i18nKey, showNav: type !== 'plugin', component: () => h('View', {testID: 'form-' + type}),
}]));

function settingsLoader(env, params) {
    const navigated = [], setParams = [];
    let focused = true;
    const stubs = createPageStubs(env, {params});
    const dev = {getApplicationName: () => 'MusicFree', getVersion: () => '1.0'};
    const loader = createModuleLoader({...stubs,
        '@react-navigation/native': strictStub('nav', {
            useNavigation: () => ({goBack: noop, setParams: update => setParams.push(update)}),
            useIsFocused: () => focused,
            useTheme: () => ({dark: false}),
            useScrollToTop: noop,
        }),
        'react-native-device-info': strictStub('device', {default: dev}),
        '@/core/router': strictStub('router', {
            useParams: () => params, useNavigate: () => (...args) => navigated.push(args),
            ROUTE_PATH: {SETTING: 'setting', PERMISSIONS: 'permissions'},
        }),
        '@/pages/setting/settingTypes': strictStub('settingTypes', {default: types}),
        '@/pages/setting/settingTypes/basicSetting': strictStub('basicSetting', {default: types.basic.component}),
        '@/components/base/statusBar': strictStub('statusBar', {default: () => null}),
        '@/core/pluginManager': strictStub('pluginManager', {usePlugins: () => []}),
        '@/components/dialogs/useDialog': strictStub('dialogs', {showDialog: noop}),
        '@/hooks/useCheckUpdate': strictStub('update', {checkUpdateAndShowResult: noop}),
        '@/utils/forceExitApp': strictStub('exit', {default: noop}),
        '@/utils/scheduleClose': strictStub('schedule', {useScheduleCloseCountDown: () => 0}),
    });
    return {loader, navigated, setParams, setFocus: v => {focused = v;}};
}

test('two panes require space for both columns after safe areas and text scaling', () => {
    const env = createEnv({width: 1200, height: 700});
    const {loader} = settingsLoader(env, {type: 'basic'});
    const {tabletPaneWidth} = loader.load('@/components/base/tabletPanes');
    for (const [width, height, scale, expected] of [
        [839, 600, 1, 0], [840, 600, 1, 320], [900, 390, 1, 0],
        [1024, 700, 2, 0], [1040, 700, 2, 400], [2000, 1000, 1, 420],
    ]) assert.equal(tabletPaneWidth(width, height, scale), expected);
});

test('settings category changes use the same route; plugins open their own native navigation tree', () => {
    const env = createEnv({width: 1100, height: 750});
    const params = {type: 'theme'};
    const {loader, setParams, navigated} = settingsLoader(env, params);
    const Page = loader.load('@/pages/setting').default;
    const result = renderLayout(h(Page), {env, width: 1100, height: 750});
    try {
        const {root} = result;
        const {t} = loader.load('@/core/i18n').default;
        const rail = findOne(root, byId('tablet-primary'), 'categories');
        findOne(rail, byLabel(t(keys.backup)), 'backup').props.onPress();
        assert.deepEqual(setParams, [{type: 'backup'}]);
        findOne(rail, byLabel(t(keys.plugin)), 'plugin').props.onPress();
        assert.deepEqual(navigated, [['setting', {type: 'plugin'}]]);
        findOne(findOne(root, byId('tablet-detail'), 'details'), byId('form-theme'), 'selected category');
        const theme = findOne(rail, byLabel(t(keys.theme)), 'active category');
        assert.equal(theme.props.accessibilityState.selected, true);
        theme.props.onPress();
        assert.equal(setParams.length, 1);
        Object.assign(params, setParams[0]);
        const updated = result.interact(() => result.renderer.update(h(Page)));
        findOne(updated, byId('form-backup'), 'new category body');
        assert.equal(findOne(updated, byLabel(t(keys.backup)), 'new category').props.accessibilityState.selected, true);
    } finally { result.unmount(); }
});

test('settings tab previews basic settings only while focused and wide', () => {
    for (const [width, visible] of [[600, false], [1160, true]]) {
        const env = createEnv({width, height: 800});
        const {loader, navigated, setFocus} = settingsLoader(env, {});
        const Page = loader.load('@/pages/settingsHome').default;
        const result = renderLayout(h(Page), {env, width, height: 800});
        try {
            const {t} = loader.load('@/core/i18n').default;
            assert.equal(findAll(result.root, byId('form-basic')).length, visible ? 1 : 0);
            findOne(result.root, byLabel(t(keys.backup)), 'backup action').props.onPress();
            assert.deepEqual(navigated, [['setting', {type: 'backup'}]]);
            setFocus(false);
            result.interact(() => result.renderer.update(h(Page)));
            assert.equal(findAll(result.root, byId('form-basic')).length, 0);
        } finally { result.unmount(); }
    }
});

test('resizing across the breakpoint preserves detail component state', () => {
    const env = createEnv({width: 1180, height: 820});
    const {loader} = settingsLoader(env, {});
    const {TabletPanes, useTabletPaneWidth} = loader.load('@/components/base/tabletPanes');
    let allocated = 0;
    function Detail() {
        const [serial] = React.useState(() => ++allocated);
        return h('View', {testID: 'instance-' + serial});
    }
    function Example() {
        const width = useTabletPaneWidth();
        return h(TabletPanes, {railWidth: width, rail: h('View')}, h(Detail));
    }
    const result = renderLayout(h(Example), {env, width: 1180, height: 820});
    try {
        for (const width of [620, 1180]) {
            env.window.width = width;
            result.interact(() => result.renderer.update(h(Example)));
            findOne(result.root, byId('instance-1'), 'same detail');
            assert.equal(findAll(result.root, byId('tablet-primary')).length, width === 620 ? 0 : 1);
        }
    } finally { result.unmount(); }
});
