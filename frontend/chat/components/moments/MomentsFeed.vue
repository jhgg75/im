<template>
    <view class="page-shell" :class="[appThemeClass, { desktop, 'moment-detail': !!momentId }]" @tap="handleSurfaceTap">
        <MomentsFeed v-if="detailMomentId" :key="detailMomentId" class="moment-detail-view" :moment-id="detailMomentId" :desktop="desktop" @detail-back="detailMomentId = ''" @detail-changed="replaceMoment" />
        <view v-show="!detailMomentId" class="top-bar" :style="{ paddingTop: desktop ? '0px' : statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <view class="nav-start"><button v-if="showBack" class="icon-btn back-btn" :aria-label="$ui('返回')" @tap="goBack"><text class="back-icon" aria-hidden="true"></text></button></view>
                <text class="headline page-title">{{ feedTitle }}</text>
                <view class="nav-actions">
                    <button v-if="desktop" class="icon-btn" role="button" :aria-label="$ui('刷新朋友圈')" :aria-busy="loading || refreshing || refreshAnimating" :aria-disabled="loading || refreshing || refreshAnimating" :disabled="loading || refreshing || refreshAnimating" @tap="refreshFromButton">
                        <view class="refresh-icon" :class="{ rotating: refreshAnimating }" aria-hidden="true"></view>
                    </button>
                    <button v-if="!userId && !momentId" class="icon-btn" :aria-label="$ui('朋友圈互动')" :aria-expanded="showNotifications" @tap.stop="openNotifications">
                        <text class="notice-icon" aria-hidden="true"></text>
                        <text v-if="unreadCount > 0" class="nav-badge">{{ unreadCount > 99 ? '99+' : unreadCount }}</text>
                    </button>
                    <button v-if="canPublishHere" class="icon-btn" :aria-label="$ui('发表动态')" :disabled="publishingMoment" @click="openPublishSheet">
                        <text class="camera-icon" aria-hidden="true"></text>
                    </button>
                </view>
            </view>
        </view>

        <MomentNotifications
            v-if="desktop && showNotifications"
            :items="notifications"
            :loading="loadingNotifications"
            :error="notificationsError"
            :has-more="notificationHasMore"
            :loading-more="loadingMoreNotifications"
            :more-error="notificationsMoreError"
            :unread-count="unreadCount"
            :locating-id="locatingNotificationId"
            :marking-read="markingNotificationsRead"
            :format-time="formatTime"
            @close="closeNotifications"
            @refresh="loadNotifications"
            @load-more="loadMoreNotifications"
            @mark-read="markNotificationsRead"
            @select="locateNotification"
        />
        <MomentComposerDialog v-if="showPublishDialog" v-show="desktop" @close="showPublishDialog = false" @publishing-change="publishingMoment = $event" @published="handlePublishedMoment" />

        <scroll-view
            v-show="!detailMomentId"
            class="moment-scroll"
            scroll-y
            refresher-enabled
            refresher-background="transparent"
            :refresher-triggered="refreshing"
            :scroll-into-view="scrollIntoView"
            scroll-with-animation
            @refresherrefresh="refreshTimeline"
            @scrolltolower="loadMore"
        >
            <view class="timeline">
                <view v-if="!desktop" class="cover">
                    <view class="profile-card">
                        <text class="profile-name">{{ currentUser.nickname || currentUser.username || $ui('我') }}</text>
                        <view class="profile-avatar">
                            <image v-if="currentUser.avatar" class="avatar-image" :src="currentUser.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(currentUser.nickname || currentUser.username) }}</text>
                        </view>
                    </view>
                </view>

                <view v-if="!desktop && showNotifications" class="notification-panel">
                    <LoadingSkeleton v-if="loadingNotifications && !notifications.length" :label="$ui('正在加载朋友圈互动')" :rows="3" />
                    <view v-else-if="notificationsError" class="notification-empty"><text>{{ notificationsError }}</text><button class="empty-action" @tap="loadNotifications">{{ $ui('重新加载') }}</button></view>
                    <view v-else-if="!notifications.length" class="notification-empty">{{ $ui('暂无新的互动') }}</view>
                    <view v-for="item in notifications" :key="item.id" class="notification-row">
                        <view class="mini-avatar">
                            <image v-if="item.actorAvatar" class="avatar-image" :src="item.actorAvatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(item.actorNickname || item.actorUsername) }}</text>
                        </view>
                        <view class="notification-main">
                            <text class="notification-title">{{ item.actorNickname || item.actorUsername }} {{ item.typeText }}</text>
                            <EmojiText class="notification-preview" :text="item.commentContent || item.momentPreview" />
                        </view>
                        <text v-if="!item.isRead" class="unread-dot"></text>
                    </view>
                </view>

                <LoadingSkeleton v-if="loading && !moments.length" variant="moments" :rows="3" :label="$ui('正在加载朋友圈')" />
                <view v-else-if="timelineError" class="empty-state"><text>{{ timelineError }}</text><button class="empty-action" @tap="refreshTimeline(false)">{{ $ui('重新加载') }}</button></view>
                <view v-else-if="!moments.length" class="empty-state">
                    <text>{{ $ui('暂无动态') }}</text>
                    <button v-if="canPublishHere" class="empty-action empty-publish-action" :disabled="publishingMoment" @click="openCompose()">{{ $ui('发表动态') }}</button>
                </view>

                <view v-for="item in moments" :id="momentElementId(item.id)" :key="item.id" class="moment-row" :class="{ 'moment-highlighted': desktop && highlightedMomentId === item.id }">
                    <view class="avatar moment-avatar">
                        <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.nickname || item.username) }}</text>
                    </view>
                    <view class="moment-main">
                        <text class="moment-name">{{ item.nickname || item.username }}</text>
                        <EmojiText v-if="item.content" class="moment-content" :text="item.content" />

                        <view v-if="item.images && item.images.length" class="image-grid" :class="`image-count-${item.images.length}`">
                            <ProgressiveImage v-for="(image, index) in item.images" :key="`${item.id}:${index}`" class="moment-image" :src="image" :cache-key="`moment:${item.id}:${index}`" :created-at="item.createdAt" :image-width="item.imageSizes?.[index]?.width" :image-height="item.imageSizes?.[index]?.height" :auto-size="item.images.length === 1" :mode="item.images.length === 1 ? 'aspectFit' : 'aspectFill'" @error="refreshImageLinks(item)" @tap="previewImages(item, index)" />
                        </view>

                        <view class="moment-foot">
                            <text class="moment-time">{{ $ui(formatTime(item.createdAt)) }}</text>
                            <text v-if="item.userId === currentUserId && Number(item.visibility) > 0" class="moment-visibility">{{ $ui(momentAudienceLabel(item.visibility)) }}</text>
                            <button
                                class="more-btn"
                                :aria-label="$ui('动态操作')"
                                :aria-expanded="activeActionMomentId === item.id"
                                @tap.stop="toggleActionMenu(item)"
                            >···</button>
                            <view v-if="activeActionMomentId === item.id" class="action-popover" @tap.stop>
                                <button class="popover-btn" :class="{ liked: item.isLikedByMe }" :disabled="likingMomentIds.includes(item.id)" @tap="toggleLike(item)">
                                    <view class="social-action-icon heart-outline" aria-hidden="true"></view><text>{{ item.isLikedByMe ? $ui('取消赞') : $ui('赞') }}</text>
                                </button>
                                <view class="popover-divider"></view>
                                <button class="popover-btn" @tap="toggleCommentBox(item)"><view class="social-action-icon comment-outline" aria-hidden="true"></view><text>{{ $ui('评论') }}</text></button>
                            </view>
                        </view>

                        <view v-if="(item.likes && item.likes.length) || (item.comments && item.comments.length)" class="social-box">
                            <view v-if="item.likes && item.likes.length" class="likes-line">
                                <view v-if="momentId" class="detail-social-icon heart-outline" aria-hidden="true"></view>
                                <text v-else class="likes-icon">♥</text>
                                <view v-if="momentId" class="detail-like-avatars"><view v-for="like in item.likes" :key="like.userId" class="detail-social-avatar" :title="like.nickname || like.username"><image v-if="like.avatar" :src="like.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(like.nickname || like.username) }}</text></view></view>
                                <text v-else class="likes-text">{{ item.likes.map((like) => like.nickname || like.username).join('、') }}</text>
                            </view>
                            <view v-if="item.comments && item.comments.length" class="comment-list">
                                <view v-if="momentId" class="detail-social-icon comment-outline detail-comment-icon" aria-hidden="true"></view>
                                <view v-for="comment in item.comments" :id="commentElementId(comment.id)" :key="comment.id" class="comment-row" :class="{ 'comment-row-replyable': desktop, 'comment-highlighted': desktop && highlightedCommentId === comment.id }" :role="desktop ? 'button' : undefined" :tabindex="desktop ? 0 : undefined" @tap.stop="desktop && replyToComment(item, comment)" @keydown.enter.prevent="desktop && replyToComment(item, comment)">
                                    <template v-if="momentId">
                                        <view class="detail-social-avatar"><image v-if="comment.avatar" :src="comment.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(comment.nickname || comment.username) }}</text></view>
                                        <view class="detail-comment-main"><view class="detail-comment-heading"><text class="comment-name">{{ comment.nickname || comment.username }}</text><text class="detail-comment-time">{{ $ui(formatTime(comment.createdAt)) }}</text></view><view class="detail-comment-content"><template v-if="comment.replyToCommentId"><text>{{ $ui('回复') }}</text><text class="comment-name">{{ replyTargetName(comment) }}</text><text>：</text></template><EmojiText :text="comment.content" /></view></view>
                                    </template>
                                    <template v-else>
                                    <text class="comment-name">{{ comment.nickname || comment.username }}</text><template v-if="comment.replyToCommentId"><text class="comment-reply-label">{{ $ui('回复') }}</text><text class="comment-name">{{ replyTargetName(comment) }}</text></template><text>：</text>
                                    <EmojiText class="comment-content" :text="comment.content" />
                                    </template>
                                </view>
                            </view>
                        </view>

                        <view v-if="commentingMomentId === item.id" :id="commentEditorElementId(item.id)" class="comment-editor" @tap.stop>
                            <template v-if="desktop">
                                <view class="comment-editor-head"><text>{{ replyComment ? $ui('回复 {n0}', { n0: (replyComment.nickname || replyComment.username) }) : $ui('发表评论') }}</text><button v-if="replyComment" class="comment-target-reset" :disabled="commenting" @tap="clearReplyTarget">{{ $ui('取消回复') }}</button></view>
                                <textarea v-model.trim="commentDraft" class="comment-textarea" maxlength="500" :disabled="commenting" :placeholder="replyComment ? $ui('回复 {n0}', { n0: (replyComment.nickname || replyComment.username) }) : $ui('评论...')" @input="commentError = ''" />
                                <view class="comment-editor-foot"><text v-if="commentError" class="comment-error" role="alert">{{ commentError }}</text><view class="comment-editor-actions"><button class="comment-cancel" :disabled="commenting" @tap="closeCommentEditor">{{ $ui('取消') }}</button><button class="comment-send" :disabled="commenting || !commentDraft" @tap="sendComment(item)">{{ commenting ? $ui('发送中...') : $ui('发送') }}</button></view></view>
                            </template>
                            <template v-else>
                            <input
                                v-model.trim="commentDraft"
                                class="comment-input"
                                maxlength="500"
                                confirm-type="send"
                                :placeholder="$ui('评论')"
                                :disabled="commenting"
                                @confirm="sendComment(item)"
                            />
                            <button class="comment-send" :disabled="commenting || !commentDraft" @click="sendComment(item)">{{ $ui('发送') }}</button>
                            </template>
                        </view>
                    </view>
                </view>

                <view v-if="moments.length && !momentId" class="load-state">
                    <LoadingSkeleton v-if="loadingMore" variant="inline" :rows="1" :label="$ui('正在加载更多动态')" />
                    <text v-else-if="!hasMore">{{ $ui('没有更多动态了') }}</text>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { showActionSheet } from '@/utils/request.js';
