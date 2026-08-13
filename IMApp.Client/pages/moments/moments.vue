<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="nav-btn" @click="goBack">返回</text>
            <text class="headline title">朋友圈</text>
            <text class="nav-btn nav-placeholder">返回</text>
        </view>

        <scroll-view
            class="moment-scroll"
            scroll-y
            :refresher-enabled="true"
            :refresher-triggered="refreshing"
            @refresherrefresh="refreshTimeline"
            @scrolltolower="loadMore"
        >
            <view class="composer">
                <view class="avatar">
                    <image v-if="currentUser.avatar" class="avatar-image" :src="currentUser.avatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(currentUser.nickname || currentUser.username) }}</text>
                </view>
                <view class="composer-main">
                    <textarea
                        v-model.trim="draft"
                        class="composer-input"
                        maxlength="500"
                        auto-height
                        placeholder="这一刻的想法..."
                    />
                    <view class="composer-foot">
                        <text class="composer-count">{{ draft.length }}/500</text>
                        <button class="publish-btn" :disabled="publishing || !draft" @click="publishMoment">
                            {{ publishing ? '发布中' : '发布' }}
                        </button>
                    </view>
                </view>
            </view>

            <view v-if="unreadCount > 0" class="notice-bar" @click="openNotifications">
                <view class="notice-dot">{{ unreadCount > 99 ? '99+' : unreadCount }}</view>
                <text class="notice-text">有新的点赞或评论</text>
                <text class="notice-arrow">查看</text>
            </view>

            <view v-if="showNotifications" class="notification-panel">
                <view v-if="!notifications.length" class="notification-empty">暂无新的互动</view>
                <view v-for="item in notifications" :key="item.id" class="notification-row">
                    <view class="mini-avatar">
                        <image v-if="item.actorAvatar" class="avatar-image" :src="item.actorAvatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.actorNickname || item.actorUsername) }}</text>
                    </view>
                    <view class="notification-main">
                        <text class="notification-text">
                            <text class="notification-name">{{ item.actorNickname || item.actorUsername }}</text>
                            {{ item.typeText }}
                        </text>
                        <text class="notification-preview">{{ item.commentContent || item.momentPreview }}</text>
                    </view>
                    <text v-if="!item.isRead" class="unread-dot"></text>
                </view>
            </view>

            <view v-if="loading && !moments.length" class="empty-state">正在加载朋友圈...</view>
            <view v-else-if="!moments.length" class="empty-state">暂无动态，发布第一条朋友圈吧</view>

            <view v-for="item in moments" :key="item.id" class="moment-card">
                <view class="avatar moment-avatar">
                    <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(item.nickname || item.username) }}</text>
                </view>
                <view class="moment-main">
                    <view class="moment-head">
                        <text class="headline moment-name">{{ item.nickname || item.username }}</text>
                        <text class="moment-time">{{ formatTime(item.createdAt) }}</text>
                    </view>
                    <text class="moment-content">{{ item.content }}</text>

                    <view v-if="item.images && item.images.length" class="image-grid">
                        <image v-for="image in item.images" :key="image" class="moment-image" :src="image" mode="aspectFill" />
                    </view>

                    <view class="moment-actions">
                        <button class="action-btn" :class="{ active: item.isLikedByMe }" @click="toggleLike(item)">
                            <text class="heart">{{ item.isLikedByMe ? '♥' : '♡' }}</text>
                            <text>{{ item.likeCount || 0 }}</text>
                        </button>
                        <button class="action-btn" @click="toggleCommentBox(item)">
                            <text class="comment-icon"></text>
                            <text>{{ item.commentCount || 0 }}</text>
                        </button>
                    </view>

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

                    <view v-if="commentingMomentId === item.id" class="comment-editor">
                        <input
                            v-model.trim="commentDraft"
                            class="comment-input"
                            maxlength="200"
                            confirm-type="send"
                            placeholder="评论"
                            @confirm="sendComment(item)"
                        />
                        <button class="comment-send" :disabled="commenting || !commentDraft" @click="sendComment(item)">
                            发送
                        </button>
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
import { parseAppDate } from '@/utils/time.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            currentUser: {},
            draft: '',
            moments: [],
            notifications: [],
            unreadCount: 0,
            showNotifications: false,
            page: 1,
            pageSize: 20,
            hasMore: true,
            loading: false,
            loadingMore: false,
            refreshing: false,
            publishing: false,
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
            }
            this.loadNotifications();
        };
        signalr.start().catch((error) => console.error('朋友圈实时连接失败', error));
        uni.$on('moments-notification-refresh', this.handleMomentNotification);
    },
    onShow() {
        this.bootstrap();
    },
    onUnload() {
        if (this.handleMomentNotification) {
            uni.$off('moments-notification-refresh', this.handleMomentNotification);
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

        async publishMoment() {
            if (!this.draft || this.publishing) {
                return;
            }

            this.publishing = true;

            try {
                const created = await momentApi.create({
                    content: this.draft,
                    images: []
                });
                this.moments = [created, ...this.moments];
                this.draft = '';
                showToast('已发布', 'success');
            } catch (error) {
                console.error('发布朋友圈失败', error);
                showToast(error.message || '发布失败');
            } finally {
                this.publishing = false;
            }
        },

        async toggleLike(item) {
            try {
                const updated = await momentApi.toggleLike(item.id);
                this.replaceMoment(updated);
            } catch (error) {
                console.error('点赞朋友圈失败', error);
                showToast(error.message || '操作失败');
            }
        },

        toggleCommentBox(item) {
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
                        url: '/pages/contacts/contacts'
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

            return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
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
    background: #ededed;
}

.top-bar {
    height: 92rpx;
    padding: 0 28rpx;
    background: #ededed;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.title {
    font-size: 34rpx;
}

.nav-btn {
    min-width: 72rpx;
    color: #576b95;
    font-size: 28rpx;
}

.nav-placeholder {
    opacity: 0;
}

.moment-scroll {
    height: calc(100vh - 92rpx);
}

.composer,
.moment-card,
.notification-panel {
    background: #fff;
}

.composer {
    display: flex;
    padding: 28rpx 28rpx 22rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.avatar,
.mini-avatar {
    flex: 0 0 auto;
    border-radius: 12rpx;
    background: linear-gradient(180deg, #67d98d, #39bd6c);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    color: #fff;
    font-weight: 600;
}

.avatar {
    width: 78rpx;
    height: 78rpx;
    margin-right: 20rpx;
    font-size: 30rpx;
}

.mini-avatar {
    width: 54rpx;
    height: 54rpx;
    margin-right: 16rpx;
    font-size: 22rpx;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.composer-main,
.moment-main,
.notification-main {
    flex: 1;
    min-width: 0;
}

.composer-input {
    width: 100%;
    min-height: 92rpx;
    color: var(--wx-text);
    font-size: 29rpx;
    line-height: 1.55;
}

.composer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 14rpx;
}

.composer-count {
    color: var(--wx-text-3);
    font-size: 22rpx;
}

.publish-btn,
.comment-send {
    height: 58rpx;
    padding: 0 28rpx;
    border-radius: 10rpx;
    background: var(--wx-brand);
    color: #fff;
    font-size: 25rpx;
    line-height: 58rpx;
}

.publish-btn[disabled],
.comment-send[disabled] {
    background: #b8ddc1;
}

.notice-bar {
    height: 84rpx;
    margin: 18rpx 0;
    padding: 0 28rpx;
    background: #fff;
    display: flex;
    align-items: center;
}

.notice-dot {
    min-width: 38rpx;
    height: 38rpx;
    padding: 0 10rpx;
    border-radius: 20rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 20rpx;
    line-height: 38rpx;
    text-align: center;
}

.notice-text {
    flex: 1;
    margin-left: 16rpx;
    color: var(--wx-text);
    font-size: 27rpx;
}

.notice-arrow {
    color: #576b95;
    font-size: 24rpx;
}

.notification-panel {
    margin-bottom: 18rpx;
}

.notification-empty {
    padding: 30rpx;
    color: var(--wx-text-3);
    text-align: center;
    font-size: 24rpx;
}

.notification-row {
    min-height: 82rpx;
    padding: 14rpx 28rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);
    display: flex;
    align-items: center;
}

.notification-text,
.notification-preview {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.notification-text {
    color: var(--wx-text);
    font-size: 26rpx;
}

.notification-name,
.comment-name {
    color: #576b95;
}

.notification-preview {
    margin-top: 4rpx;
    color: var(--wx-text-3);
    font-size: 22rpx;
}

.unread-dot {
    width: 14rpx;
    height: 14rpx;
    margin-left: 14rpx;
    border-radius: 999rpx;
    background: var(--wx-danger);
}

.moment-card {
    display: flex;
    padding: 28rpx 28rpx 24rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.moment-avatar {
    margin-top: 4rpx;
}

.moment-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18rpx;
    margin-bottom: 10rpx;
}

.moment-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #576b95;
    font-size: 30rpx;
}

.moment-time {
    color: var(--wx-text-3);
    font-size: 22rpx;
}

.moment-content {
    display: block;
    color: var(--wx-text);
    font-size: 29rpx;
    line-height: 1.58;
    word-break: break-word;
}

.image-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8rpx;
    margin-top: 16rpx;
}

.moment-image {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 6rpx;
    background: #f2f2f2;
}

.moment-actions {
    display: flex;
    justify-content: flex-end;
    gap: 18rpx;
    margin-top: 18rpx;
}

.action-btn {
    height: 52rpx;
    min-width: 86rpx;
    padding: 0 18rpx;
    border-radius: 10rpx;
    background: #f6f6f6;
    color: var(--wx-text-2);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8rpx;
    font-size: 24rpx;
}

.action-btn.active {
    color: var(--wx-danger);
}

.heart {
    font-size: 28rpx;
    line-height: 1;
}

.comment-icon {
    width: 24rpx;
    height: 20rpx;
    border: 3rpx solid currentColor;
    border-radius: 6rpx;
    position: relative;
}

.comment-icon::after {
    content: '';
    position: absolute;
    left: 5rpx;
    bottom: -9rpx;
    width: 9rpx;
    height: 9rpx;
    border-left: 3rpx solid currentColor;
    border-bottom: 3rpx solid currentColor;
    transform: rotate(-35deg);
    background: #f6f6f6;
}

.likes-line,
.comment-list {
    margin-top: 12rpx;
    padding: 12rpx 16rpx;
    background: #f7f7f7;
}

.likes-line {
    display: flex;
    align-items: center;
    gap: 8rpx;
}

.likes-icon {
    color: #576b95;
    font-size: 22rpx;
}

.likes-text,
.comment-row {
    color: #576b95;
    font-size: 24rpx;
    line-height: 1.55;
}

.comment-list {
    padding-top: 10rpx;
    padding-bottom: 10rpx;
}

.comment-row + .comment-row {
    margin-top: 6rpx;
}

.comment-content {
    color: var(--wx-text);
}

.comment-editor {
    display: flex;
    align-items: center;
    gap: 14rpx;
    margin-top: 14rpx;
    padding: 14rpx;
    border-radius: 10rpx;
    background: #f7f7f7;
}

.comment-input {
    flex: 1;
    height: 58rpx;
    padding: 0 18rpx;
    border-radius: 8rpx;
    background: #fff;
    color: var(--wx-text);
    font-size: 25rpx;
}

.empty-state,
.load-state {
    padding: 48rpx 28rpx;
    color: var(--wx-text-3);
    text-align: center;
    font-size: 25rpx;
}
</style>
