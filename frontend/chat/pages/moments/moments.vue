<template>
    <view class="page-shell" :class="appThemeClass">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <button class="icon-btn back-btn" aria-label="返回" @click="goBack">
                    <text class="back-icon" aria-hidden="true"></text>
                </button>
                <text class="headline page-title">朋友圈</text>
                <view class="nav-actions">
                    <button class="icon-btn" aria-label="朋友圈互动" :aria-expanded="showNotifications" @click="openNotifications">
                        <text class="notice-icon" aria-hidden="true"></text>
                        <text v-if="unreadCount > 0" class="nav-badge">{{ unreadCount > 99 ? '99+' : unreadCount }}</text>
                    </button>
                    <button class="icon-btn" aria-label="发表动态" @click="openPublishSheet">
                        <text class="camera-icon" aria-hidden="true"></text>
                    </button>
                </view>
            </view>
        </view>

        <scroll-view
            class="moment-scroll"
            scroll-y
            refresher-enabled
            refresher-background="transparent"
            :refresher-triggered="refreshing"
            @refresherrefresh="refreshTimeline"
            @scrolltolower="loadMore"
        >
            <view class="timeline">
                <view class="cover">
                    <view class="profile-card">
                        <text class="profile-name">{{ currentUser.nickname || currentUser.username || '我' }}</text>
                        <view class="profile-avatar">
                            <image v-if="currentUser.avatar" class="avatar-image" :src="currentUser.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(currentUser.nickname || currentUser.username) }}</text>
                        </view>
                    </view>
                </view>

                <view v-if="showNotifications" class="notification-panel">
                    <view v-if="!notifications.length" class="notification-empty">暂无新的互动</view>
                    <view v-for="item in notifications" :key="item.id" class="notification-row">
                        <view class="mini-avatar">
                            <image v-if="item.actorAvatar" class="avatar-image" :src="item.actorAvatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(item.actorNickname || item.actorUsername) }}</text>
                        </view>
                        <view class="notification-main">
                            <text class="notification-title">{{ item.actorNickname || item.actorUsername }} {{ item.typeText }}</text>
                            <text class="notification-preview">{{ item.commentContent || item.momentPreview }}</text>
                        </view>
                        <text v-if="!item.isRead" class="unread-dot"></text>
                    </view>
                </view>

                <view v-if="loading && !moments.length" class="empty-state">正在加载朋友圈...</view>
                <view v-else-if="!moments.length" class="empty-state">
                    <text>暂无动态</text>
                    <button class="empty-action" @click="openCompose()">发表动态</button>
                </view>

                <view v-for="item in moments" :key="item.id" class="moment-row">
                    <view class="avatar moment-avatar">
                        <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.nickname || item.username) }}</text>
                    </view>
                    <view class="moment-main">
                        <text class="moment-name">{{ item.nickname || item.username }}</text>
                        <text v-if="item.content" class="moment-content">{{ item.content }}</text>

                        <view v-if="item.images && item.images.length" class="image-grid" :class="`image-count-${Math.min(item.images.length, 3)}`">
                            <image v-for="image in item.images" :key="image" class="moment-image" :src="image" mode="aspectFill" />
                        </view>

                        <view class="moment-foot">
                            <text class="moment-time">{{ formatTime(item.createdAt) }}</text>
                            <button
                                class="more-btn"
                                aria-label="动态操作"
                                :aria-expanded="activeActionMomentId === item.id"
                                @click="toggleActionMenu(item)"
                            >···</button>
                            <view v-if="activeActionMomentId === item.id" class="action-popover">
                                <button class="popover-btn" :class="{ liked: item.isLikedByMe }" @click="toggleLike(item)">
                                    {{ item.isLikedByMe ? '取消赞' : '赞' }}
                                </button>
                                <view class="popover-divider"></view>
                                <button class="popover-btn" @click="toggleCommentBox(item)">评论</button>
                            </view>
                        </view>

                        <view v-if="(item.likes && item.likes.length) || (item.comments && item.comments.length)" class="social-box">
                            <view v-if="item.likes && item.likes.length" class="likes-line">
                                <text class="likes-icon">♥</text>
                                <text class="likes-text">{{ item.likes.map((like) => like.nickname || like.username).join('、') }}</text>
                            </view>
                            <view v-if="item.comments && item.comments.length" class="comment-list">
                                <view v-for="comment in item.comments" :key="comment.id" class="comment-row">
                                    <text class="comment-name">{{ comment.nickname || comment.username }}：</text>
                                    <text class="comment-content">{{ comment.content }}</text>
                                </view>
                            </view>
                        </view>

                        <view v-if="commentingMomentId === item.id" class="comment-editor">
                            <input
                                v-model.trim="commentDraft"
                                class="comment-input"
                                maxlength="200"
                                confirm-type="send"
                                placeholder="评论"
                                @confirm="sendComment(item)"
                            />
                            <button class="comment-send" :disabled="commenting || !commentDraft" @click="sendComment(item)">发送</button>
                        </view>
                    </view>
                </view>

                <view v-if="moments.length" class="load-state">
                    <text v-if="loadingMore">加载中...</text>
                    <text v-else-if="!hasMore">没有更多动态了</text>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { momentApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { parseAppDate } from '@/utils/time.js';

export default {
    data() {
        return {
            statusBarHeight: 0,
            currentUser: {},
            moments: [],
            notifications: [],
            unreadCount: 0,
            showNotifications: false,
            activeActionMomentId: '',
            page: 1,
            pageSize: 20,
            hasMore: true,
            loading: false,
            loadingMore: false,
            refreshing: false,
            commentingMomentId: '',
            commentDraft: '',
            commenting: false
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.currentUser = getUserInfo() || {};
        this.handleMomentNotification = (payload = {}) => {
            if (typeof payload.unreadNotificationCount === 'number') {
                this.unreadCount = payload.unreadNotificationCount;
                syncTabBarBadges({
                    momentNotificationCount: this.unreadCount
                });
            }
            this.loadNotifications();
        };
        signalr.start().catch((error) => console.error('朋友圈实时连接失败', error));
        uni.$on('moments-notification-refresh', this.handleMomentNotification);
        this.handleMomentsRefresh = () => this.refreshTimeline(false);
        uni.$on('moments-refresh', this.handleMomentsRefresh);
    },
    onShow() {
        this.bootstrap();
    },
    onUnload() {
        if (this.handleMomentNotification) {
            uni.$off('moments-notification-refresh', this.handleMomentNotification);
        }
        if (this.handleMomentsRefresh) {
            uni.$off('moments-refresh', this.handleMomentsRefresh);
        }
    },
    methods: {
        async bootstrap() {
            await Promise.all([
                this.refreshTimeline(false),
                this.loadStats(),
                this.loadNotifications()
            ]);
        },

        async refreshTimeline(showRefresh = true) {
            if (this.loading) {
                return;
            }

            this.refreshing = !!showRefresh;
            this.loading = true;
            this.page = 1;

            try {
                const items = await momentApi.getTimeline(this.page, this.pageSize);
                this.moments = items || [];
                this.hasMore = (items || []).length >= this.pageSize;
            } catch (error) {
                console.error('加载朋友圈失败', error);
                showToast(error.message || '加载朋友圈失败');
            } finally {
                this.loading = false;
                this.refreshing = false;
            }
        },

        async loadMore() {
            if (!this.hasMore || this.loadingMore || this.loading) {
                return;
            }

            this.loadingMore = true;

            try {
                const nextPage = this.page + 1;
                const items = await momentApi.getTimeline(nextPage, this.pageSize);
                this.moments = [...this.moments, ...(items || [])];
                this.page = nextPage;
                this.hasMore = (items || []).length >= this.pageSize;
            } catch (error) {
                console.error('加载更多朋友圈失败', error);
                showToast(error.message || '加载更多失败');
            } finally {
                this.loadingMore = false;
            }
        },

        openPublishSheet() {
            uni.showActionSheet({
                itemList: ['写文字', '拍摄', '从手机相册选择'],
                success: ({ tapIndex }) => this.openCompose(['', 'camera', 'album'][tapIndex])
            });
        },

        openCompose(source = '') {
            uni.navigateTo({
                url: source ? `/pages/moments/compose?source=${source}` : '/pages/moments/compose'
            });
        },

        toggleActionMenu(item) {
            this.activeActionMomentId = this.activeActionMomentId === item.id ? '' : item.id;
        },

        async toggleLike(item) {
            try {
                const updated = await momentApi.toggleLike(item.id);
                this.replaceMoment(updated);
                this.activeActionMomentId = '';
            } catch (error) {
                console.error('点赞朋友圈失败', error);
                showToast(error.message || '操作失败');
            }
        },

        toggleCommentBox(item) {
            this.activeActionMomentId = '';
            if (this.commentingMomentId === item.id) {
                this.commentingMomentId = '';
                this.commentDraft = '';
                return;
            }

            this.commentingMomentId = item.id;
            this.commentDraft = '';
        },

        async sendComment(item) {
            if (!this.commentDraft || this.commenting) {
                return;
            }

            this.commenting = true;

            try {
                const comment = await momentApi.comment(item.id, {
                    content: this.commentDraft
                });
                item.comments = [...(item.comments || []), comment];
                item.commentCount = (item.commentCount || 0) + 1;
                this.commentDraft = '';
                this.commentingMomentId = '';
            } catch (error) {
                console.error('评论朋友圈失败', error);
                showToast(error.message || '评论失败');
            } finally {
                this.commenting = false;
            }
        },

        async loadStats() {
            try {
                const stats = await momentApi.getStats();
                this.unreadCount = stats?.unreadNotificationCount || 0;
                await syncTabBarBadges({
                    momentNotificationCount: this.unreadCount
                });
            } catch (error) {
                console.error('加载朋友圈红点失败', error);
            }
        },

        async loadNotifications() {
            try {
                this.notifications = await momentApi.getNotifications();
            } catch (error) {
                console.error('加载朋友圈提醒失败', error);
            }
        },

        async openNotifications() {
            this.showNotifications = !this.showNotifications;

            if (this.showNotifications && this.unreadCount > 0) {
                try {
                    await momentApi.markNotificationsRead();
                    this.unreadCount = 0;
                    uni.$emit('moments-notification-refresh', {
                        unreadNotificationCount: 0
                    });
                    await syncTabBarBadges({
                        momentNotificationCount: 0
                    });
                    await this.loadNotifications();
                } catch (error) {
                    console.error('朋友圈提醒已读失败', error);
                }
            }
        },

        replaceMoment(updated) {
            const index = this.moments.findIndex((item) => item.id === updated.id);
            if (index >= 0) {
                this.moments.splice(index, 1, updated);
            }
        },

        goBack() {
            uni.navigateBack({
                fail: () => {
                    uni.switchTab({
                        url: '/pages/discover/discover'
                    });
                }
            });
        },

        formatTime(value) {
            const date = parseAppDate(value);
            if (!date || Number.isNaN(date.getTime())) {
                return '';
            }

            const now = new Date();
            const diff = Math.max(0, now.getTime() - date.getTime());
            if (diff < 60000) {
                return '刚刚';
            }

            if (diff < 3600000) {
                return `${Math.floor(diff / 60000)}分钟前`;
            }

            if (diff < 86400000) {
                return `${Math.floor(diff / 3600000)}小时前`;
            }

            return `${date.getMonth() + 1}月${date.getDate()}日`;
        },

        getAvatarText(name) {
            return (name || '?').slice(0, 1).toUpperCase();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--wx-bg);
    color: var(--wx-text);
}

.top-bar {
    flex: 0 0 auto;
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.top-bar-inner {
    max-width: 660px;
    min-height: 100rpx;
    margin: 0 auto;
    padding-inline: 20rpx;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
}

.page-title {
    font-size: 33rpx;
    line-height: 1.3;
}

.nav-actions {
    display: flex;
    justify-content: flex-end;
}

.icon-btn {
    width: 82rpx;
    height: 82rpx;
    min-width: 38px;
    min-height: 38px;
    flex: 0 0 auto;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16rpx;
    color: var(--wx-text);
}

.icon-btn:active,
.more-btn:active,
.popover-btn:active {
    background: var(--wx-pressed);
}

.icon-btn:focus-visible,
.more-btn:focus-visible,
.popover-btn:focus-visible,
.comment-send:focus-visible,
.empty-action:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: 2px;
}

.back-icon {
    width: 19rpx;
    height: 19rpx;
    border-bottom: 4rpx solid currentColor;
    border-left: 4rpx solid currentColor;
    transform: translateX(5rpx) rotate(45deg);
}

.notice-icon,
.camera-icon {
    display: block;
    position: relative;
    border: 3rpx solid currentColor;
}

.notice-icon {
    width: 32rpx;
    height: 26rpx;
    border-radius: 8rpx;
}

.notice-icon::after {
    content: '';
    position: absolute;
    bottom: -6rpx;
    left: 5rpx;
    width: 8rpx;
    height: 8rpx;
    border-right: 3rpx solid currentColor;
    border-bottom: 3rpx solid currentColor;
    transform: rotate(45deg);
    background: var(--wx-nav);
}

.camera-icon {
    width: 35rpx;
    height: 27rpx;
    border-radius: 6rpx;
}

.camera-icon::before {
    content: '';
    position: absolute;
    width: 13rpx;
    height: 6rpx;
    left: 8rpx;
    top: -7rpx;
    border-radius: 4rpx 4rpx 0 0;
    background: currentColor;
}

.camera-icon::after {
    content: '';
    position: absolute;
    width: 9rpx;
    height: 9rpx;
    left: 7rpx;
    top: 3rpx;
    border-radius: 50%;
    border: 3rpx solid currentColor;
}

.nav-badge {
    position: absolute;
    right: 0;
    top: 0;
    z-index: 1;
    min-width: 30rpx;
    padding: 3rpx 8rpx;
    border-radius: 18rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 19rpx;
    line-height: 1.3;
    text-align: center;
}

.moment-scroll {
    flex: 1;
    height: 0;
    min-height: 0;
}

.timeline {
    max-width: 660px;
    min-height: 100%;
    margin: 0 auto;
    padding: 24rpx 32rpx calc(28rpx + env(safe-area-inset-bottom));
}

.cover {
    min-height: 282rpx;
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    padding: 26rpx;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 24rpx;
    background:
        radial-gradient(ellipse at 20% 6%, var(--wx-accent-muted) 4%, transparent 68%),
        linear-gradient(155deg, var(--wx-card) 8%, var(--wx-card-muted) 58%, var(--wx-accent-muted));
}

.profile-card {
    display: flex;
    align-items: center;
    gap: 18rpx;
    max-width: 100%;
}

.profile-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--wx-text);
    font-size: 34rpx;
    font-weight: 650;
}

.profile-avatar,
.avatar,
.mini-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    overflow: hidden;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-weight: 650;
}

