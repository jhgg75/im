<template>
    <view class="discover-page safe-bottom" :class="appThemeClass">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <text class="headline title">发现</text>
            </view>
        </view>

        <view class="content">
            <button
                class="menu-row"
                :aria-label="momentUnreadCount ? `朋友圈，${momentUnreadCount} 条新互动` : '朋友圈'"
                @click="openMoments"
            >
                <view class="moments-icon" aria-hidden="true">
                    <view class="lens"></view>
                </view>
                <view class="menu-main">
                    <text class="menu-title">朋友圈</text>
                    <text class="menu-description">查看好友动态</text>
                </view>
                <text v-if="momentUnreadCount > 0" class="row-badge" aria-hidden="true">
                    {{ momentUnreadCount > 99 ? '99+' : momentUnreadCount }}
                </text>
                <text class="chevron" aria-hidden="true"></text>
            </button>
        </view>
    </view>
</template>

<script>
// #ifdef H5
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
// #endif
import { momentApi } from '@/utils/api.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { syncAppearanceChrome } from '@/utils/theme.js';

export default {
    // #ifdef H5
    components: { DesktopRailProfile },
    // #endif
    data() {
        return {
            statusBarHeight: 0,
            momentUnreadCount: 0
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.handleMomentsRefresh = (payload = {}) => {
            if (typeof payload.unreadNotificationCount === 'number') {
                this.momentUnreadCount = payload.unreadNotificationCount;
                syncTabBarBadges({
                    momentNotificationCount: this.momentUnreadCount
                });
                return;
            }
            this.loadMomentStats();
        };
        uni.$on('moments-notification-refresh', this.handleMomentsRefresh);
    },
    onShow() {
        this.$nextTick(syncAppearanceChrome);
        this.loadMomentStats();
    },
    onUnload() {
        if (this.handleMomentsRefresh) {
            uni.$off('moments-notification-refresh', this.handleMomentsRefresh);
        }
    },
    methods: {
        async loadMomentStats() {
            try {
                const stats = await momentApi.getStats();
                this.momentUnreadCount = stats?.unreadNotificationCount || 0;
                await syncTabBarBadges({
                    momentNotificationCount: this.momentUnreadCount
                });
            } catch (error) {
                console.error('加载发现页朋友圈红点失败', error);
            }
        },

        openMoments() {
            uni.navigateTo({
                url: '/pages/moments/moments'
            });
        }
    }
};
</script>

<style lang="scss" scoped>
.discover-page {
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--wx-bg);
    color: var(--wx-text);
}

.top-bar {
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.top-bar-inner,
.content {
    max-width: 620px;
    margin: 0 auto;
    padding-inline: 32rpx;
}

.top-bar-inner {
    min-height: 108rpx;
    display: flex;
    align-items: center;
}

.title {
    font-size: 44rpx;
    line-height: 1.18;
}

.content {
    padding-top: 24rpx;
    padding-bottom: 40rpx;
}

.menu-row {
    width: 100%;
    min-height: 132rpx;
    display: flex;
    align-items: center;
    gap: 24rpx;
    padding: 22rpx 28rpx;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 22rpx;
    background: var(--wx-card);
    text-align: left;
    line-height: 1.3;
}

.menu-row:active {
    background: var(--wx-pressed);
}

.menu-row:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: 2px;
}

.moments-icon {
    width: 76rpx;
    height: 76rpx;
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 20rpx;
    background: var(--wx-accent-muted);
}

.lens {
    position: relative;
    width: 44rpx;
    height: 44rpx;
    border-radius: 50%;
    background: conic-gradient(
        #198dff 0deg 60deg, #745fdd 60deg 120deg,
        #e46d89 120deg 180deg, #ff9c48 180deg 240deg,
        #d4a83a 240deg 300deg, #11a974 300deg
    );
}

.lens::after {
    content: '';
    position: absolute;
    inset: 13rpx;
    border-radius: 50%;
    background: var(--wx-accent-muted);
}

.menu-main {
    flex: 1;
    min-width: 0;
}

.menu-title,
.menu-description {
    display: block;
}

.menu-title {
    color: var(--wx-text);
    font-size: 32rpx;
    font-weight: 600;
}

.menu-description {
    margin-top: 6rpx;
    color: var(--wx-text-2);
    font-size: 25rpx;
}

.row-badge {
    min-width: 34rpx;
    padding: 3rpx 10rpx;
    border-radius: 18rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 21rpx;
    line-height: 1.3;
    text-align: center;
}

.chevron {
    width: 13rpx;
    height: 13rpx;
    flex: 0 0 auto;
    border-right: 3rpx solid var(--wx-text-3);
    border-top: 3rpx solid var(--wx-text-3);
    transform: rotate(45deg);
    margin-right: 4rpx;
}
</style>
