<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="headline page-title">微信</text>
            <view class="top-actions">
                <text class="action-text add-btn" @click="openQuickMenu">+</text>
            </view>
        </view>

        <view class="search-entry" @click="goDiscover">
            <text class="search-placeholder">搜索用户名，发起新聊天</text>
        </view>

        <scroll-view
            class="conversation-scroll"
            scroll-y
            refresher-enabled
            :refresher-triggered="refreshing"
            @refresherrefresh="refreshList"
        >
            <view v-if="loading && !conversations.length" class="empty-wrap">
                <text class="muted">正在加载会话...</text>
            </view>

            <view v-else-if="!conversations.length" class="empty-wrap">
                <text class="empty-title">暂无聊天记录</text>
                <text class="muted">从通讯录里搜索一个用户，开始第一条消息。</text>
            </view>

            <view v-else class="conversation-list">
                <view
                    v-for="item in conversations"
                    :key="item.id"
                    class="swipe-row"
                    @touchstart="handleTouchStart($event, item)"
                    @touchmove="handleTouchMove"
                    @touchend="handleTouchEnd(item)"
                    @touchcancel="closeSwipe"
                >
                    <view class="swipe-actions">
                        <view class="swipe-btn pin-btn" @tap.stop="togglePin(item)">
                            <text>{{ item.isPinned ? '取消置顶' : '置顶' }}</text>
                        </view>
                        <view class="swipe-btn delete-btn" @tap.stop="deleteConversation(item)">
                            <text>删除</text>
                        </view>
                    </view>

                    <view
                        class="conversation-row"
                        :class="{ pinned: item.isPinned }"
                        :style="{ transform: `translateX(${getRowOffset(item)}rpx)` }"
                        @tap="goChat(item)"
                        @longpress="openMenu(item)"
                    >
                        <view class="avatar-wrap">
                            <view class="avatar">
                                <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(item.title) }}</text>
                            </view>
                            <view v-if="item.unreadCount > 0" class="badge">
                                <text>{{ item.unreadCount > 99 ? '99+' : item.unreadCount }}</text>
                            </view>
                        </view>

                        <view class="conversation-main">
                            <view class="row-top">
                                <text class="headline name ellipsis">{{ item.title || '未命名会话' }}</text>
                                <text class="time">{{ formatTime(item.lastMessageTime) }}</text>
                            </view>
                            <view class="row-bottom">
                                <view class="preview-line">
                                    <text v-if="item.hasUnreadMention" class="mention-alert">[有人@我]</text>
                                    <text class="preview">{{ formatPreview(item) }}</text>
                                </view>
                                <text v-if="item.isMuted" class="status-tip">静音</text>
                                <text v-else-if="item.isPinned" class="status-tip">置顶</text>
                            </view>
                        </view>
                    </view>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { conversationApi, friendRequestApi, momentApi } from '@/utils/api.js';
