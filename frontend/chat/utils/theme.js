import { readonly, ref } from 'vue';
import { getWebLayout, subscribeWebLayout } from './webLayout.js';

const STORAGE_KEY = 'im-appearance';
const palettes = {
    light: { background: '#ededed', text: '#666666', active: '#15ac70', border: 'black' },
    dark: { background: '#2f2f30', text: '#929296', active: '#15ac70', border: 'white' },
    wecom: { background: '#f5f7fa', text: '#75879b', active: '#2785f5', border: 'black' }
};
const appearanceChoices = ['light', 'dark', 'system', 'wecom'];
const themeMode = ref('light');
const themePreference = ref('light');
let stopAppearanceLayout;
let systemAppearance;

export const appearanceMode = readonly(themeMode);
export const appearancePreference = readonly(themePreference);

function applyAppearancePreference() {
    themeMode.value = themePreference.value === 'system' ? (systemAppearance?.matches ? 'dark' : 'light') : themePreference.value;
    syncAppearanceChrome();
}

export function initializeAppearance() {
    const saved = uni.getStorageSync(STORAGE_KEY);
    themePreference.value = appearanceChoices.includes(saved) ? saved : 'light';
    // #ifdef H5
    stopAppearanceLayout?.();
    stopAppearanceLayout = subscribeWebLayout(syncAppearanceChrome);
    systemAppearance?.removeEventListener?.('change', applyAppearancePreference);
    systemAppearance = window.matchMedia?.('(prefers-color-scheme: dark)');
    systemAppearance?.addEventListener?.('change', applyAppearancePreference);
    // #endif
    applyAppearancePreference();
}

export function disposeAppearance() {
    stopAppearanceLayout?.();
    stopAppearanceLayout = undefined;
    systemAppearance?.removeEventListener?.('change', applyAppearancePreference);
    systemAppearance = undefined;
}

export function setAppearanceMode(mode) {
    if (!appearanceChoices.includes(mode)) {
        return;
    }
    uni.setStorageSync(STORAGE_KEY, mode);
    themePreference.value = mode;
    applyAppearancePreference();
}

export function syncAppearanceChrome() {
    let palette = palettes[themeMode.value];

    // #ifdef H5
    if (typeof document !== 'undefined') {
        const desktop = getWebLayout().desktop;
        if (desktop && themeMode.value !== 'wecom') {
            palette = themeMode.value === 'dark'
                ? { ...palette, background: '#252526' }
                : { ...palette, background: '#e7e9e9' };
        }
        document.documentElement.dataset.imTheme = themeMode.value;
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.background);
        window.imDesktop?.setAppearance?.(themeMode.value);
    }
    // #endif

    // Native runtimes may reject this call on a non-tab page. It is also applied when each page shows.
    ['chat', 'contacts', 'discover', 'profile'].forEach((name, index) => {
        uni.setTabBarItem?.({
            index,
            selectedIconPath: `/static/tabbar/${name}-selected-${themeMode.value === 'wecom' ? 'blue' : 'green'}.svg`,
            fail: () => {}
        });
    });
    uni.setTabBarStyle?.({
        backgroundColor: palette.background,
        color: palette.text,
        selectedColor: palette.active,
        borderStyle: palette.border,
        fail: () => {}
    });
}