.profile-avatar {
    width: 108rpx;
    height: 108rpx;
    border: 4rpx solid var(--wx-card);
    border-radius: 18rpx;
    font-size: 40rpx;
}

.avatar {
    width: 78rpx;
    height: 78rpx;
    margin-right: 20rpx;
    border-radius: 14rpx;
    font-size: 30rpx;
}

.mini-avatar {
    width: 54rpx;
    height: 54rpx;
    margin-right: 16rpx;
    border-radius: 11rpx;
    font-size: 22rpx;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.notification-panel {
    margin-top: 20rpx;
    overflow: hidden;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 18rpx;
    background: var(--wx-card);
}

.notification-empty {
    padding: 28rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}

.notification-row {
    min-height: 88rpx;
    padding: 15rpx 20rpx;
    display: flex;
    align-items: center;
}

.notification-row + .notification-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.notification-main {
    flex: 1;
    min-width: 0;
}

.notification-title,
.notification-preview {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.notification-title {
    color: var(--wx-text);
    font-size: 26rpx;
}

.notification-preview {
    margin-top: 5rpx;
    color: var(--wx-text-2);
    font-size: 23rpx;
}

.unread-dot {
    width: 13rpx;
    height: 13rpx;
    margin-left: 12rpx;
    border-radius: 50%;
    background: var(--wx-danger);
}

.moment-row {
    display: flex;
    margin-top: 20rpx;
    padding: 25rpx 24rpx;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 20rpx;
    background: var(--wx-card);
}

.moment-main {
    flex: 1;
    min-width: 0;
}

.moment-name {
    display: block;
    margin-bottom: 7rpx;
    color: var(--wx-link);
    font-size: 29rpx;
    font-weight: 650;
}

.moment-content {
    display: block;
    color: var(--wx-text);
    font-size: 30rpx;
    line-height: 1.55;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.image-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8rpx;
    margin-top: 16rpx;
    max-width: 520rpx;
}

.image-count-1 {
    max-width: 320rpx;
    grid-template-columns: minmax(0, 1fr);
}

.image-count-2 {
    max-width: 420rpx;
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

.moment-image {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    border-radius: 10rpx;
    background: var(--wx-card-muted);
}

.moment-foot {
    position: relative;
    margin-top: 12rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.moment-time {
    color: var(--wx-text-2);
    font-size: 23rpx;
}

.more-btn {
    width: 68rpx;
    height: 54rpx;
    border-radius: 11rpx;
    background: var(--wx-card-muted);
    color: var(--wx-link);
    font-size: 34rpx;
    font-weight: 650;
    line-height: 54rpx;
}

.action-popover {
    position: absolute;
    right: 78rpx;
    top: 50%;
    z-index: 2;
    display: flex;
    align-items: center;
    border: 1rpx solid var(--wx-line);
    border-radius: 12rpx;
    background: var(--wx-card-muted);
    box-shadow: var(--wx-shadow);
    transform: translateY(-50%);
}

.popover-btn {
    min-width: 103rpx;
    height: 64rpx;
    padding: 0 14rpx;
    border-radius: inherit;
    color: var(--wx-text);
    font-size: 25rpx;
    line-height: 64rpx;
}

.popover-btn.liked {
    color: var(--wx-danger);
}

.popover-divider {
    width: 1rpx;
    height: 30rpx;
    background: var(--wx-line);
}

.social-box {
    margin-top: 14rpx;
    padding: 12rpx 14rpx;
    border-radius: 12rpx;
    background: var(--wx-card-muted);
}

.likes-line {
    display: flex;
    align-items: baseline;
    gap: 9rpx;
}

.likes-icon,
.likes-text,
.comment-name {
    color: var(--wx-link);
}

.likes-icon {
    font-size: 22rpx;
}

.likes-text,
.comment-row {
    font-size: 25rpx;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.likes-line + .comment-list {
    margin-top: 8rpx;
    padding-top: 9rpx;
    border-top: 1rpx solid var(--wx-line);
}

.comment-content {
    color: var(--wx-text);
}

.comment-editor {
    margin-top: 14rpx;
    display: flex;
    align-items: center;
    gap: 12rpx;
}

.comment-input {
    min-width: 0;
    flex: 1;
    height: 64rpx;
    padding: 0 16rpx;
    border: 1rpx solid var(--wx-line);
    border-radius: 10rpx;
    background: var(--wx-input);
    color: var(--wx-text);
    font-size: 26rpx;
}

.comment-send,
.empty-action {
    flex: 0 0 auto;
    min-height: 60rpx;
    padding: 0 20rpx;
    border-radius: 10rpx;
    background: var(--wx-brand);
    color: var(--wx-on-brand);
    font-size: 25rpx;
    line-height: 60rpx;
}

.comment-send[disabled] {
    background: var(--wx-card-muted);
    color: var(--wx-text-3);
}

.empty-state,
.load-state {
    padding: 54rpx 20rpx 36rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}

.empty-action {
    width: max-content;
    margin: 22rpx auto 0;
}
</style>
