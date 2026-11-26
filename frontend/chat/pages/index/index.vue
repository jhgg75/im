<template>
    <view class="page-shell" :class="[appThemeClass, { desktop }]" :style="{ '--status-inset': statusBarHeight + 'px' }">
        <!-- #ifdef H5 -->
        <button v-if="desktop" class="rail-profile" aria-label="我的资料" @click="goProfile">
            <image v-if="profile.avatar" class="avatar-image" :src="profile.avatar" mode="aspectFill" />
            <text v-else>{{ getAvatarText(profile.nickname || profile.username) }}</text>
        </button>
        <!-- #endif -->
        <view class="conversation-pane">
            <view class="top-bar">
                <text class="headline page-title">聊天</text>
                <button class="add-btn" aria-label="聊天操作" :aria-expanded="showQuickMenu" @click="toggleQuickMenu">
                    <view class="add-icon" aria-hidden="true"></view>
                </button>
            </view>

            <view class="search-entry">
                <text class="search-icon" aria-hidden="true"></text>
                <input v-model="keyword" class="search-input" placeholder="搜索聊天" placeholder-class="search-placeholder" aria-label="搜索聊天" />
                <button v-if="keyword" class="clear-search" aria-label="清空搜索" @click="keyword = ''">×</button>
            </view>

            <scroll-view
                class="conversation-scroll"
                scroll-y
                refresher-enabled
                refresher-background="var(--list-surface)"
                :refresher-default-style="appThemeClass === 'im-theme-dark' ? 'white' : 'black'"
                :refresher-triggered="refreshing"
                @refresherrefresh="refreshList"
            >
                <view v-if="loading && !conversations.length" class="empty-wrap">
                    <text class="muted">正在加载会话...</text>
                </view>

                <view v-else-if="!conversations.length" class="empty-wrap">
                    <text class="empty-title">暂无聊天记录</text>
                    <button class="contacts-link" @click="goDiscover">去通讯录找朋友</button>
                </view>

                <view v-else-if="!visibleConversations.length" class="empty-wrap">
                    <text class="empty-title">没有匹配的聊天</text>
                    <button class="contacts-link" @click="goDiscover">去通讯录找朋友</button>
                </view>

                <view v-else class="conversation-list">
                    <view
                        v-for="item in visibleConversations"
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
                            :class="{ pinned: item.isPinned, selected: desktop && activeConversation?.id === item.id }"
                            role="button"
                            tabindex="0"
                            @keydown.enter.prevent="goChat(item)"
                            @contextmenu.prevent="openMenu(item)"
                            :style="{ transform: `translateX(${getRowOffset(item)}rpx)` }"
                            @tap="goChat(item)"
                            @longpress="openMenu(item)"
                        >
                            <view class="avatar-wrap">
                                <view class="avatar" :class="{ 'group-avatar': Number(item.type) === 2 }">
                                    <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                                    <text v-else>{{ getAvatarText(item.title) }}</text>
                                </view>
                                <view v-if="item.unreadCount > 0" class="badge" :class="{ 'badge-muted': item.isMuted }" :aria-label="item.unreadCount + ' 条未读消息'">
                                    <text v-if="!item.isMuted">{{ item.unreadCount > 99 ? '99+' : item.unreadCount }}</text>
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

        <!-- #ifdef H5 -->
        <view v-if="desktop" class="chat-pane">
            <ChatPanel
                v-if="activeConversation"
                :key="activeConversation.id"
                :conversation-id="activeConversation.id"
                :route-title="activeConversation.title || ''"
                :active="pageVisible"
                embedded
                @close="activeConversation = null"
            />
            <view v-else class="chat-placeholder">
                <image class="empty-chat-icon" src="/static/tabbar/chat.svg" mode="aspectFit" />
                <text>选择一个聊天</text>
            </view>
        </view>
        <!-- #endif -->

        <view v-if="showQuickMenu" class="quick-menu-mask" @click="closeQuickMenu">
            <view class="quick-menu" @click.stop>
                <button class="quick-item" @click="handleQuickAction('create-group')">
                    <text class="quick-icon chat-bubble" aria-hidden="true"></text>
                    <text>发起群聊</text>
                </button>
                <button class="quick-item" @click="handleQuickAction('add-friend')">
                    <text class="quick-icon add-person" aria-hidden="true"></text>
                    <text>添加朋友</text>
                </button>
            </view>
        </view>
    </view>
