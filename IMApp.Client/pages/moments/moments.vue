<template>
    <view class="page-shell">
        <scroll-view
            class="moment-scroll"
            scroll-y
            :refresher-enabled="true"
            :refresher-triggered="refreshing"
            @refresherrefresh="refreshTimeline"
            @scrolltolower="loadMore"
        >
            <view class="cover">
                <view class="cover-shade"></view>
                <view class="cover-nav" :style="{ paddingTop: statusBarHeight + 'px' }">
                    <text class="back-icon" @click="goBack">‹</text>
                    <view class="camera-wrap" @click="openPublishSheet">
                        <text v-if="unreadCount > 0" class="camera-badge">{{ unreadCount > 99 ? '99+' : unreadCount }}</text>
                        <text class="camera-icon"></text>
                    </view>
                </view>
                <view class="profile-card">
                    <text class="profile-name">{{ currentUser.nickname || currentUser.username || '我' }}</text>
                    <view class="profile-avatar">
                        <image v-if="currentUser.avatar" class="avatar-image" :src="currentUser.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(currentUser.nickname || currentUser.username) }}</text>
                    </view>
                </view>
            </view>

            <view v-if="unreadCount > 0" class="notice-card" @click="openNotifications">
                <view class="notice-avatar">
                    <text>{{ unreadCount > 99 ? '99+' : unreadCount }}</text>
                </view>
                <text class="notice-text">新的朋友圈互动</text>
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
            <view v-else-if="!moments.length" class="empty-state">暂无动态，点右上角相机发表第一条。</view>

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
                        <button class="more-btn" @click="toggleActionMenu(item)">••</button>
                    </view>

                    <view v-if="activeActionMomentId === item.id" class="action-popover">
                        <button class="popover-btn" :class="{ liked: item.isLikedByMe }" @click="toggleLike(item)">
                            {{ item.isLikedByMe ? '取消' : '赞' }}
                        </button>
                        <view class="popover-divider"></view>
                        <button class="popover-btn" @click="toggleCommentBox(item)">评论</button>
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
            statusBarHeight: 24,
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
        this.statusBarHeight = info.statusBarHeight || 24;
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
                itemList: ['拍摄', '从手机相册选择'],
                success: ({ tapIndex }) => {
                    uni.navigateTo({
                        url: `/pages/moments/compose?source=${tapIndex === 0 ? 'camera' : 'album'}`
                    });
                }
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
    min-height: 100vh;
    background: #050505;
}

.moment-scroll {
    height: 100vh;
    background: #050505;
}

