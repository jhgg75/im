<template>
    <view class="discover-page safe-bottom" :class="[appThemeClass, { desktop, 'mobile-discover': !desktop }]">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view v-if="desktopFeedReady" v-show="desktop" class="desktop-discovery">
            <view class="desktop-discovery-sidebar">
                <view class="desktop-discovery-title">{{ $ui('发现') }}</view>
                <button class="desktop-discovery-item selected" aria-current="page" @tap="refreshDesktopFeed">
                    <view class="desktop-moments-icon" aria-hidden="true"></view>
                    <text>{{ $ui('朋友圈') }}</text>
                    <text v-if="momentUnreadCount" class="desktop-moment-count">{{ momentUnreadCount > 99 ? '99+' : momentUnreadCount }}</text>
                </button>
            </view>
            <MomentsFeed ref="feed" :desktop="desktop" :active="feedActive && desktop" :show-back="false" @unread-change="momentUnreadCount = $event" />
        </view>
        <template v-if="!desktop">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <text class="headline title">{{ $ui('发现') }}</text>
            </view>
        </view>

        <view class="content">
            <button
                class="menu-row"
                :aria-label="momentUnreadCount ? $ui('朋友圈，{n0} 条新互动', { n0: (momentUnreadCount) }) : $ui('朋友圈')"
                @click="openMoments"
            >
                <view class="moments-icon" aria-hidden="true">
                    <view class="lens"></view>
                </view>
                <view class="menu-main">
                    <text class="menu-title">{{ $ui('朋友圈') }}</text>
                    <text class="menu-description">{{ $ui('查看好友动态') }}</text>
                </view>
                <text v-if="momentUnreadCount > 0" class="row-badge" aria-hidden="true">
                    {{ momentUnreadCount > 99 ? '99+' : momentUnreadCount }}
                </text>
                <view v-else-if="hasUnseenMoments" class="moments-new-dot" :aria-label="$ui('有好友新动态')"></view>
                <text class="chevron" aria-hidden="true"></text>
            </button>
        </view>
        </template>
    </view>
</template>

<script>
// #ifdef H5
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
// #endif
import { momentApi } from '@/utils/api.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { syncAppearanceChrome } from '@/utils/theme.js';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';
import MomentsFeed from '@/components/moments/MomentsFeed.vue';

export default {
    components: {
        MomentsFeed,
        // #ifdef H5
        DesktopRailProfile
        // #endif
    },
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            desktopFeedReady: false,
            momentUnreadCount: 0,
            feedActive: false,
            hasUnseenMoments: false
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.updateWindowLayout(info.windowWidth);
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(() => this.updateWindowLayout());
        // #endif
        this.handleMomentsRefresh = (payload = {}) => {
            if (typeof payload.unreadNotificationCount === 'number') {
                this.statsRevision = (this.statsRevision || 0) + 1;
                this.momentUnreadCount = payload.unreadNotificationCount;
                if (typeof payload.hasUnseenMoments === 'boolean') this.hasUnseenMoments = payload.hasUnseenMoments;
                syncTabBarBadges({
                    momentNotificationCount: this.momentUnreadCount,
                    hasUnseenMoments: this.hasUnseenMoments
                });
                return;
            }
            this.loadMomentStats();
        };
        uni.$on('moments-notification-refresh', this.handleMomentsRefresh);
    },
    onShow() {
        this.feedActive = true;
        this.$nextTick(syncAppearanceChrome);
        if (this.desktop) {
            this.$refs.feed?.bootstrap();
        } else {
            this.loadMomentStats();
        }
    },
    onHide() {
        this.feedActive = false;
        this.$refs.feed?.closeNotifications();
    },
    onResize({ size }) {
        this.updateWindowLayout(size.windowWidth);
    },
    onUnload() {
        this.stopWebLayout?.();
        if (this.handleMomentsRefresh) {
            uni.$off('moments-notification-refresh', this.handleMomentsRefresh);
        }
    },
    methods: {
        updateWindowLayout(width) {
            // #ifdef H5
            this.desktop = getWebLayout().desktop;
            if (this.desktop) this.desktopFeedReady = true;
            // #endif
        },
        refreshDesktopFeed() {
            this.$refs.feed?.refreshTimeline(false);
        },
        async loadMomentStats() {
            const revision = this.statsRevision = (this.statsRevision || 0) + 1;
            try {
                const stats = await momentApi.getStats();
                if (revision !== this.statsRevision) return;
                this.momentUnreadCount = stats?.unreadNotificationCount || 0;
                this.hasUnseenMoments = !!stats?.hasUnseenMoments;
                await syncTabBarBadges({
                    momentNotificationCount: this.momentUnreadCount,
                    hasUnseenMoments: this.hasUnseenMoments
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
.moments-new-dot { width: 8px; height: 8px; flex: 0 0 8px; border-radius: 50%; background: var(--wx-badge); }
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
    background: var(--wx-badge);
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

.desktop-discovery {
    position: fixed;
    inset: 0 0 0 var(--im-desktop-rail, 68px);
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    min-height: 0;
    background: var(--wx-card);
}

.desktop-discovery-sidebar {
    min-width: 0;
    border-right: 1px solid var(--wx-line-soft);
    background: var(--wx-nav);
}

.desktop-discovery-title {
    display: flex;
    align-items: center;
    height: 48px;
    padding: 0 17px;
    color: var(--wx-text);
    font-size: 14px;
}

.desktop-discovery-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 48px;
    margin: 0;
    padding: 0 18px;
    border-radius: 0;
    color: var(--wx-conversation-selected-title);
    background: var(--wx-conversation-selected);
    font-size: 14px;
    font-weight: 400;
    line-height: 1.4;
    text-align: left;
}

.desktop-discovery-item:focus-visible { outline: 2px solid var(--wx-text); outline-offset: -3px; }
.desktop-moments-icon { width: 18px; height: 18px; flex: 0 0 18px; background: currentColor; mask: url('/static/icons/aperture.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/aperture.svg') center / contain no-repeat; }
.desktop-moment-count { min-width: 17px; margin-left: auto; padding: 1px 4px; border-radius: 9px; color: #fff; background: var(--wx-badge); font-size: 10px; text-align: center; }
</style>