import { getToken, showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { getTimeValue, parseAppDate } from '@/utils/time.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            conversations: [],
            loading: false,
            refreshing: false,
            boundRealtimeUpdate: null,
            boundConversationRefresh: null,
            activeSwipeId: '',
            swipeActionWidth: 236,
            screenWidth: 375,
            touchState: {
                startX: 0,
                startY: 0,
                deltaX: 0,
                deltaY: 0,
                swipingId: '',
                isHorizontal: false,
                offset: 0
            }
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 24;
        this.screenWidth = info.windowWidth || 375;
        this.boundRealtimeUpdate = this.handleRealtimeUpdate.bind(this);
        this.boundConversationRefresh = () => this.loadConversations();
        this.bindRealtime();
    },
    onShow() {
        if (!getToken()) {
            uni.reLaunch({
                url: '/pages/login/login'
            });
            return;
        }

        this.ensureRealtimeConnected();
        this.loadConversations();
    },
    onUnload() {
        signalr.off('ReceiveMessage', this.boundRealtimeUpdate);
        signalr.off('MessageRecalled', this.boundRealtimeUpdate);
        signalr.off('Reconnected', this.boundRealtimeUpdate);
        uni.$off('conversation-refresh', this.boundConversationRefresh);
    },
    methods: {
        bindRealtime() {
            signalr.on('ReceiveMessage', this.boundRealtimeUpdate);
            signalr.on('MessageRecalled', this.boundRealtimeUpdate);
            signalr.on('Reconnected', this.boundRealtimeUpdate);
            uni.$on('conversation-refresh', this.boundConversationRefresh);
        },

        async loadConversations() {
            this.loading = true;

            try {
                const data = await conversationApi.getMine();
                this.conversations = (data || []).sort((left, right) => {
                    if (left.isPinned !== right.isPinned) {
                        return left.isPinned ? -1 : 1;
                    }

                    return getTimeValue(right.lastMessageTime) - getTimeValue(left.lastMessageTime);
                });
                await this.syncBadges();
            } catch (error) {
                console.error('加载会话失败', error);
                showToast(error.message || '加载会话失败');
            } finally {
                this.loading = false;
                this.refreshing = false;
            }
        },

        refreshList() {
            this.refreshing = true;
            this.loadConversations();
        },

        async handleRealtimeUpdate() {
            await this.loadConversations();
        },

        async ensureRealtimeConnected() {
            try {
                await signalr.start();
            } catch (error) {
                console.error('会话列表实时连接失败', error);
            }
        },

        goChat(item) {
            if (this.activeSwipeId && this.activeSwipeId === item.id) {
                this.closeSwipe();
                return;
            }

            if (this.activeSwipeId) {
                this.closeSwipe();
                return;
            }

            uni.navigateTo({
                url: `/pages/chat/chat?id=${item.id}&title=${encodeURIComponent(item.title || '')}`
            });
        },

        goDiscover() {
            uni.switchTab({
                url: '/pages/contacts/contacts'
            });
        },

        openQuickMenu() {
            uni.showActionSheet({
                itemList: ['添加好友', '发起群聊'],
                success: ({ tapIndex }) => {
                    uni.setStorageSync('contactsAction', tapIndex === 0 ? 'add-friend' : 'create-group');
                    uni.switchTab({
                        url: '/pages/contacts/contacts'
                    });
                }
            });
        },

        openMenu(item) {
            const options = [
                item.isPinned ? '取消置顶' : '置顶聊天',
                item.isMuted ? '取消静音' : '消息免打扰',
                '删除该聊天'
            ];

            uni.showActionSheet({
                itemList: options,
                success: async ({ tapIndex }) => {
                    try {
                        if (tapIndex === 0) {
                            await this.togglePin(item, false);
                        } else if (tapIndex === 1) {
                            await conversationApi.setMute(item.id, !item.isMuted);
                        } else if (tapIndex === 2) {
                            await this.deleteConversation(item, false);
                        }

                        this.loadConversations();
                    } catch (error) {
                        console.error('会话操作失败', error);
                        showToast(error.message || '操作失败');
                    }
                }
            });
        },

        handleTouchStart(event, item) {
            const touch = event.touches?.[0];
            if (!touch) {
                return;
            }

            if (this.activeSwipeId && this.activeSwipeId !== item.id) {
                this.closeSwipe();
            }

            this.touchState = {
                startX: touch.pageX,
                startY: touch.pageY,
                deltaX: 0,
                deltaY: 0,
                swipingId: item.id,
                isHorizontal: false,
                offset: this.activeSwipeId === item.id ? -this.swipeActionWidth : 0
            };
        },

        handleTouchMove(event) {
            const touch = event.touches?.[0];
            if (!touch || !this.touchState.swipingId) {
                return;
            }

            const deltaX = touch.pageX - this.touchState.startX;
            const deltaY = touch.pageY - this.touchState.startY;
            const isHorizontal = Math.abs(deltaX) > 16 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2;

            this.touchState.deltaX = deltaX;
            this.touchState.deltaY = deltaY;
            this.touchState.isHorizontal = this.touchState.isHorizontal || isHorizontal;

            if (this.touchState.isHorizontal) {
                const baseOffset = this.activeSwipeId === this.touchState.swipingId ? -this.swipeActionWidth : 0;
                const deltaRpx = deltaX * 750 / this.screenWidth;
                this.touchState.offset = Math.max(-this.swipeActionWidth, Math.min(0, baseOffset + deltaRpx));
            }
        },

        handleTouchEnd(item) {
            if (this.touchState.swipingId !== item.id) {
                return;
            }

            if (this.touchState.isHorizontal && this.touchState.offset < -this.swipeActionWidth / 2) {
                this.activeSwipeId = item.id;
            } else if (this.touchState.isHorizontal) {
                this.closeSwipe();
            }

            this.touchState.swipingId = '';
            this.touchState.offset = 0;
        },

        getRowOffset(item) {
            if (this.touchState.swipingId === item.id && this.touchState.isHorizontal) {
                return this.touchState.offset;
            }

            return this.activeSwipeId === item.id ? -this.swipeActionWidth : 0;
        },

        closeSwipe() {
            this.activeSwipeId = '';
        },

        async togglePin(item, shouldRefresh = true) {
            try {
                await conversationApi.setPin(item.id, !item.isPinned);
                this.closeSwipe();
                if (shouldRefresh) {
                    await this.loadConversations();
                }
            } catch (error) {
                console.error('置顶操作失败', error);
                showToast(error.message || '操作失败');
            }
        },

        async deleteConversation(item, shouldRefresh = true) {
            try {
                const confirmed = await new Promise((resolve) => {
                    uni.showModal({
                        title: '删除聊天',
                        content: `删除与“${item.title || '未命名会话'}”的聊天记录？`,
                        confirmColor: '#fa5151',
                        success: ({ confirm }) => resolve(confirm)
                    });
                });

                if (!confirmed) {
                    return;
                }

                this.conversations = this.conversations.filter((conversation) => conversation.id !== item.id);
                this.closeSwipe();
                await conversationApi.remove(item.id);
                if (shouldRefresh) {
                    await this.loadConversations();
                }
            } catch (error) {
                console.error('删除会话失败', error);
                if (shouldRefresh) {
                    await this.loadConversations();
                }
                showToast(error.message || '删除失败');
            }
        },

        getAvatarText(title) {
            return (title || '?').slice(0, 1).toUpperCase();
        },

        formatPreview(item) {
            if (!item.lastMessageContent) {
                return item.type === 2 ? '群聊已创建' : '开始打个招呼吧';
            }

            const typeMap = {
                2: '[图片]',
                4: '[语音]',
                5: '[视频]'
            };
            const content = typeMap[Number(item.lastMessageType)] || String(item.lastMessageContent).replace(/\s+/g, ' ').trim();
            if (item.lastMessageSenderName && item.type === 2) {
                return `${item.lastMessageSenderName}: ${content}`;
            }

            return content;
        },

        formatTime(value) {
            if (!value) {
                return '';
            }

            const date = parseAppDate(value);
            if (!date || Number.isNaN(date.getTime())) {
                return '';
            }

            const now = new Date();
            const diff = now.getTime() - date.getTime();
            const hour = 3600000;
            const day = hour * 24;

            if (diff < hour) {
                return `${Math.max(1, Math.floor(diff / 60000))}分钟前`;
            }

            if (diff < day && date.getDate() === now.getDate()) {
                return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
            }

            return `${date.getMonth() + 1}月${date.getDate()}日`;
        },

        async syncBadges() {
            try {
                const [stats, momentStats] = await Promise.all([
                    friendRequestApi.getStats(),
                    momentApi.getStats()
                ]);
                const totalUnread = this.conversations.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
                syncTabBarBadges({
                    unreadCount: totalUnread,
                    pendingFriendCount: stats?.pendingReceivedCount || 0,
                    momentNotificationCount: momentStats?.unreadNotificationCount || 0
                });
            } catch (error) {
                console.error('同步 tabbar 徽标失败', error);
            }
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    padding: 0 0 24rpx;
}

.top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 92rpx;
    padding: 0 28rpx;
    background: #ededed;
}

