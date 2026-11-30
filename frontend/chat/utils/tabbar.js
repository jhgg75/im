import { conversationBadgeCount } from './conversationUnread.js';
import { formatMessagePreview } from './notifications.js';
import { getTimeValue } from './time.js';

export function syncConversationBadges(conversations) {
    const items = conversations || [];
    // #ifdef H5
    const desktop = typeof window !== 'undefined' ? window.imDesktop : undefined;
    if (desktop?.setUnreadSummary) {
        const unread = items.filter(item => Number(item.unreadCount) > 0 && (!item.isMuted || item.hasUnreadMention))
            .sort((left, right) => getTimeValue(right.lastMessageTime) - getTimeValue(left.lastMessageTime));
        const total = unread.reduce((sum, item) => sum + Number(item.unreadCount), 0);
        const latest = unread[0];
        desktop.setUnreadSummary(total, latest?.lastMessageSenderName || '',
            formatMessagePreview(latest?.lastMessageType, latest?.lastMessageContent), unread.map(item => ({
                id: item.id, title: item.title, unreadCount: Number(item.unreadCount), type: item.type,
                avatar: item.avatar, avatarMembers: (item.avatarMembers || []).slice(0, 9).map(person => ({
                    displayName: person.displayName || person.nickname || person.username || '', avatar: person.avatar || ''
                })), isMuted: item.isMuted, hasUnreadMention: item.hasUnreadMention
            })));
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
        // #ifdef H5
        if (typeof window !== 'undefined') window.imDesktop?.setPendingFriends?.(pendingFriendCount);
        // #endif
        tasks.push(updateBadge(1, pendingFriendCount));
    }
    if (typeof momentNotificationCount === 'number') {
        tasks.push(updateBadge(2, momentNotificationCount));
    }

    return Promise.all(tasks);
}
