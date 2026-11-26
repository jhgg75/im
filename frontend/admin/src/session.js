import { ref } from 'vue';

const storageKey = 'im-admin-session';
let expiresTimer;

function readSession() {
    try {
        const value = JSON.parse(sessionStorage.getItem(storageKey));
        return value?.token && Date.parse(value.expiresAt) > Date.now() ? value : null;
    } catch {
        return null;
    }
}

export const session = ref(readSession());
export const sessionNotice = ref('');

function scheduleExpiry() {
    clearTimeout(expiresTimer);
    if (session.value) {
        const remainingMs = Math.max(0, Date.parse(session.value.expiresAt) - Date.now());
        expiresTimer = setTimeout(() => endSession('会话已过期，请重新登录'), remainingMs);
    }
}

export function beginSession(account) {
    session.value = account;
    sessionNotice.value = '';
    try {
        sessionStorage.setItem(storageKey, JSON.stringify(account));
    } catch {
        // The current tab can still operate with the in-memory session.
    }
    scheduleExpiry();
}

export function endSession(notice = '') {
    sessionNotice.value = notice;
    session.value = null;
    clearTimeout(expiresTimer);
    try {
        sessionStorage.removeItem(storageKey);
    } catch {
        // The in-memory session has already ended.
    }
}

scheduleExpiry();