.page-title {
    font-size: 36rpx;
}

.top-actions {
    display: flex;
    align-items: center;
    gap: 30rpx;
}

.action-text {
    color: var(--wx-text-2);
    font-size: 28rpx;
}

.add-btn {
    width: 42rpx;
    text-align: center;
    font-size: 40rpx;
    line-height: 1;
}

.search-entry {
    margin: 10rpx 20rpx 18rpx;
    height: 72rpx;
    border-radius: 12rpx;
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--wx-text-3);
    font-size: 24rpx;
}

.conversation-scroll {
    height: calc(100vh - 180rpx);
}

.conversation-list {
    background: #fff;
}

.swipe-row {
    position: relative;
    overflow: hidden;
    background: #fff;
}

.swipe-actions {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    display: flex;
    width: 236rpx;
}

.swipe-btn {
    width: 118rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 28rpx;
}

.pin-btn {
    background: #c7c7cc;
}

.delete-btn {
    background: var(--wx-danger);
}

.conversation-row {
    display: flex;
    align-items: center;
    padding: 22rpx 24rpx;
    margin-left: 24rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);
    background: #fff;
    transition: transform 0.18s ease;
    position: relative;
    z-index: 1;
}

.conversation-row.pinned {
    background: #f7f7f7;
}

.conversation-row:last-child {
    border-bottom: none;
}

.avatar-wrap {
    position: relative;
    margin-right: 20rpx;
}

.avatar {
    width: 96rpx;
    height: 96rpx;
    border-radius: 12rpx;
    background: linear-gradient(180deg, #63d58b, #38bf6e);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 34rpx;
    overflow: hidden;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.badge {
    position: absolute;
    top: -10rpx;
    right: -10rpx;
    min-width: 34rpx;
    height: 34rpx;
    padding: 0 10rpx;
    border-radius: 17rpx;
    background: #fa5151;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 18rpx;
}

.conversation-main {
    flex: 1;
    min-width: 0;
}

.row-top,
.row-bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18rpx;
}

.row-top {
    margin-bottom: 10rpx;
}

.name {
    flex: 1;
    font-size: 31rpx;
    font-weight: 500;
}

.time,
.preview,
.status-tip {
    color: var(--wx-text-3);
    font-size: 23rpx;
}

.preview-line {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8rpx;
}

.mention-alert {
    flex: 0 0 auto;
    color: #fa5151;
    font-size: 23rpx;
    line-height: 1.35;
}

.preview {
    flex: 1;
    min-width: 0;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    word-break: break-all;
    overflow-wrap: anywhere;
    line-height: 1.35;
    max-height: 34rpx;
}

.status-tip {
    flex: 0 0 auto;
}

.empty-wrap {
    padding: 120rpx 40rpx;
    text-align: center;
}

.empty-title {
    display: block;
    margin-bottom: 12rpx;
    color: var(--wx-text);
    font-size: 30rpx;
}
</style>
