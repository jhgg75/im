import { readonly, ref } from 'vue';
import { getWebLayout, subscribeWebLayout } from './webLayout.js';

const STORAGE_KEY = 'im-appearance';
const palettes = {
    light: { background: '#f7f9fd', text: '#596984', active: '#2458d3', border: 'black' },
    dark: { background: '#151e2d', text: '#9baec9', active: '#82aaff', border: 'white' }
};
const themeMode = ref('light');
let stopAppearanceLayout;

export const appearanceMode = readonly(themeMode);

export function initializeAppearance() {
    themeMode.value = uni.getStorageSync(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    // #ifdef H5
    stopAppearanceLayout?.();
    stopAppearanceLayout = subscribeWebLayout(syncAppearanceChrome);
    // #endif
    syncAppearanceChrome();
}

export function disposeAppearance() {
    stopAppearanceLayout?.();
    stopAppearanceLayout = undefined;
}

export function setAppearanceMode(mode) {
    if (mode !== 'light' && mode !== 'dark') {
        return;
    }
    uni.setStorageSync(STORAGE_KEY, mode);
    themeMode.value = mode;
    syncAppearanceChrome();
}

export function syncAppearanceChrome() {
    let palette = palettes[themeMode.value];

    // #ifdef H5
    if (typeof document !== 'undefined') {
        const desktop = getWebLayout().desktop;
        if (desktop) {
            palette = themeMode.value === 'dark'
                ? { ...palette, background: '#151e2d', active: '#64d7a0' }
                : { background: '#e0e0e0', text: '#777777', active: '#15ac70', border: 'black' };
        }
        ['chat', 'contacts', 'discover', 'profile'].forEach((name, index) => {
            uni.setTabBarItem?.({
                index,
                selectedIconPath: `/static/tabbar/${name}-selected-${desktop ? 'green' : 'blue'}.svg`,
                fail: () => {}
            });
        });
        document.documentElement.dataset.imTheme = themeMode.value;
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.background);
    }
    // #endif

    // Native runtimes may reject this call on a non-tab page. It is also applied when each page shows.
    uni.setTabBarStyle?.({
        backgroundColor: palette.background,
        color: palette.text,
        selectedColor: palette.active,
        borderStyle: palette.border,
        fail: () => {}
    });
}
