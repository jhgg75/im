const NOTIFICATION_PERMISSION_KEY = 'messageNotificationEnabled';
const MEDIA_PREVIEWS = { 2: '[图片]', 3: '[文件]', 4: '[语音]', 5: '[视频]' };

export function formatMessagePreview(type, content) {
    return MEDIA_PREVIEWS[Number(type)] || (typeof content === 'string' ? content.replace(/\s+/g, ' ').trim() : '');
}

export function notifyIncomingFriendRequest(payload) {
    if (payload?.isNewRequest !== true) return Promise.resolve();
    return notifyIncomingMessage({ shouldNotify: true, senderName: '新的好友申请', content: '你收到了一条新的好友申请' }, '');
}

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

export async function notifyIncomingMessage(payload, desktopSender = payload?.senderName) {
    // The server evaluates mute preferences for each recipient. All clients share this gate.
    if (payload?.shouldNotify !== true) return;
    const title = payload.senderName || '新消息';
    const body = formatMessagePreview(payload.type, payload.content) || '收到一条新消息';

    // #ifdef H5
    // The desktop host owns taskbar/tray attention, including on the HTTP trial site.
    if (typeof window !== 'undefined') window.imDesktop?.notifyIncomingMessage(desktopSender, desktopSender ? body : '');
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