.cover {
    position: relative;
    height: 650rpx;
    background:
        linear-gradient(180deg, rgba(6, 21, 32, 0.12), rgba(5, 5, 5, 0.22) 42%, #050505 100%),
        linear-gradient(145deg, #13364a 0%, #1b2b32 40%, #0a0c10 78%),
        radial-gradient(circle at 20% 70%, rgba(65, 125, 154, 0.7), transparent 34%);
    overflow: visible;
}

.cover::after {
    content: '';
    position: absolute;
    left: -20%;
    right: -20%;
    bottom: 120rpx;
    height: 120rpx;
    background: rgba(255, 255, 255, 0.08);
    filter: blur(22rpx);
    transform: rotate(-5deg);
}

.cover-shade {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.36);
}

.cover-nav {
    position: relative;
    z-index: 2;
    height: 96rpx;
    padding-left: 36rpx;
    padding-right: 36rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.back-icon {
    color: rgba(255, 255, 255, 0.58);
    font-size: 72rpx;
    line-height: 1;
}

.camera-wrap {
    position: relative;
    width: 66rpx;
    height: 66rpx;
    display: flex;
    align-items: center;
    justify-content: center;
}

.camera-icon {
    width: 42rpx;
    height: 30rpx;
    border-radius: 6rpx;
    background: rgba(255, 255, 255, 0.58);
    position: relative;
}

.camera-icon::before {
    content: '';
    position: absolute;
    width: 18rpx;
    height: 8rpx;
    left: 12rpx;
    top: -7rpx;
    border-radius: 5rpx 5rpx 0 0;
    background: rgba(255, 255, 255, 0.58);
}

.camera-icon::after {
    content: '';
    position: absolute;
    width: 14rpx;
    height: 14rpx;
    left: 14rpx;
    top: 8rpx;
    border-radius: 50%;
    border: 3rpx solid rgba(0, 0, 0, 0.34);
}

.camera-badge {
    position: absolute;
    right: -4rpx;
    top: 4rpx;
    z-index: 2;
    min-width: 30rpx;
    height: 30rpx;
    padding: 0 8rpx;
    border-radius: 16rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 17rpx;
    line-height: 30rpx;
    text-align: center;
}

.profile-card {
    position: absolute;
    right: 34rpx;
    bottom: -48rpx;
    z-index: 3;
    display: flex;
    align-items: center;
}

.profile-name {
    max-width: 360rpx;
    margin-right: 22rpx;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: rgba(255, 255, 255, 0.72);
    font-size: 34rpx;
    font-weight: 600;
    text-shadow: 0 2rpx 10rpx rgba(0, 0, 0, 0.55);
}

.profile-avatar {
    width: 116rpx;
    height: 116rpx;
    border-radius: 8rpx;
    border: 4rpx solid rgba(255, 255, 255, 0.12);
    background: linear-gradient(180deg, #62d78a, #39bd6c);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 42rpx;
    overflow: hidden;
}

.avatar,
.mini-avatar {
    flex: 0 0 auto;
    border-radius: 8rpx;
    background: linear-gradient(180deg, #2d3238, #171a1d);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    color: #fff;
    font-weight: 600;
}

.avatar {
    width: 82rpx;
    height: 82rpx;
    margin-right: 22rpx;
    font-size: 30rpx;
}

.mini-avatar {
    width: 50rpx;
    height: 50rpx;
    margin-right: 16rpx;
    font-size: 21rpx;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.notice-card {
    width: 420rpx;
    height: 70rpx;
    margin: 74rpx auto 18rpx;
    border-radius: 36rpx;
    background: #1b1b1b;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 10rpx 28rpx rgba(0, 0, 0, 0.28);
}

.notice-avatar {
    min-width: 38rpx;
    height: 38rpx;
    padding: 0 10rpx;
    margin-right: 14rpx;
    border-radius: 20rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 18rpx;
    line-height: 38rpx;
    text-align: center;
}

.notice-text {
    color: #dadada;
    font-size: 25rpx;
}

.notification-panel {
    margin: 18rpx 28rpx;
    border-radius: 10rpx;
    background: #171717;
    overflow: hidden;
}

.notification-empty {
    padding: 28rpx;
    color: #777;
    text-align: center;
    font-size: 24rpx;
}

.notification-row {
    min-height: 82rpx;
    padding: 14rpx 18rpx;
    border-bottom: 1rpx solid #252525;
    display: flex;
    align-items: center;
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
    color: #c8c8c8;
    font-size: 25rpx;
}

.notification-preview {
    margin-top: 4rpx;
    color: #737373;
    font-size: 22rpx;
}

.unread-dot {
    width: 13rpx;
    height: 13rpx;
    margin-left: 12rpx;
    border-radius: 50%;
    background: var(--wx-danger);
}

.moment-row {
    position: relative;
    display: flex;
    padding: 28rpx 28rpx 22rpx;
    border-bottom: 1rpx solid #141414;
    background: #050505;
}

.moment-main {
    flex: 1;
    min-width: 0;
}

.moment-name {
    display: block;
    margin-bottom: 10rpx;
    color: #65789b;
    font-size: 28rpx;
    font-weight: 600;
}

.moment-content {
    display: block;
    color: #cfcfcf;
    font-size: 29rpx;
    line-height: 1.55;
    word-break: break-word;
}

.image-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8rpx;
    margin-top: 16rpx;
    max-width: 500rpx;
}

.image-count-1 {
    grid-template-columns: 300rpx;
}

.image-count-2 {
    grid-template-columns: repeat(2, 190rpx);
}

.moment-image {
    width: 100%;
    aspect-ratio: 1;
    background: #171717;
}

.moment-foot {
    margin-top: 14rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.moment-time {
    color: #666;
    font-size: 22rpx;
}

.more-btn {
    width: 54rpx;
    height: 36rpx;
    border-radius: 6rpx;
    background: #1d2229;
    color: #8e9ab0;
    font-size: 18rpx;
    line-height: 30rpx;
    letter-spacing: 0;
}

.action-popover {
    position: absolute;
    right: 86rpx;
    top: 142rpx;
    z-index: 5;
    height: 70rpx;
    border-radius: 8rpx;
    background: #25282f;
    display: flex;
    align-items: center;
    box-shadow: 0 8rpx 22rpx rgba(0, 0, 0, 0.38);
}

.action-popover::after {
    content: '';
    position: absolute;
    right: -12rpx;
    top: 24rpx;
    width: 0;
    height: 0;
    border-top: 10rpx solid transparent;
    border-bottom: 10rpx solid transparent;
    border-left: 14rpx solid #25282f;
}

.popover-btn {
    width: 118rpx;
    height: 70rpx;
    color: #e4e4e4;
    font-size: 26rpx;
    line-height: 70rpx;
}

.popover-btn.liked {
    color: #ff7b7b;
}

.popover-divider {
    width: 1rpx;
    height: 34rpx;
    background: #3b3e45;
}

.social-box {
    margin-top: 12rpx;
    padding: 10rpx 14rpx;
    background: #111318;
}

.likes-line {
    display: flex;
    align-items: center;
    gap: 8rpx;
}

.likes-icon,
.likes-text,
.comment-name {
    color: #6e80a1;
}

.likes-icon {
    font-size: 21rpx;
}

.likes-text,
.comment-row {
    font-size: 24rpx;
    line-height: 1.55;
}

.comment-list {
    margin-top: 6rpx;
}

.comment-content {
    color: #c8c8c8;
}

.comment-editor {
    display: flex;
    align-items: center;
    gap: 12rpx;
    margin-top: 14rpx;
    padding: 10rpx;
    border-radius: 8rpx;
    background: #151515;
}

.comment-input {
    flex: 1;
    height: 58rpx;
    padding: 0 18rpx;
    border-radius: 6rpx;
    background: #202020;
    color: #e6e6e6;
    font-size: 25rpx;
}

.comment-send {
    height: 58rpx;
    padding: 0 22rpx;
    border-radius: 6rpx;
    background: var(--wx-brand);
    color: #fff;
    font-size: 24rpx;
    line-height: 58rpx;
}

.comment-send[disabled] {
    background: #315a3f;
}

.empty-state,
.load-state {
    padding: 64rpx 28rpx;
    color: #666;
    text-align: center;
    font-size: 25rpx;
}
</style>
