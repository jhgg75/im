import { conversationBadgeCount } from './conversationUnread.js';
import { formatMessagePreview } from './notifications.js';
import { getTimeValue } from './time.js';

export function syncConversationBadges(conversations) {
    const items = conversations || [];
    // #ifdef H5
    const desktop = typeof window !== 'undefined' ? window.imDesktop : undefined;
    if (desktop?.setUnreadSummary) {
        let total = 0;
        let latest = null;
        for (const item of items) {
            const count = Number(item.unreadCount) || 0;
            if (count <= 0) continue;
            total += count;
            if (!latest || getTimeValue(item.lastMessageTime) > getTimeValue(latest.lastMessageTime)) latest = item;
        }
        desktop.setUnreadSummary(total, latest?.lastMessageSenderName || '',
            formatMessagePreview(latest?.lastMessageType, latest?.lastMessageContent));
    }
    // #endif
    return syncTabBarBadges({ unreadCount: conversationBadgeCount(items) });
}

export function syncTabBarBadges({ unreadCount, pendingFriendCount, momentNotificationCount } = {}) {
    const updateBadge = (index, count) => {
        const action = count > 0 ? uni.setTabBarBadge : uni.removeTabBarBadge;
        const options = count > 0
            ? { index, text: count > 99 ? '99+' : String(count) }
            : { index };

        return new Promise((resolve) => {
            try {
                action({
                    ...options,
                    success: resolve,
                    fail: (error) => {
                        const message = error?.errMsg || '';
                        if (!message.includes('not TabBar page')) {
                            console.warn('同步 tabbar 徽标失败', error);
                        }
                        resolve();
                    }
                });
            } catch (error) {
                const message = error?.errMsg || error?.message || '';
                if (!message.includes('not TabBar page')) {
                    console.warn('同步 tabbar 徽标失败', error);
                }
                resolve();
            }
        });
    };

    const tasks = [];
    if (typeof unreadCount === 'number') {
        tasks.push(updateBadge(0, unreadCount));
    }
    if (typeof pendingFriendCount === 'number') {
        tasks.push(updateBadge(1, pendingFriendCount));
    }
    if (typeof momentNotificationCount === 'number') {
        tasks.push(updateBadge(2, momentNotificationCount));
    }

    return Promise.all(tasks);
}
