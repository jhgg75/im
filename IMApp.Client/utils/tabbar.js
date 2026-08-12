export function syncTabBarBadges({ unreadCount = 0, pendingFriendCount = 0 } = {}) {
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

    return Promise.all([
        updateBadge(0, unreadCount),
        updateBadge(1, pendingFriendCount)
    ]);
}