import { translateUi } from '@/utils/i18n.js';

import signalr from '@/utils/signalr.js';
import { momentApi } from '@/utils/api.js';
import { supportsCameraCapture } from '@/utils/mediaPicker.js';
import { momentAudienceLabel } from '@/utils/momentAudience.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import ProgressiveImage from '@/components/ProgressiveImage.vue';
import { parseAppDate } from '@/utils/time.js';
import EmojiText from '@/components/EmojiText.vue';
import MomentNotifications from './MomentNotifications.vue';
import MomentComposerDialog from './MomentComposerDialog.vue';

export default {
    name: 'MomentsFeed',
    components: { MomentNotifications, MomentComposerDialog, EmojiText, ProgressiveImage },
    props: {
        active: { type: Boolean, default: true },
        userId: { type: String, default: '' },
        momentId: { type: String, default: '' },
        desktop: { type: Boolean, default: false },
        showBack: { type: Boolean, default: true },
        statusBarHeight: { type: Number, default: 0 }
    },
    emits: ['unread-change', 'detail-back', 'detail-changed'],
    computed: {
        canPublishHere() {
            return !this.momentId && (!this.userId || this.userId === (this.currentUser.id || this.currentUser.userId));
        },
        feedTitle() {
            if (this.momentId) return translateUi('详情');
            if (!this.userId) return translateUi('朋友圈');
            const author = this.moments.find(item => item.userId === this.userId);
            if (author) return translateUi('{n0}的朋友圈', { n0: (author.nickname || author.username) });
            return this.userId === (this.currentUser.id || this.currentUser.userId) ? translateUi('我的朋友圈') : translateUi('朋友圈');
        }
    },
    watch: {
        desktop(value) {
            if (!value) {
                this.closeNotifications();
                this.activeActionMomentId = '';
            }
        },
        async userId(value) {
            this.timelineRevision += 1;
            this.moments = [];
            this.closeCommentEditor();
            this.closeNotifications();
            if (this.timelineRefreshTask) await this.timelineRefreshTask;
            if (value === this.userId) await this.refreshTimeline(false);
        }
    },
    data() {
        return {
            currentUser: {},
            detailMomentId: '',
            showPublishDialog: false,
            publishingMoment: false,
            moments: [],
            notifications: [],
            loadingNotifications: false,
            notificationsError: '',
            notificationPage: 1,
            notificationPageSize: 10,
            notificationHasMore: true,
            loadingMoreNotifications: false,
            notificationsMoreError: '',
            notificationsRevision: 0,
            unreadCount: 0,
            showNotifications: false,
            markingNotificationsRead: false,
            locatingNotificationId: '',
            notificationNavigationVersion: 0,
            scrollIntoView: '',
            highlightedMomentId: '',
            highlightedCommentId: '',
            activeActionMomentId: '',
            page: 1,
            pageSize: 20,
            hasMore: true,
            loading: false,
            loadingMore: false,
            refreshing: false,
            refreshAnimating: false,
            timelineError: '',
            timelineRevision: 0,
            likingMomentIds: [],
            commentingMomentId: '',
            commentDraft: '',
            commenting: false,
            replyComment: null,
            commentInputFocused: false,
            commentError: '',
            commentDrafts: {}
        };
    },
    mounted() {
        this.currentUser = getUserInfo() || {};
        this.handleMomentNotification = (payload = {}) => {
            if (typeof payload.unreadNotificationCount === 'number') {
                this.statsRequestVersion = (this.statsRequestVersion || 0) + 1;
                this.unreadCount = payload.unreadNotificationCount;
                this.$emit('unread-change', this.unreadCount);
                syncTabBarBadges({
                    momentNotificationCount: this.unreadCount,
                    hasUnseenMoments: payload.hasUnseenMoments
                });
            }
            if (!payload.feedOnly && !this.userId && !this.momentId && !this.markingNotificationsRead) this.loadNotifications();
        };
        signalr.start().catch((error) => console.error('朋友圈实时连接失败', error));
        uni.$on('moments-notification-refresh', this.handleMomentNotification);
        this.handleMomentsRefresh = () => this.refreshTimeline(false);
        uni.$on('moments-refresh', this.handleMomentsRefresh);
        this.bootstrap();
    },
    beforeUnmount() {
        this.disposed = true;
        this.timelineRevision += 1;
        this.notificationNavigationVersion += 1;
        clearTimeout(this.momentHighlightTimer);
        clearTimeout(this.refreshAnimationTimer);
        if (this.handleMomentNotification) {
            uni.$off('moments-notification-refresh', this.handleMomentNotification);
        }
        if (this.handleMomentsRefresh) {
            uni.$off('moments-refresh', this.handleMomentsRefresh);
        }
    },
    methods: {
        momentAudienceLabel,
        async refreshImageLinks(item) {
            this.imageLinkRefreshes ||= new Map();
            if (Date.now() - (this.imageLinkRefreshes.get(item.id) || 0) < 30000) return;
            this.imageLinkRefreshes.set(item.id, Date.now());
            try { const detail = await momentApi.getDetail(item.id); if (!this.disposed) this.replaceMoment(detail); }
            catch (error) { console.error('更新朋友圈图片链接失败', error); }
        },
        async refreshFromButton() {
            if (this.loading || this.refreshAnimating) return;
            this.refreshAnimating = true;
            const startedAt = Date.now();
            try {
                await this.refreshTimeline(false);
            } finally {
                // A fast request still shows two full turns. Slow requests finish on a turn boundary.
                const elapsed = Date.now() - startedAt;
                const turns = Math.max(2, Math.ceil(elapsed / 800));
                this.refreshAnimationTimer = setTimeout(() => { this.refreshAnimating = false; }, turns * 800 - elapsed + 32);
            }
        },
        async bootstrap() {
            const tasks = [this.refreshTimeline(false)];
            if (!this.userId && !this.momentId) tasks.push(this.loadStats(), this.loadNotifications());
            await Promise.all(tasks);
        },

        refreshTimeline(showRefresh = true) {
            if (this.timelineRefreshTask) return this.timelineRefreshTask;
            this.refreshing = !!showRefresh;
            this.loading = true;
            this.page = 1;
            this.timelineError = '';
            const revision = ++this.timelineRevision;
            const userId = this.userId || null;
            this.timelineRefreshTask = (async () => {
                try {
                    // Capture the known friend-post boundary before fetching the feed. Posts
                    // published during that request remain unseen until a subsequent refresh.
                    let feedSnapshot;
                    if (!userId && !this.momentId) {
                        try { feedSnapshot = await momentApi.getStats(); }
                        catch (error) { console.error('读取朋友圈浏览进度失败', error); }
                    }
                    const items = this.momentId ? [await momentApi.getDetail(this.momentId)] : await momentApi.getTimeline(1, this.pageSize, userId);
                    if (revision !== this.timelineRevision) return false;
                    this.moments = items || [];
                    this.hasMore = !this.momentId && this.moments.length >= this.pageSize;
                    if (this.active && !this.detailMomentId && feedSnapshot?.latestFriendMomentId) {
                        try {
                            const stats = await momentApi.markFeedRead(feedSnapshot.latestFriendMomentId);
                            uni.$emit('moments-notification-refresh', { ...stats, feedOnly: true });
                            await syncTabBarBadges({ momentNotificationCount: stats.unreadNotificationCount, hasUnseenMoments: stats.hasUnseenMoments });
                        } catch (error) { console.error('保存朋友圈浏览进度失败', error); }
                    }
                    return true;
                } catch (error) {
                    if (revision !== this.timelineRevision) return false;
                    this.timelineError = error.message || '加载朋友圈失败';
                    showToast(this.timelineError);
                    return false;
                } finally {
                    if (revision === this.timelineRevision) {
                        this.loading = false;
                        this.refreshing = false;
                    }
                    this.timelineRefreshTask = null;
                }
            })();
            return this.timelineRefreshTask;
        },

        loadMore() {
            if (this.timelineMoreTask) return this.timelineMoreTask;
            if (!this.hasMore || this.loading) return Promise.resolve(false);
            this.loadingMore = true;
            const revision = this.timelineRevision;
            const userId = this.userId || null;
            this.timelineMoreTask = (async () => {
                try {
                    const nextPage = this.page + 1;
                    const items = await momentApi.getTimeline(nextPage, this.pageSize, userId);
                    if (revision !== this.timelineRevision) return false;
                    const existingIds = new Set(this.moments.map(item => item.id));
                    this.moments = [...this.moments, ...(items || []).filter(item => !existingIds.has(item.id))];
                    this.page = nextPage;
                    this.hasMore = (items || []).length >= this.pageSize;
                    return true;
                } catch (error) {
                    showToast(error.message || '加载更多失败');
                    return false;
                } finally {
                    this.loadingMore = false;
                    this.timelineMoreTask = null;
                }
            })();
            return this.timelineMoreTask;
        },

        openPublishSheet() {
            if (this.publishingMoment) return;
            if (this.desktop) {
                this.openDesktopComposer();
                return;
            }
            const camera = supportsCameraCapture();
            const sources = camera ? ['', 'camera', 'album'] : ['', 'album'];
            showActionSheet({
                itemList: camera ? ['写文字', '拍摄', '从手机相册选择'] : ['写文字', '从电脑选择图片'],
                success: ({ tapIndex }) => this.openCompose(sources[tapIndex])
            });
        },

        openCompose(source = '') {
            if (this.publishingMoment) return;
            if (this.desktop) {
                this.openDesktopComposer();
                return;
            }
            uni.navigateTo({
                url: source ? `/pages/moments/compose?source=${source}` : '/pages/moments/compose'
            });
        },

        openDesktopComposer() {
            if (this.publishingMoment) return;
            this.closeNotifications();
            this.activeActionMomentId = '';
            this.showPublishDialog = true;
        },

        handlePublishedMoment() {
            this.publishingMoment = false;
            this.showPublishDialog = false;
            uni.$emit('moments-refresh');
            showToast('已发表', 'success');
        },

        toggleActionMenu(item) {
            this.activeActionMomentId = this.activeActionMomentId === item.id ? '' : item.id;
        },

        async toggleLike(item) {
            if (this.likingMomentIds.includes(item.id)) return;
            this.likingMomentIds.push(item.id);
            try {
                const updated = await momentApi.toggleLike(item.id);
                this.replaceMoment(updated);
                this.activeActionMomentId = '';
            } catch (error) {
                console.error('点赞朋友圈失败', error);
                showToast(error.message || '操作失败');
            } finally {
                this.likingMomentIds = this.likingMomentIds.filter(id => id !== item.id);
            }
        },

        toggleCommentBox(item) {
            if (this.commenting) return;
            this.activeActionMomentId = '';
            if (this.commentingMomentId === item.id && !this.replyComment) {
                this.closeCommentEditor();
                return;
            }
            this.openCommentEditor(item, null);
        },

        rememberCommentDraft() {
            if (this.commentingMomentId) this.commentDrafts[this.commentingMomentId] = this.commentDraft;
        },

        openCommentEditor(item, reply) {
            if (this.commenting) return;
            const scrollSnapshot = this.captureDesktopScroll();
            this.rememberCommentDraft();
            if (this.commentingMomentId !== item.id) this.commentDraft = this.commentDrafts[item.id] || '';
            this.commentingMomentId = item.id;
            this.replyComment = reply;
            this.commentError = '';
            this.activeActionMomentId = '';
            this.commentInputFocused = false;
            if (this.desktop) {
                this.closeNotifications();
            }
            this.$nextTick(() => {
                if (this.desktop) this.focusCommentWithoutScroll(scrollSnapshot);
                else this.commentInputFocused = true;
            });
        },

        replyToComment(item, comment) {
            if (!this.desktop || this.commenting) return;
            this.openCommentEditor(item, comment);
        },

        clearReplyTarget() {
            if (this.commenting) return;
            const scrollSnapshot = this.captureDesktopScroll();
            this.replyComment = null;
            this.commentError = '';
            this.commentInputFocused = false;
            this.$nextTick(() => {
                if (this.desktop) this.focusCommentWithoutScroll(scrollSnapshot);
                else this.commentInputFocused = true;
            });
        },

        closeCommentEditor() {
            if (this.commenting) return;
            const scrollSnapshot = this.captureDesktopScroll();
            this.rememberCommentDraft();
            this.commentingMomentId = '';
            this.replyComment = null;
            this.commentError = '';
            this.commentInputFocused = false;
            this.$nextTick(() => this.restoreDesktopScroll(scrollSnapshot));
        },

        captureDesktopScroll() {
            // #ifdef H5
            if (this.desktop && this.$el?.querySelector) {
                const host = this.$el.querySelector('.moment-scroll');
                const elements = host ? [host, ...host.querySelectorAll('*')].filter(element => element.clientHeight > 0 && /(auto|scroll)/.test(getComputedStyle(element).overflowY)) : [];
                return { x: window.scrollX, y: window.scrollY, elements: elements.map(element => ({ element, top: element.scrollTop, left: element.scrollLeft })) };
            }
            // #endif
            return null;
        },

        restoreDesktopScroll(snapshot) {
            // #ifdef H5
            if (snapshot) {
                snapshot.elements.forEach(({ element, top, left }) => {
                    if (element.isConnected) {
                        element.scrollTop = top;
                        element.scrollLeft = left;
                    }
                });
                if (window.scrollX !== snapshot.x || window.scrollY !== snapshot.y) window.scrollTo(snapshot.x, snapshot.y);
            }
            // #endif
        },

        focusCommentWithoutScroll(snapshot) {
            // #ifdef H5
            const textarea = this.$el?.querySelector?.(`#${this.commentEditorElementId(this.commentingMomentId)} textarea`);
            textarea?.focus({ preventScroll: true });
            this.restoreDesktopScroll(snapshot);
            window.requestAnimationFrame(() => this.restoreDesktopScroll(snapshot));
            // #endif
        },

        replyTargetName(comment) {
            return comment.replyToNickname || comment.replyToUsername || translateUi('用户');
        },

        async sendComment(item) {
            if (!this.commentDraft || this.commenting) {
                return;
            }

            this.commenting = true;
            this.commentError = '';
            const content = this.commentDraft;
            const replyToCommentId = this.replyComment?.id || null;

            try {
                const comment = await momentApi.comment(item.id, {
                    content,
                    ...(replyToCommentId ? { replyToCommentId } : {})
                });
                const currentMoment = this.moments.find(moment => moment.id === item.id);
                if (currentMoment && !(currentMoment.comments || []).some(existing => existing.id === comment.id)) {
                    currentMoment.comments = [...(currentMoment.comments || []), comment];
                    currentMoment.commentCount = (currentMoment.commentCount || 0) + 1;
                    if (this.momentId) this.$emit('detail-changed', currentMoment);
                }
                this.commentDrafts[item.id] = '';
                if (this.commentingMomentId === item.id) {
                    this.commentDraft = '';
                    this.commentingMomentId = '';
                    this.replyComment = null;
                    this.commentInputFocused = false;
                }
            } catch (error) {
                console.error('评论朋友圈失败', error);
                this.commentError = error.message || '发送失败，请重试';
                showToast(this.commentError);
            } finally {
                this.commenting = false;
            }
        },

        async loadStats() {
            const version = (this.statsRequestVersion || 0) + 1;
            this.statsRequestVersion = version;
            try {
                const stats = await momentApi.getStats();
                if (version !== this.statsRequestVersion) return;
                this.unreadCount = stats?.unreadNotificationCount || 0;
                this.$emit('unread-change', this.unreadCount);
                await syncTabBarBadges({
                    momentNotificationCount: this.unreadCount,
                    hasUnseenMoments: stats.hasUnseenMoments
                });
            } catch (error) {
                console.error('加载朋友圈红点失败', error);
            }
        },

        loadNotifications() {
            if (this.notificationsTask) return this.notificationsTask;
            this.loadingNotifications = true;
            this.notificationsError = '';
            this.notificationsMoreError = '';
            const revision = ++this.notificationsRevision;
            const pageSize = this.desktop ? this.notificationPageSize : 30;
            this.notificationsTask = (async () => {
                try {
                    const items = await momentApi.getNotifications(1, pageSize);
                    if (revision !== this.notificationsRevision) return false;
                    this.notifications = items.filter((item, index) => items.findIndex(candidate => candidate.id === item.id) === index);
                    this.notificationPage = 1;
                    this.notificationHasMore = items.length >= pageSize;
                    return true;
                } catch (error) {
                    this.notificationsError = error.message || '加载互动失败';
                    return false;
                } finally {
                    this.loadingNotifications = false;
                    this.notificationsTask = null;
                }
            })();
            return this.notificationsTask;
        },

        async loadMoreNotifications() {
            if (this.loadingNotifications || this.loadingMoreNotifications || !this.notificationHasMore) return false;
            this.loadingMoreNotifications = true;
            this.notificationsMoreError = '';
            const revision = this.notificationsRevision;
            try {
                const page = this.notificationPage + 1;
                const items = await momentApi.getNotifications(page, this.notificationPageSize);
                if (revision !== this.notificationsRevision) return false;
                const ids = new Set(this.notifications.map(item => item.id));
                this.notifications = [...this.notifications, ...items.filter(item => !ids.has(item.id))];
                this.notificationPage = page;
                this.notificationHasMore = items.length >= this.notificationPageSize;
                return true;
            } catch (error) {
                if (revision === this.notificationsRevision) this.notificationsMoreError = error.message || '加载更多互动失败';
                return false;
            } finally {
                this.loadingMoreNotifications = false;
            }
        },

        async openNotifications() {
            if (this.showNotifications) {
                this.closeNotifications();
                return;
            }
            this.showNotifications = true;
            this.activeActionMomentId = '';
            const version = this.notificationNavigationVersion;
            const loaded = await this.loadNotifications();
            if (loaded && this.showNotifications && version === this.notificationNavigationVersion) {
                await this.markNotificationsRead();
            }
        },

        closeNotifications() {
            this.showNotifications = false;
            this.notificationNavigationVersion += 1;
            this.locatingNotificationId = '';
        },

        handleSurfaceTap() {
            this.activeActionMomentId = '';
            if (this.desktop && this.showNotifications) this.closeNotifications();
        },

        async markNotificationsRead() {
            if (this.markingNotificationsRead || (!this.unreadCount && !this.notifications.some(item => !item.isRead))) return;
            this.markingNotificationsRead = true;
            try {
                if (this.notificationsTask) await this.notificationsTask;
                await momentApi.markNotificationsRead();
                this.notifications = this.notifications.map(item => ({ ...item, isRead: true }));
                await this.loadStats();
                uni.$emit('moments-notification-refresh', { unreadNotificationCount: this.unreadCount });
            } catch (error) {
                showToast(error.message || '更新互动状态失败');
            } finally {
                this.markingNotificationsRead = false;
            }
        },

        momentElementId(id) {
            return `moment-${id}`;
        },

        commentElementId(id) {
            return `moment-comment-${id}`;
        },

        commentEditorElementId(id) {
            return `moment-comment-editor-${id}`;
        },

        hasRenderedTarget(id) {
            return new Promise(resolve => {
                uni.createSelectorQuery().in(this).select(`#${id}`).boundingClientRect(rect => resolve(!!rect)).exec();
            });
        },

        async locateNotification(notification) {
            if (!notification.momentId || this.locatingNotificationId) return;
            if (this.desktop) {
                this.closeCommentEditor();
                this.closeNotifications();
                this.activeActionMomentId = '';
                this.detailMomentId = notification.momentId;
                return;
            }
            const version = ++this.notificationNavigationVersion;
            this.locatingNotificationId = notification.id;
            try {
                if (this.timelineMoreTask) await this.timelineMoreTask;
                if (version !== this.notificationNavigationVersion) return;
                if (!await this.refreshTimeline(false)) return;
                if (version !== this.notificationNavigationVersion) return;
                let moment = this.moments.find(item => item.id === notification.momentId);
                while (!moment && this.hasMore) {
                    if (!await this.loadMore()) return;
                    if (version !== this.notificationNavigationVersion) return;
                    moment = this.moments.find(item => item.id === notification.momentId);
                }
                if (!moment) {
                    showToast('这条动态已不可见或已被删除');
                    return;
                }
                const comment = notification.commentId && (moment.comments || []).find(item => item.id === notification.commentId);
                const targetId = comment ? this.commentElementId(comment.id) : this.momentElementId(moment.id);
                this.scrollIntoView = '';
                await this.$nextTick();
                if (version !== this.notificationNavigationVersion) return;
                if (!await this.hasRenderedTarget(targetId)) {
                    showToast('暂时无法定位这条动态，请刷新后重试');
                    return;
                }
                if (version !== this.notificationNavigationVersion) return;
                this.highlightedMomentId = moment.id;
                this.highlightedCommentId = comment?.id || '';
                this.scrollIntoView = targetId;
                clearTimeout(this.momentHighlightTimer);
                this.momentHighlightTimer = setTimeout(() => {
                    this.highlightedMomentId = '';
                    this.highlightedCommentId = '';
                }, 2600);
                this.closeNotifications();
            } catch (error) {
                if (version === this.notificationNavigationVersion) showToast(error.message || '定位动态失败，请重试');
            } finally {
                if (version === this.notificationNavigationVersion) this.locatingNotificationId = '';
            }
        },

        replaceMoment(updated) {
            const index = this.moments.findIndex((item) => item.id === updated.id);
            if (index >= 0) {
                this.moments.splice(index, 1, updated);
            }
            if (this.momentId) this.$emit('detail-changed', updated);
        },

        async previewImages(item, index) {
            // #ifdef H5
            if (this.desktop && window.imDesktop?.previewImages) {
                try { await window.imDesktop.previewImages({ current: index, urls: Array.from(item.images, url => String(url)) }); }
                catch (error) { showToast(error.message || '图片预览失败，请重试'); }
                return;
            }
            // #endif
            uni.previewImage({ current: index, urls: item.images });
        },

        goBack() {
            if (this.momentId) {
                this.$emit('detail-back');
                return;
            }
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
                return translateUi('刚刚');
            }

            if (diff < 3600000) {
                return translateUi('{n0}分钟前', { n0: (Math.floor(diff / 60000)) });
            }

            if (diff < 86400000) {
                return translateUi('{n0}小时前', { n0: (Math.floor(diff / 3600000)) });
            }

            return translateUi('{n0}月{n1}日', { n0: (date.getMonth() + 1), n1: (date.getDate()) });
        },

        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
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

.icon-btn[disabled] { background: transparent; opacity: .55; cursor: default; }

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
    background: var(--wx-badge);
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
    background: var(--wx-badge);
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

.image-count-4 {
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
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9rpx;
    min-width: 103rpx;
    height: 64rpx;
    padding: 0 14rpx;
    border-radius: inherit;
    color: var(--wx-text);
    font-size: 25rpx;
    line-height: 64rpx;
}

.popover-btn[disabled] { opacity: 0.55; }
.social-action-icon { display: inline-block; width: 22rpx; height: 22rpx; flex: 0 0 22rpx; background: currentColor; }
.heart-outline { mask: url('/static/icons/heart.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/heart.svg') center / contain no-repeat; }
.comment-outline { mask: url('/static/tabbar/chat.svg') center / contain no-repeat; -webkit-mask: url('/static/tabbar/chat.svg') center / contain no-repeat; }

.refresh-icon { width: 18px; height: 18px; background: currentColor; mask: url('/static/icons/refresh.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/refresh.svg') center / contain no-repeat; }
.refresh-icon.rotating { animation: moment-refresh-rotate 0.8s linear infinite; }
@keyframes moment-refresh-rotate { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .refresh-icon.rotating { animation: none; } }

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

.desktop {
    position: relative;
    height: 100%;
    min-height: 0;
    background: var(--wx-card);

    &.moment-detail-view { position: absolute; z-index: 25; inset: 0; }
    &.moment-detail {
        .timeline { max-width: 640px; margin: 0 auto; padding-top: 26px; }
        .moment-row { border-bottom: 0; }
        .social-box { margin-top: 12px; }
        .likes-line { align-items: flex-start; gap: 12px; padding: 8px; }
        .detail-social-icon { width: 16px; height: 16px; flex: 0 0 16px; margin-top: 7px; background: var(--wx-link); mask-size: contain; mask-position: center; mask-repeat: no-repeat; -webkit-mask-size: contain; -webkit-mask-position: center; -webkit-mask-repeat: no-repeat; }
        .detail-like-avatars { display: flex; flex: 1; flex-wrap: wrap; gap: 4px; min-width: 0; }
        .detail-social-avatar { display: flex; align-items: center; justify-content: center; flex: 0 0 32px; width: 32px; height: 32px; overflow: hidden; border-radius: 4px; background: var(--wx-input); font-size: 12px; }
        .detail-social-avatar image { display: block; width: 100%; height: 100%; }
        .comment-list { position: relative; padding: 8px 8px 8px 36px; }
        .detail-comment-icon { position: absolute; top: 9px; left: 8px; }
        .comment-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 0; margin: 0; line-height: 1.5; border-radius: 0; }
        .comment-row + .comment-row { border-top: 1px solid var(--wx-line-soft); }
        .detail-comment-main { flex: 1; min-width: 0; }
        .detail-comment-heading { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 3px 12px; }
        .detail-comment-time { color: var(--wx-text-3); font-size: 11px; }
        .detail-comment-content { margin-top: 3px; overflow-wrap: anywhere; }
    }

    .top-bar {
        background: var(--wx-card);
        border-bottom: 1px solid var(--wx-line-soft);
    }

    .top-bar-inner {
        width: 100%;
        max-width: none;
        min-height: 48px;
        height: 48px;
        padding: 0 15px;
        grid-template-columns: 1fr auto 1fr;
    }

    .page-title { max-width: 260px; overflow: hidden; font-size: 14px; font-weight: 400; text-overflow: ellipsis; white-space: nowrap; }
    .nav-actions { gap: 3px; }
    .icon-btn { width: 32px; height: 32px; min-width: 32px; min-height: 32px; border-radius: 4px; color: var(--wx-text-2); }
    .icon-btn:not([disabled]):hover { background: var(--wx-pressed); }
    .nav-badge { min-width: 14px; top: 0; right: -1px; padding: 1px 3px; border-radius: 8px; font-size: 9px; }
    .notice-icon { width: 17px; height: 17px; border: 0; border-radius: 0; background: currentColor; mask: url('/static/icons/bell.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/bell.svg') center / contain no-repeat; }
    .notice-icon::after { display: none; }
    .camera-icon { width: 17px; height: 13px; border-width: 1.3px; border-radius: 3px; }
    .camera-icon::before { width: 7px; height: 3px; top: -4px; left: 4px; border-radius: 2px 2px 0 0; }
    .camera-icon::after { width: 5px; height: 5px; left: 4px; top: 2px; border-width: 1px; }
    .timeline { width: 100%; max-width: 640px; padding: 20px 36px 32px; }
    .moment-row { margin: 0; padding: 0 0 22px; border: 0; border-bottom: 1px solid var(--wx-line-soft); border-radius: 0; background: transparent; }
    .moment-row + .moment-row { padding-top: 23px; }
    .moment-avatar { width: 40px; height: 40px; margin-right: 12px; border-radius: 5px; font-size: 17px; font-weight: 500; }
    .moment-name { margin-bottom: 6px; color: var(--wx-link); font-size: 14px; font-weight: 500; line-height: 1.3; }
    .moment-content { font-size: 14px; line-height: 1.55; }
    .image-grid { width: min(100%, 366px); max-width: 366px; gap: 4px; margin-top: 9px; }
    .image-count-1 { width: min(100%, 280px); max-width: 280px; }
    .image-count-2, .image-count-4 { width: min(100%, 244px); max-width: 244px; }
    .moment-image { border-radius: 0; }
    .image-count-1 .moment-image { max-height: 360px; }
    .moment-foot { margin-top: 12px; min-height: 21px; }
    .moment-time { color: var(--wx-text-3); font-size: 12px; }
    .more-btn { display: flex; align-items: center; justify-content: center; width: 32px; height: 21px; margin: 0; border-radius: 4px; background: var(--wx-input); color: var(--wx-link); font-size: 19px; font-weight: 600; line-height: 1; }
    .action-popover { right: 39px; border: 0; border-radius: 4px; background: #4c4c4c; box-shadow: none; }
    .popover-btn { min-width: 72px; height: 34px; padding: 0 12px; gap: 7px; color: #fff; font-size: 12px; line-height: 34px; }
    .popover-btn.liked { color: #fff; }
    .popover-btn:hover { background: #595959; }
    .popover-divider { width: 1px; height: 16px; background: #626262; }
    .social-action-icon { width: 12px; height: 12px; flex-basis: 12px; }
    .social-box { position: relative; margin-top: 9px; padding: 7px 10px; border-radius: 0; background: var(--wx-card-muted); }
    .social-box::before { content: ''; position: absolute; top: -5px; left: 12px; width: 10px; height: 10px; transform: rotate(45deg); background: var(--wx-card-muted); }
    .likes-line { position: relative; gap: 6px; }
    .likes-icon { font-size: 12px; }
    .likes-text, .comment-row { font-size: 12px; line-height: 1.65; }
    .likes-line + .comment-list { margin-top: 5px; padding-top: 5px; border-top-width: 1px; }
    .comment-row-replyable { border-radius: 2px; cursor: pointer; }
    .moment-scroll { overflow-anchor: none; }
    .comment-row-replyable:hover { background: var(--wx-pressed); }
    .comment-row-replyable:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 1px; }
    .comment-reply-label { color: var(--wx-text); }
    .moment-highlighted { outline: 1px solid var(--wx-line); outline-offset: 8px; }
    .comment-highlighted { background: var(--wx-accent-muted); }
    .comment-editor { flex-direction: column; align-items: stretch; margin-top: 10px; padding: 10px; gap: 8px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-card); }
    .comment-editor-head { display: flex; align-items: center; justify-content: space-between; min-height: 20px; gap: 12px; color: var(--wx-text-2); font-size: 12px; }
    .comment-target-reset { margin: 0; padding: 2px 0; color: var(--wx-link); font-size: 11px; line-height: 1.4; }
    .comment-textarea { width: 100%; min-height: 80px; height: 90px; padding: 8px 10px; border: 1px solid var(--wx-line); border-radius: 3px; background: var(--wx-input); color: var(--wx-text); font-size: 13px; line-height: 1.6; }
    .comment-textarea:focus-within { border-color: var(--wx-brand); }
    .comment-editor-foot { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
    .comment-error { flex: 1; min-width: 0; color: var(--wx-danger); font-size: 11px; overflow-wrap: anywhere; }
    .comment-editor-actions { display: flex; flex: 0 0 auto; align-items: center; gap: 8px; }
    .comment-cancel { margin: 0; padding: 0 12px; border-radius: 3px; color: var(--wx-text-2); font-size: 12px; line-height: 30px; }
    .comment-cancel:hover { background: var(--wx-pressed); }
    .comment-target-reset:focus-visible, .comment-cancel:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 1px; }
    .comment-input { height: 32px; padding: 0 9px; border-width: 1px; border-radius: 3px; font-size: 12px; }
    .comment-send, .empty-action { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; padding: 0 14px; border-radius: 3px; font-size: 12px; line-height: 30px; }
    .notification-panel { margin: 0 0 22px; border-width: 1px; border-radius: 4px; }
    .notification-row { min-height: 56px; padding: 10px; }
    .notification-row + .notification-row { border-top-width: 1px; }
    .mini-avatar { width: 32px; height: 32px; margin-right: 10px; border-radius: 4px; font-size: 14px; }
    .notification-title { font-size: 12px; }
    .notification-preview { margin-top: 3px; font-size: 11px; }
    .unread-dot { width: 7px; height: 7px; margin-left: 8px; }
    .notification-empty, .empty-state, .load-state { padding: 28px 12px; font-size: 12px; }
    .empty-action { margin-top: 15px; }
    .empty-publish-action { background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
}
</style>
