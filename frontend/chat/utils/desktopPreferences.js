import { readonly, ref } from 'vue';

const fontSize = ref(14);
const sendShortcut = ref('enter');
export const desktopFontSize = readonly(fontSize);
export const desktopSendShortcut = readonly(sendShortcut);

export function initializeDesktopPreferences() {
    const savedSize = Number(uni.getStorageSync('im-desktop-font-size'));
    fontSize.value = Number.isInteger(savedSize) && savedSize >= 12 && savedSize <= 20 ? savedSize : 14;
    sendShortcut.value = uni.getStorageSync('im-desktop-send-shortcut') === 'modifier-enter' ? 'modifier-enter' : 'enter';
    applyFontSize();
}

function applyFontSize() {
    // #ifdef H5
    document.documentElement.style.setProperty('--im-chat-font-size', `${fontSize.value}px`);
    // #endif
}

export function setDesktopFontSize(value) {
    const size = Number(value);
    if (!Number.isInteger(size) || size < 12 || size > 20) return;
    fontSize.value = size;
    uni.setStorageSync('im-desktop-font-size', size);
    applyFontSize();
}

export function setDesktopSendShortcut(value) {
    if (value !== 'enter' && value !== 'modifier-enter') return;
    sendShortcut.value = value;
    uni.setStorageSync('im-desktop-send-shortcut', value);
}