</template>

<script>
// #ifdef H5
import ChatPanel from '@/components/chat/ChatPanel.vue';
// #endif
import signalr from '@/utils/signalr.js';
import { conversationApi, friendRequestApi, momentApi } from '@/utils/api.js';
import { getToken, getUserInfo, showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { syncAppearanceChrome } from '@/utils/theme.js';
import { getTimeValue, parseAppDate } from '@/utils/time.js';

export default {
    // #ifdef H5
    components: { ChatPanel },
    // #endif
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            pageVisible: false,
            activeConversation: null,
            keyword: '',
            profile: {},
            reloadRequested: false,
            conversations: [],
            loading: false,
            refreshing: false,
            boundRealtimeUpdate: null,
            boundConversationRefresh: null,
            activeSwipeId: '',
            showQuickMenu: false,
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
    computed: {
        visibleConversations() {
            const keyword = this.keyword.trim().toLocaleLowerCase();
            return keyword
                ? this.conversations.filter((item) => (item.title || '').toLocaleLowerCase().includes(keyword))
                : this.conversations;
        }
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.updateWindowLayout(info.windowWidth);
        this.screenWidth = info.windowWidth || 375;
        this.boundRealtimeUpdate = this.handleRealtimeUpdate.bind(this);
        this.boundConversationRefresh = () => this.loadConversations();
        this.bindRealtime();
    },
    onShow() {
        this.$nextTick(syncAppearanceChrome);
        this.pageVisible = true;
        this.profile = getUserInfo() || {};
        if (!getToken()) {
            uni.reLaunch({
                url: '/pages/login/login'
            });
            return;
        }

        this.ensureRealtimeConnected();
        this.loadConversations();
    },
    onHide() {
        this.pageVisible = false;
        this.closeQuickMenu();
    },
    onResize({ size }) {
        this.updateWindowLayout(size.windowWidth);
    },
    onUnload() {
        signalr.off('ReceiveMessage', this.boundRealtimeUpdate);
        signalr.off('MessageRecalled', this.boundRealtimeUpdate);
        signalr.off('Reconnected', this.boundRealtimeUpdate);
        uni.$off('conversation-refresh', this.boundConversationRefresh);
    },
    methods: {
        updateWindowLayout(width) {
            this.screenWidth = width || 375;
            // #ifdef H5
            const desktop = this.screenWidth >= 860;
            if (this.desktop && !desktop) {
                this.activeConversation = null;
            }
            this.desktop = desktop;
            // #endif
        },

        goProfile() {
            uni.switchTab({ url: '/pages/profile/profile' });
        },

        bindRealtime() {
            signalr.on('ReceiveMessage', this.boundRealtimeUpdate);
            signalr.on('MessageRecalled', this.boundRealtimeUpdate);
            signalr.on('Reconnected', this.boundRealtimeUpdate);
            uni.$on('conversation-refresh', this.boundConversationRefresh);
        },

        async loadConversations() {
            if (this.loading) {
                this.reloadRequested = true;
                return;
            }

            this.loading = true;
            try {
                const data = await conversationApi.getMine();
                this.conversations = (data || []).sort((left, right) => {
                    if (left.isPinned !== right.isPinned) {
                        return left.isPinned ? -1 : 1;
                    }

                    return getTimeValue(right.lastMessageTime) - getTimeValue(left.lastMessageTime);
                });
                if (this.activeConversation) {
                    this.activeConversation = this.conversations.find((item) => item.id === this.activeConversation.id) || null;
                }
                await this.syncBadges();
            } catch (error) {
                console.error('加载会话失败', error);
                showToast(error.message || '加载会话失败');
            } finally {
                this.loading = false;
                this.refreshing = false;
                if (this.reloadRequested) {
                    this.reloadRequested = false;
                    this.loadConversations();
                }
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

            if (this.desktop) {
                this.activeConversation = item;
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

        toggleQuickMenu() {
            this.showQuickMenu = !this.showQuickMenu;
        },

        closeQuickMenu() {
            this.showQuickMenu = false;
        },

        handleQuickAction(action) {
            this.closeQuickMenu();
            uni.setStorageSync('contactsAction', action);
            uni.switchTab({
                url: '/pages/contacts/contacts'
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
                        success: ({ confirm }) => resolve(confirm),
                        fail: () => resolve(false)
                    });
                });

                if (!confirmed) {
                    return;
                }

                await conversationApi.remove(item.id);
                this.conversations = this.conversations.filter((conversation) => conversation.id !== item.id);
                if (this.activeConversation?.id === item.id) {
                    this.activeConversation = null;
                }
                this.closeSwipe();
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
            if (date.toDateString() === now.toDateString()) {
                return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
            }

            const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
            if (date.toDateString() === yesterday.toDateString()) {
                return '昨天';
            }

            if (date.getFullYear() !== now.getFullYear()) {
                return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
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
    --conversation-width: clamp(280px, 28vw, 352px);
    --list-surface: var(--wx-card);
    height: calc(100vh - var(--window-bottom, 0px));
    height: calc(100dvh - var(--window-bottom, 0px));
    overflow: hidden;
    background: var(--list-surface);
    color: var(--wx-text);
}

.conversation-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    background: var(--list-surface);
}

.top-bar {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: space-between;
    box-sizing: content-box;
    min-height: 112rpx;
    padding: var(--status-inset, 0px) 24rpx 0 32rpx;
    background: var(--wx-nav);
}

.page-title {
    font-size: 46rpx;
    line-height: 1.2;
}

.add-btn,
.clear-search {
    display: grid;
    flex: 0 0 auto;
    place-items: center;
    color: var(--wx-text-2);
    line-height: 1;
    cursor: pointer;
}

.add-btn {
    width: 84rpx;
    height: 84rpx;
    border-radius: 20rpx;
}

.add-btn:active,
.add-btn[aria-expanded="true"] {
    background: var(--wx-pressed);
}

.add-btn:focus-visible,
.clear-search:focus-visible,
.conversation-row:focus-visible,
.quick-item:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: -2px;
}

.add-icon {
    position: relative;
    width: 46rpx;
    height: 46rpx;
    border: 2rpx solid currentColor;
    border-radius: 50%;

    &::before,
    &::after {
        content: '';
        position: absolute;
        top: 50%;
        left: 50%;
        width: 20rpx;
        height: 2rpx;
        border-radius: 2rpx;
        background: currentColor;
        transform: translate(-50%, -50%);
    }

    &::after {
        transform: translate(-50%, -50%) rotate(90deg);
    }
}

.search-entry {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    position: relative;
    gap: 18rpx;
    height: 76rpx;
    margin: 8rpx 32rpx 16rpx;
    padding: 0 22rpx;
    border: 1rpx solid transparent;
    border-radius: 16rpx;
    background: var(--wx-input);
    color: var(--wx-text-3);

    &:focus-within {
        border-color: var(--wx-brand);
    }
}

.search-icon {
    position: relative;
    flex: 0 0 auto;
    width: 22rpx;
    height: 22rpx;
    border: 2rpx solid currentColor;
    border-radius: 50%;

    &::after {
        content: '';
        position: absolute;
        width: 10rpx;
        height: 2rpx;
        left: 84%;
        top: 88%;
        border-radius: 2rpx;
        transform: rotate(45deg);
        background: currentColor;
    }
}

.search-input {
    flex: 1;
    min-width: 0;
    color: var(--wx-text);
    font-size: 28rpx;
}

.search-entry :deep(.search-placeholder) {
    color: var(--wx-text-3);
}

.clear-search {
    width: 64rpx;
    height: 100%;
    margin-right: -16rpx;
    border-radius: 12rpx;
    font-size: 36rpx;
}

.conversation-scroll {
    height: 0;
    flex: 1 1 0%;
}

.swipe-row {
    position: relative;
    overflow: hidden;
    touch-action: pan-y;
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
    display: grid;
    place-items: center;
    width: 118rpx;
    padding: 0 6rpx;
    color: #fff;
    font-size: 24rpx;
    text-align: center;
}

.pin-btn { background: #68717a; }
.delete-btn { background: var(--wx-danger); color: var(--wx-card); }

.conversation-row {
    --row-gutter: 32rpx;
    --row-avatar-size: 88rpx;
    --row-gap: 24rpx;
    display: flex;
    align-items: center;
    gap: var(--row-gap);
    min-height: 136rpx;
    padding: 20rpx var(--row-gutter);
    position: relative;
    z-index: 1;
    background: var(--list-surface);
    transition: transform 0.18s ease, background-color 0.12s ease;

    &.pinned { background: var(--wx-card-muted); }
    &:active { background: var(--wx-pressed); }
}

.swipe-row:not(:last-child) .conversation-row::after {
    content: '';
    position: absolute;
    right: var(--row-gutter);
    bottom: 0;
    left: calc(var(--row-gutter) + var(--row-avatar-size) + var(--row-gap));
    height: 1rpx;
    background: var(--wx-line-soft);
}

.avatar-wrap {
    position: relative;
    flex: 0 0 auto;
}

.avatar,
.rail-profile {
    display: grid;
    place-items: center;
    width: var(--row-avatar-size, 88rpx);
    height: var(--row-avatar-size, 88rpx);
    border-radius: 16rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-size: 32rpx;
    font-weight: 600;
    overflow: hidden;
}

.group-avatar {
    background: var(--wx-input);
    color: var(--wx-text-2);
}

.avatar-image {
    display: block;
    width: 100%;
    height: 100%;
}

.badge {
    position: absolute;
    top: -7rpx;
    right: -9rpx;
    display: grid;
    place-items: center;
    min-width: 34rpx;
    height: 34rpx;
    padding: 0 8rpx;
    border-radius: 30rpx;
    background: var(--wx-danger);
    color: var(--wx-card);
    font-size: 20rpx;
    font-weight: 600;
    box-shadow: 0 0 0 3rpx var(--list-surface);
}

.badge-muted {
    top: -3rpx;
    right: -4rpx;
    width: 16rpx;
    min-width: 16rpx;
    height: 16rpx;
    padding: 0;
}

.conversation-main { flex: 1; min-width: 0; }

.row-top,
.row-bottom {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12rpx;
}

.row-top { margin-bottom: 6rpx; }
.name { flex: 1; min-width: 0; font-size: 32rpx; font-weight: 600; }
.preview { color: var(--wx-text-2); font-size: 26rpx; }
.time, .status-tip { flex-shrink: 0; color: var(--wx-text-3); font-size: 22rpx; white-space: nowrap; }

.preview-line {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8rpx;
}

.mention-alert {
    flex: 0 0 auto;
    color: var(--wx-danger);
    font-size: 24rpx;
    white-space: nowrap;
}

.preview {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.empty-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10rpx;
    padding: 108rpx 32rpx 60rpx;
    color: var(--wx-text-2);
    font-size: 28rpx;
}

.empty-title { color: var(--wx-text); font-weight: 500; }
.contacts-link {
    min-height: 72rpx;
    padding: 6rpx 18rpx;
    border-radius: 12rpx;
    color: var(--wx-brand-deep);
    font-size: 26rpx;
    line-height: 60rpx;
}

.quick-menu-mask {
    position: fixed;
    inset: 0;
    z-index: 50;
}

.quick-menu {
    position: absolute;
    top: calc(var(--status-inset, 0px) + 104rpx);
    right: 24rpx;
    width: 300rpx;
    border: 1rpx solid var(--wx-line);
    border-radius: 20rpx;
    overflow: hidden;
    background: var(--wx-card);
    color: var(--wx-text);
    box-shadow: var(--wx-shadow, 0 8px 24px rgba(0, 0, 0, 0.16));
}

.quick-item {
    display: flex;
    align-items: center;
    gap: 18rpx;
    width: 100%;
    min-height: 92rpx;
    padding: 0 22rpx;
    color: var(--wx-text);
    text-align: left;
    font-size: 28rpx;
    line-height: 1.2;
    cursor: pointer;

    & + & {
        border-top: 1rpx solid var(--wx-line-soft);
    }

    &:active { background: var(--wx-pressed); }
}

.quick-icon {
    width: 32rpx;
    height: 32rpx;
    position: relative;
    flex: 0 0 auto;
    color: var(--wx-text-2);
}

.chat-bubble {
    height: 25rpx;
    border: 2rpx solid currentColor;
    border-radius: 8rpx;

    &::after {
        content: '';
        position: absolute;
        left: 6rpx;
        bottom: -5rpx;
        width: 7rpx;
        height: 7rpx;
        border-bottom: 2rpx solid currentColor;
        border-right: 2rpx solid currentColor;
        background: var(--wx-card);
        transform: rotate(45deg);
    }
}

.add-person {
    &::before {
        content: '';
        position: absolute;
        left: 5rpx;
        top: 0;
        width: 13rpx;
        height: 13rpx;
        border: 2rpx solid currentColor;
        border-radius: 50%;
    }

    &::after {
        content: '+';
        position: absolute;
        right: -1rpx;
        bottom: 1rpx;
        font-size: 27rpx;
        font-weight: 500;
        line-height: 1;
    }
}

.desktop {
    position: fixed;
    z-index: 3;
    inset: 0 0 0 var(--im-desktop-rail, 68px);
    height: auto;
    display: grid;
    grid-template-columns: var(--conversation-width) minmax(0, 1fr);

    .conversation-pane {
        --list-surface: var(--wx-card);
        border-right: 1px solid var(--wx-line);
    }

    .rail-profile {
        position: fixed;
        z-index: 999;
        top: 20px;
        left: 16px;
        width: 36px;
        height: 36px;
        border-radius: 8px;
        font-size: 15px;
    }

    .top-bar { min-height: 54px; padding: 0 14px 0 16px; background: var(--list-surface); }
    .page-title { font-size: 17px; }
    .add-btn { width: 32px; height: 32px; border-radius: 8px; }
    .add-icon { width: 21px; height: 21px; }
    .add-btn:hover, .quick-item:hover { background: var(--wx-pressed); }

    .search-entry { height: 34px; margin: 0 16px 10px; padding: 0 10px; gap: 10px; border-radius: 8px; }
    .search-icon { width: 11px; height: 11px; }
    .search-icon::after { width: 4px; }
    .search-input { font-size: 13px; }
    .clear-search { width: 25px; margin-right: -8px; font-size: 17px; }

    .conversation-row {
        --row-gutter: 16px;
        --row-avatar-size: 42px;
        --row-gap: 12px;
        min-height: 69px;
        padding: 10px var(--row-gutter);
        cursor: pointer;

        &:hover { background: var(--wx-pressed); }
        &.selected { background: var(--wx-accent-muted); box-shadow: inset 3px 0 var(--wx-brand); }
    }

    .avatar { border-radius: 8px; font-size: 16px; }
    .badge { min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px; }
    .badge-muted { width: 8px; min-width: 8px; height: 8px; padding: 0; }
    .row-top { margin-bottom: 4px; }
    .name { font-size: 14px; }
    .preview, .mention-alert { font-size: 12px; }
    .time, .status-tip { font-size: 11px; }

    .chat-pane { min-width: 0; min-height: 0; background: var(--wx-chat-bg); }
    .chat-placeholder {
        display: grid;
        height: 100%;
        place-content: center;
        justify-items: center;
        gap: 12px;
        color: var(--wx-text-3);
        font-size: 14px;
    }

    .empty-chat-icon { width: 52px; height: 52px; opacity: 0.72; }

    .quick-menu {
        left: calc(var(--im-desktop-rail, 68px) + var(--conversation-width) - 166px);
        right: auto;
        top: 48px;
        width: 150px;
        border-radius: 10px;
    }

    .quick-item { min-height: 42px; padding: 0 12px; gap: 10px; font-size: 14px; }
    .quick-icon { width: 16px; height: 16px; }
    .chat-bubble { height: 13px; }
}

@media (prefers-reduced-motion: reduce) {
    .conversation-row { transition: none; }
}
</style>
