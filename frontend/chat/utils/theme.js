import { readonly, ref } from 'vue';

const STORAGE_KEY = 'im-appearance';
const palettes = {
    light: { background: '#f6f6f6', text: '#626262', active: '#00793e', border: 'black' },
    dark: { background: '#1b1b1b', text: '#adadad', active: '#58d592', border: 'white' }
};
const themeMode = ref('light');

export const appearanceMode = readonly(themeMode);

export function initializeAppearance() {
    themeMode.value = uni.getStorageSync(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    syncAppearanceChrome();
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
    const palette = palettes[themeMode.value];

    // #ifdef H5
    if (typeof document !== 'undefined') {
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
