<template>
    <view class="discover-page safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="headline title">发现</text>
        </view>

        <view class="menu-group">
            <view class="menu-row" @click="openMoments">
                <view class="menu-icon moments-icon">
                    <text v-for="dot in 7" :key="dot" class="lens-dot" :class="`lens-dot-${dot}`"></text>
                </view>
                <text class="menu-title">朋友圈</text>
                <view class="row-tail">
                    <text v-if="momentUnreadCount > 0" class="row-badge">{{ momentUnreadCount > 99 ? '99+' : momentUnreadCount }}</text>
                    <text class="chevron">›</text>
                </view>
            </view>
        </view>

        <view class="menu-group">
            <view class="menu-row" @click="showComingSoon('扫一扫')">
                <view class="menu-icon scan-icon">
                    <text class="scan-line scan-line-a"></text>
                    <text class="scan-line scan-line-b"></text>
                </view>
                <text class="menu-title">扫一扫</text>
                <view class="row-tail">
                    <text class="chevron">›</text>
                </view>
            </view>
        </view>

        <view class="menu-group">
            <view class="menu-row" @click="showComingSoon('小程序')">
                <view class="menu-icon mini-icon">
                    <text class="mini-loop"></text>
                    <text class="mini-dot"></text>
                </view>
                <text class="menu-title">小程序</text>
                <view class="row-tail">
                    <text class="chevron">›</text>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { momentApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            momentUnreadCount: 0
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 24;
        this.handleMomentsRefresh = (payload = {}) => {
            if (typeof payload.unreadNotificationCount === 'number') {
                this.momentUnreadCount = payload.unreadNotificationCount;
                syncTabBarBadges({
                    momentNotificationCount: this.momentUnreadCount
                });
            }
            this.loadMomentStats();
        };
        uni.$on('moments-notification-refresh', this.handleMomentsRefresh);
    },
    onShow() {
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
        },

        showComingSoon(name) {
            showToast(`${name}暂未开放`);
        }
    }
};
</script>

<style lang="scss" scoped>
.discover-page {
    min-height: 100vh;
    background: #111;
    color: #d8d8d8;
}

.top-bar {
    height: 112rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    border-bottom: 1rpx solid #242424;
    background: #111;
}

.title {
    color: #d8d8d8;
    font-size: 34rpx;
}

.menu-group {
    margin-top: 18rpx;
    border-top: 1rpx solid #242424;
    border-bottom: 1rpx solid #242424;
    background: #181818;
}

.menu-row {
    height: 132rpx;
    padding: 0 34rpx;
    display: flex;
    align-items: center;
}

.menu-icon {
    width: 54rpx;
    height: 54rpx;
    margin-right: 34rpx;
    position: relative;
    flex: 0 0 auto;
}

.menu-title {
    flex: 1;
    color: #d4d4d4;
    font-size: 36rpx;
    letter-spacing: 0;
}

.row-tail {
    display: flex;
    align-items: center;
    gap: 14rpx;
}

.row-badge {
    min-width: 34rpx;
    height: 34rpx;
    padding: 0 10rpx;
    border-radius: 18rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 18rpx;
    line-height: 34rpx;
    text-align: center;
}

.chevron {
    color: #555;
    font-size: 64rpx;
    line-height: 1;
}

.moments-icon {
    border-radius: 50%;
    border: 3rpx solid #18a4ff;
}

.lens-dot {
    position: absolute;
    width: 22rpx;
    height: 22rpx;
    left: 50%;
    top: 50%;
    margin-left: -11rpx;
    margin-top: -11rpx;
    border-radius: 50%;
    transform-origin: 11rpx 11rpx;
}

.lens-dot-1 { background: #f95a4a; transform: translate(0, -18rpx); }
.lens-dot-2 { background: #ffbe2e; transform: rotate(51deg) translate(0, -18rpx); }
.lens-dot-3 { background: #74cf3f; transform: rotate(102deg) translate(0, -18rpx); }
.lens-dot-4 { background: #19c4a5; transform: rotate(153deg) translate(0, -18rpx); }
.lens-dot-5 { background: #2c9df4; transform: rotate(204deg) translate(0, -18rpx); }
.lens-dot-6 { background: #7157f6; transform: rotate(255deg) translate(0, -18rpx); }
.lens-dot-7 { background: #f05fc8; transform: rotate(306deg) translate(0, -18rpx); }

.scan-icon::before,
.scan-icon::after {
    content: '';
    position: absolute;
    border: 4rpx solid #0aa7ff;
    border-radius: 12rpx;
}

.scan-icon::before {
    width: 38rpx;
    height: 22rpx;
    left: 1rpx;
    top: 9rpx;
    border-right: 0;
}

.scan-icon::after {
    width: 34rpx;
    height: 22rpx;
    right: 0;
    bottom: 8rpx;
    border-left: 0;
}

.scan-line {
    position: absolute;
    height: 4rpx;
    border-radius: 4rpx;
    background: #0aa7ff;
}

.scan-line-a {
    width: 30rpx;
    left: 12rpx;
    top: 18rpx;
    transform: rotate(12deg);
}

.scan-line-b {
    width: 28rpx;
    right: 8rpx;
    bottom: 17rpx;
    transform: rotate(12deg);
}

.mini-loop {
    position: absolute;
    inset: 5rpx;
    border: 4rpx solid #7b61ff;
    border-radius: 50%;
}

.mini-loop::before {
    content: '';
    position: absolute;
    width: 20rpx;
    height: 20rpx;
    left: 10rpx;
    top: 10rpx;
    border: 4rpx solid #7b61ff;
    border-radius: 50%;
    background: #181818;
}

.mini-dot {
    position: absolute;
    width: 8rpx;
    height: 8rpx;
    left: 23rpx;
    top: 23rpx;
    border-radius: 50%;
    background: #7b61ff;
}
</style>
