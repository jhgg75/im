const NOTIFICATION_PERMISSION_KEY = 'messageNotificationEnabled';

export async function ensureNotificationPermission() {
    // #ifdef H5
    if (typeof window === 'undefined' || !('Notification' in window)) {
        return false;
    }

    if (Notification.permission === 'granted') {
        uni.setStorageSync(NOTIFICATION_PERMISSION_KEY, true);
        return true;
    }

    if (Notification.permission === 'denied') {
        return false;
    }

    const permission = await Notification.requestPermission();
    const granted = permission === 'granted';
    uni.setStorageSync(NOTIFICATION_PERMISSION_KEY, granted);
    return granted;
    // #endif

    // #ifdef APP-PLUS
    uni.setStorageSync(NOTIFICATION_PERMISSION_KEY, true);
    return true;
    // #endif

    return false;
}

export async function notifyIncomingMessage(payload) {
    // The server evaluates mute preferences for each recipient. All clients share this gate.
    if (payload?.shouldNotify !== true) return;
    const title = payload.senderName || '新消息';
    const body = payload.content || '收到一条新消息';

    // #ifdef H5
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        return;
    }

    const granted = await ensureNotificationPermission();
    if (!granted || typeof window === 'undefined' || !('Notification' in window)) {
        return;
    }

    const notification = new Notification(title, {
        body,
        tag: payload.conversationId || payload.id,
        renotify: true
    });

    notification.onclick = () => {
        window.focus();
        notification.close();
    };
    return;
    // #endif

    // #ifdef APP-PLUS
    if (typeof plus !== 'undefined' && plus.push) {
        plus.push.createMessage(body, JSON.stringify(payload), {
            title,
            cover: false
        });
    }
    // #endif
}
