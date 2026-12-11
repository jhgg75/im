<template>
    <view class="page-shell" :class="[appThemeClass, { desktop, 'mobile-conversations': !desktop }]" :style="{ '--status-inset': statusBarHeight + 'px', '--conversation-width': boundedConversationWidth + 'px' }">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view class="conversation-pane">
            <!-- #ifdef H5 -->
            <DesktopResizeHandle v-if="desktop" axis="x" :label="$ui('调整会话列表宽度')" :value="boundedConversationWidth" :min="220" :max="maxConversationWidth"
                @update:value="conversationWidth = $event" @change="saveConversationWidth" />
            <!-- #endif -->
            <view v-if="!desktop" class="top-bar">
                <text class="headline page-title">{{ $ui('聊天') }}</text>
                <button class="add-btn" :aria-label="$ui('聊天操作')" :aria-expanded="showQuickMenu" @click="toggleQuickMenu">
                    <UiIcon name="plus" />
                </button>
            </view>

            <ConversationAnnouncements :owner="cacheOwner" :active="pageVisible" :desktop="desktop" v-slot="{ showIcon, unread, open }">
            <view class="conversation-search-row" :class="{ 'has-announcement-icon': showIcon }">
              <view class="search-entry">
                <UiIcon name="search" />
                <input v-model="keyword" class="search-input" :placeholder="$ui('搜索聊天')" placeholder-class="search-placeholder" :aria-label="$ui('搜索聊天')" />
                <button v-if="keyword" class="clear-search" :aria-label="$ui('清空搜索')" @click="keyword = ''">
                    <UiIcon name="close" />
                </button>
              </view>
              <button v-if="showIcon" class="announcement-toolbar-button" role="button" tabindex="0" :aria-label="unread ? $ui('系统公告（{n0}条未读）', { n0: unread }) : $ui('系统公告')" @click="open">
                  <UiIcon name="bell" />
                  <text v-if="unread" class="announcement-count" aria-hidden="true">{{ unread > 99 ? '99+' : unread }}</text>
              </button>
              <button v-if="desktop" class="add-btn desktop-add-btn" :aria-label="$ui('聊天操作')" :aria-expanded="showQuickMenu" @click="toggleQuickMenu">
                  <UiIcon name="plus" />
              </button>
            </view>
            </ConversationAnnouncements>

            <scroll-view
                class="conversation-scroll"
                scroll-y
                :refresher-enabled="!desktop"
                refresher-background="var(--list-surface)"
                :refresher-default-style="appThemeClass === 'im-theme-dark' ? 'white' : 'black'"
                :refresher-triggered="refreshing"
                @refresherrefresh="refreshList"
            >
                <LoadingSkeleton v-if="loading && !conversationsLoaded" :label="$ui('正在加载会话列表')" :rows="7" />

                <view v-else-if="conversationsError && !conversations.length" class="empty-wrap" role="alert">
                    <text class="muted">{{ $ui(conversationsError) }}</text><button class="contacts-link" @click="loadConversations">{{ $ui('重新加载') }}</button>
                </view>

                <view v-else-if="!conversations.length" class="empty-wrap">
                    <text class="empty-title">{{ $ui('暂无聊天记录') }}</text>
                    <button class="contacts-link" @click="goDiscover">{{ $ui('去通讯录找朋友') }}</button>
                </view>

                <view v-else-if="!visibleConversations.length" class="empty-wrap">
                    <text class="empty-title">{{ $ui('没有匹配的聊天') }}</text>
                    <button class="contacts-link" @click="goDiscover">{{ $ui('去通讯录找朋友') }}</button>
                </view>

                <view v-else class="conversation-list">
                    <view
                        v-for="(item, index) in visibleConversations"
                        :key="item.id"
                        class="swipe-row"
                        :class="{ 'with-divider': index < visibleConversations.length - 1 }"
                        @touchstart="handleTouchStart($event, item)"
                        @touchmove="handleTouchMove"
                        @touchend="handleTouchEnd(item)"
                        @touchcancel="closeSwipe"
                    >
                        <view class="swipe-actions">
                            <view class="swipe-btn pin-btn" @tap.stop="togglePin(item)">
                                <text>{{ item.isPinned ? $ui('取消置顶') : $ui('置顶') }}</text>
                            </view>
                            <view class="swipe-btn delete-btn" @tap.stop="deleteConversation(item)">
                                <text>{{ $ui('删除') }}</text>
                            </view>
                        </view>

                        <view
                            :id="`conversation-${item.id}`"
                            class="conversation-row"
                            :class="{ pinned: item.isPinned, selected: desktop && activeConversation?.id === item.id }"
                            role="button"
                            tabindex="0"
                            @keydown.enter.prevent="goChat(item)"
                            @keydown="handleConversationMenuKey($event, item)"
                            @contextmenu.prevent="handleConversationContext($event, item)"
                            :style="{ transform: `translateX(${getRowOffset(item)}rpx)` }"
                            @tap="goChat(item)"
                            @longpress="handleConversationLongPress(item)"
                            @touchend="finishConversationLongPress($event, item)"
                            @touchcancel="pendingConversationPress = ''"
                        >
                            <view class="avatar-wrap">
                                <view class="avatar" :class="{ 'group-avatar': Number(item.type) === 2 }">
                                    <GroupAvatar v-if="Number(item.type) === 2" :members="item.avatarMembers || []" :label="item.title" />
                                    <image v-else-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                                    <text v-else>{{ getAvatarText(item.title) }}</text>
                                </view>
                                <view v-if="item.unreadCount > 0" class="badge" :class="{ 'badge-muted': item.isMuted }" :aria-label="item.unreadCount + $ui(' 条未读消息')">
                                    <text v-if="!item.isMuted">{{ item.unreadCount > 99 ? '99+' : item.unreadCount }}</text>
                                </view>
                            </view>

                            <view class="conversation-main">
                                <view class="row-top">
                                    <text class="headline name ellipsis">{{ item.title || $ui('未命名会话') }}</text>
                                    <text class="time">{{ $ui(formatTime(item.lastMessageTime)) }}</text>
                                </view>
                                <view class="row-bottom">
                                    <view class="preview-line">
                                        <text v-if="item.hasUnreadMention" class="mention-alert">{{ $ui('[有人@我]') }}</text>
                                        <EmojiText class="preview" :text="formatPreview(item)" single-line />
                                    </view>
                                    <view v-if="item.isMuted" class="mute-indicator" role="img" :aria-label="$ui('消息免打扰')"></view>
                                    <text v-else-if="item.isPinned" class="status-tip">{{ $ui('置顶') }}</text>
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
                :initial-conversation="activeConversation"
                :active="pageVisible"
                embedded
                @close="activeConversation = null"
                @open-chat="openDialogConversation"
            />
            <view v-else class="chat-placeholder">
                <image class="empty-chat-icon" src="/static/tabbar/chat.svg" mode="aspectFit" />
                <text>{{ $ui('选择一个聊天') }}</text>
            </view>
        </view>
        <!-- #endif -->

        <ContextMenu v-if="conversationMenu" :menu="conversationMenu" :label="$ui('会话操作')"
            @close="closeConversationMenu" @select="selectConversationAction" />
        <!-- #ifdef H5 -->
        <AddFriendDialog v-if="desktop && showAddFriendDialog" @close="showAddFriendDialog = false" @open-chat="openDialogConversation" />
        <CreateGroupDialog v-if="desktop && showCreateGroupDialog" @close="showCreateGroupDialog = false" @open-chat="openDialogConversation" />
        <!-- #endif -->

        <view v-if="showQuickMenu" class="quick-menu-mask" @click="closeQuickMenu">
            <view class="quick-menu" @click.stop>
                <button class="quick-item" @click="handleQuickAction('create-group')">
                    <UiIcon name="group-chat" />
                    <text>{{ $ui('发起群聊') }}</text>
                </button>
                <button class="quick-item" @click="handleQuickAction('add-friend')">
                    <UiIcon name="user-plus" />
                    <text>{{ $ui('添加朋友') }}</text>
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { showModal } from '@/utils/request.js';
import { translateUi } from '@/utils/i18n.js';

import ContextMenu from '@/components/ContextMenu.vue';
import UiIcon from '@/components/UiIcon.vue';
import EmojiText from '@/components/EmojiText.vue';
import GroupAvatar from '@/components/GroupAvatar.vue';
import ConversationAnnouncements from '@/components/ConversationAnnouncements.vue';
// #ifdef H5
import ChatPanel from '@/components/chat/ChatPanel.vue';
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
import AddFriendDialog from '@/components/AddFriendDialog.vue';
import CreateGroupDialog from '@/components/CreateGroupDialog.vue';
import DesktopResizeHandle from '@/components/DesktopResizeHandle.vue';
// #endif
import signalr from '@/utils/signalr.js';
import { conversationApi, friendRequestApi, messageApi, momentApi } from '@/utils/api.js';
import { getToken, getUserInfo, showToast } from '@/utils/request.js';
import { tokenSessionId } from '@/utils/clientSession.js';
import { conversationCache, clearConversationCache } from '@/utils/conversationCache.js';
import { syncConversationBadges, syncTabBarBadges } from '@/utils/tabbar.js';
import { formatMessagePreview } from '@/utils/notifications.js';
import { syncAppearanceChrome } from '@/utils/theme.js';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';
import { getTimeValue, parseAppDate } from '@/utils/time.js';
import { isTouchContext, locateContextMenu } from '@/utils/contextMenu.js';

let observingPage = null;

export default {
    components: {
        EmojiText,
        ContextMenu,
        UiIcon,
        GroupAvatar,
        ConversationAnnouncements,
        // #ifdef H5
        ChatPanel,
        AddFriendDialog,
        CreateGroupDialog,
        DesktopRailProfile,
        DesktopResizeHandle
        // #endif
    },
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            pageVisible: false,
            activeConversation: null,
            conversationOpenRevision: 0,
            keyword: '',
            reloadRequested: false,
            conversations: [],
            conversationsLoaded: false,
            cacheOwner: '',
            loading: false,
            conversationsError: '',
            refreshing: false,
            conversationRefreshTimer: null,
            conversationRefreshStartedAt: 0,
            activityBadgeLoading: false,
            activityBadgesRefreshedAt: 0,
            friendBadgeRevision: 0,
            momentBadgeRevision: 0,
            pendingFriendCount: null,
            momentNotificationCount: null,
            activeSwipeId: '',
            showQuickMenu: false,
            showAddFriendDialog: false,
            showCreateGroupDialog: false,
            conversationMenu: null,
            pendingConversationPress: '',
            swipeActionWidth: 236,
            screenWidth: 375,
            conversationWidth: 240,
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
        maxConversationWidth() { return Math.max(220, Math.min(480, this.screenWidth - 68 - 360)); },
        boundedConversationWidth() { return Math.max(220, Math.min(this.maxConversationWidth, this.conversationWidth)); },
        visibleConversations() {
            const keyword = this.keyword.trim().toLocaleLowerCase();
            return keyword
                ? this.conversations.filter((item) => (item.title || '').toLocaleLowerCase().includes(keyword))
                : this.conversations;
        }
    },
    onLoad() {
        const savedWidth = Number(uni.getStorageSync('im-desktop-conversation-width'));
        if (savedWidth >= 220 && savedWidth <= 480) this.conversationWidth = savedWidth;
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.updateWindowLayout(info.windowWidth);
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(({ width }) => this.updateWindowLayout(width));
        // #endif
    },
    onShow() {
        this.$nextTick(syncAppearanceChrome);
        this.pageVisible = true;
        if (!getToken()) {
            clearConversationCache();
            uni.reLaunch({
                url: '/pages/login/login'
            });
            return;
        }

        const user = getUserInfo();
        const owner = `${user?.id || user?.userId || ''}:${tokenSessionId(getToken())}`;
        if (conversationCache.owner !== owner) { clearConversationCache(); conversationCache.owner = owner; }
        if (this.cacheOwner !== owner) {
            this.cacheOwner = owner;
            this.conversations = conversationCache.items;
            this.conversationsLoaded = conversationCache.loaded;
            this.keyword = conversationCache.keyword;
            this.activeConversation = this.desktop ? this.conversations.find(item => item.id === conversationCache.activeId) || null : null;
        }
        if (this.desktop) {
            const conversation = uni.getStorageSync('desktopOpenConversation');
            if (conversation && typeof conversation === 'object' && conversation.id) {
                uni.removeStorageSync('desktopOpenConversation');
                this.conversationOpenRevision += 1;
                this.activeConversation = conversation;
            }
        }

        this.observeConversations();
        this.ensureRealtimeConnected();
        if (!conversationCache.loaded || conversationCache.dirty) this.loadConversations();
        this.$nextTick(() => {
            // #ifdef H5
            const scroller = this.$el?.querySelector('.conversation-scroll .uni-scroll-view > .uni-scroll-view');
            if (scroller && conversationCache.owner === owner) scroller.scrollTop = conversationCache.scrollTop;
            // #endif
        });
        syncTabBarBadges({
            pendingFriendCount: this.pendingFriendCount,
            momentNotificationCount: this.momentNotificationCount
        });
        if (Date.now() - this.activityBadgesRefreshedAt >= 60_000) {
            this.refreshActivityBadges();
        }
    },
    onHide() {
        this.saveConversationCacheView();
        this.pageVisible = false;
        this.closeQuickMenu();
        this.showAddFriendDialog = false;
        this.showCreateGroupDialog = false;
        this.closeConversationMenu();
        this.pendingConversationPress = '';
    },
    onResize({ size }) {
        this.closeConversationMenu();
        this.updateWindowLayout(size.windowWidth);
    },
    onUnload() {
        this.saveConversationCacheView();
        this.stopWebLayout?.();
        this.stopObservingConversations();
    },
    methods: {
        saveConversationCacheView() {
            if (this.cacheOwner !== conversationCache.owner || !getToken()) return;
            conversationCache.activeId = this.activeConversation?.id || '';
            conversationCache.keyword = this.keyword;
            // #ifdef H5
            const scroller = this.$el?.querySelector('.conversation-scroll .uni-scroll-view > .uni-scroll-view');
            if (scroller) conversationCache.scrollTop = scroller.scrollTop;
            // #endif
        },
        saveConversationWidth() { uni.setStorageSync('im-desktop-conversation-width', this.boundedConversationWidth); },
        updateWindowLayout(width) {
            this.screenWidth = width || 375;
            // #ifdef H5
            const layout = getWebLayout();
            this.screenWidth = layout.width;
            const desktop = layout.desktop;
            if (this.desktop && !desktop) {
                this.activeConversation = null;
                this.showCreateGroupDialog = false;
            }
            this.desktop = desktop;
            // #endif
        },

        observeConversations() {
            if (observingPage === this) {
                return;
            }

            // H5 can keep a previous copy of this tab in the history stack.
            observingPage?.stopObservingConversations();
            observingPage = this;
            signalr.on('ReceiveMessage', this.queueConversationRefresh);
            signalr.on('MessageRecalled', this.queueConversationRefresh);
            signalr.on('FriendRequestChanged', this.updateFriendBadge);
            signalr.on('Reconnected', this.handleReconnect);
            uni.$on('conversation-refresh', this.queueConversationRefresh);
            uni.$on('chat-history-access-changed', this.handleHistoryAccessChanged);
            uni.$on('moments-notification-refresh', this.updateMomentBadge);
            uni.$on('desktop-tray-open', this.openTrayConversation);
            uni.$on('desktop-tray-list', this.showTrayConversationList);
        },

        stopObservingConversations() {
            if (observingPage !== this) {
                return;
            }

            observingPage = null;
            clearTimeout(this.conversationRefreshTimer);
            this.conversationRefreshTimer = null;
            this.conversationRefreshStartedAt = 0;
            signalr.off('ReceiveMessage', this.queueConversationRefresh);
            signalr.off('MessageRecalled', this.queueConversationRefresh);
            signalr.off('FriendRequestChanged', this.updateFriendBadge);
            signalr.off('Reconnected', this.handleReconnect);
            uni.$off('conversation-refresh', this.queueConversationRefresh);
            uni.$off('chat-history-access-changed', this.handleHistoryAccessChanged);
            uni.$off('moments-notification-refresh', this.updateMomentBadge);
            uni.$off('desktop-tray-open', this.openTrayConversation);
            uni.$off('desktop-tray-list', this.showTrayConversationList);
        },

        handleHistoryAccessChanged(payload) {
            if (payload?.ready) { this.queueConversationRefresh(); return; }
            this.conversations = this.conversations.map(item => ({ ...item, lastMessageContent: null, lastMessageId: null,
                lastMessageTime: null, unreadCount: 0, hasUnreadMention: false }));
            conversationCache.items = this.conversations;
            syncConversationBadges(this.conversations);
        },

        queueConversationRefresh(payload) {
            if (observingPage !== this) {
                return;
            }

            // Read acknowledgements only change badges, never reorder or replace the list.
            if (payload?.conversationId && Number.isSafeInteger(payload.lastReadSequence) &&
                payload.lastReadSequence >= 0 && Number.isSafeInteger(payload.lastMessageSequence) &&
                payload.lastReadSequence <= payload.lastMessageSequence && Number.isSafeInteger(payload.unreadCount)) {
                const item = this.conversations.find(item => item.id === payload.conversationId);
                if (item && payload.lastReadSequence < item.lastReadSequence) return;
                if (item && payload.lastMessageSequence === item.lastMessageSequence && payload.unreadCount >= 0) {
                    item.lastReadSequence = payload.lastReadSequence;
                    item.unreadCount = payload.unreadCount;
                    if (payload.unreadCount === 0) item.hasUnreadMention = false;
                    syncConversationBadges(this.conversations);
                    return;
                }
            }

            // Group message and read events without delaying the list indefinitely during a burst.
            conversationCache.dirty = true;
            conversationCache.revision += 1;
            const now = Date.now();
            this.conversationRefreshStartedAt ||= now;
            const wait = Math.min(260, Math.max(0, 550 - (now - this.conversationRefreshStartedAt)));
            clearTimeout(this.conversationRefreshTimer);
            this.conversationRefreshTimer = setTimeout(this.loadConversations, wait);
        },

        async loadConversations() {
            clearTimeout(this.conversationRefreshTimer);
            this.conversationRefreshTimer = null;
            this.conversationRefreshStartedAt = 0;
            if (observingPage !== this) {
                return;
            }
            if (this.loading) {
                this.reloadRequested = true;
                return;
            }

            this.loading = true;
            this.conversationsError = '';
            const ownerAtStart = this.cacheOwner;
            const cacheRevision = conversationCache.revision;
            const openRevisionAtStart = this.conversationOpenRevision;
            try {
                const data = await conversationApi.getMine();
                if (observingPage !== this || conversationCache.owner !== ownerAtStart || !getToken()) {
                    return;
                }
                const previousOrder = new Map(this.conversations.map((item, index) => [item.id, index]));
                const currentItems = new Map(this.conversations.map(item => [item.id, item]));
                for (const incoming of data || []) {
                    const current = currentItems.get(incoming.id);
                    if (current && current.lastMessageSequence === incoming.lastMessageSequence && current.lastReadSequence > incoming.lastReadSequence) {
                        incoming.lastReadSequence = current.lastReadSequence;
                        incoming.unreadCount = current.unreadCount;
                        incoming.hasUnreadMention = current.hasUnreadMention;
                    }
                }
                this.conversations = (data || []).sort((left, right) => {
                    if (!!left.isPinned !== !!right.isPinned) {
                        return left.isPinned ? -1 : 1;
                    }

                    return getTimeValue(right.lastMessageTime) - getTimeValue(left.lastMessageTime) ||
                        (previousOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (previousOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
                        String(left.id).localeCompare(String(right.id));
                });
                if (this.activeConversation) {
                    const refreshed = this.conversations.find((item) => item.id === this.activeConversation.id);
                    if (refreshed) this.activeConversation = refreshed;
                    else if (openRevisionAtStart === this.conversationOpenRevision) this.activeConversation = null;
                }
                syncConversationBadges(this.conversations);
                this.conversationsLoaded = true;
                conversationCache.items = this.conversations;
                conversationCache.loaded = true;
                conversationCache.dirty = conversationCache.revision !== cacheRevision;
            } catch (error) {
                if (observingPage !== this || conversationCache.owner !== ownerAtStart || !getToken()) return;
                console.error('加载会话失败', error);
                this.conversationsError = error.message || '加载会话失败';
                showToast(error.message || '加载会话失败');
            } finally {
                this.loading = false;
                this.refreshing = false;
                if (this.reloadRequested) {
                    this.reloadRequested = false;
                    this.queueConversationRefresh();
                }
            }
        },

        refreshList() {
            this.refreshing = true;
            this.loadConversations();
            this.refreshActivityBadges();
        },

        handleReconnect() {
            this.queueConversationRefresh();
            this.refreshActivityBadges();
        },

        async ensureRealtimeConnected() {
            try {
                await signalr.start();
            } catch (error) {
                console.error('会话列表实时连接失败', error);
            }
        },

        goChat(item) {
            if (this.conversationMenu) return;
            if (this.activeSwipeId && this.activeSwipeId === item.id) {
                this.closeSwipe();
                return;
            }

            if (this.activeSwipeId) {
                this.closeSwipe();
                return;
            }

            if (this.desktop) {
                this.conversationOpenRevision += 1;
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
            if (this.desktop && action === 'create-group') {
                this.showCreateGroupDialog = true;
                return;
            }
            if (this.desktop && action === 'add-friend') {
                this.showAddFriendDialog = true;
                return;
            }
            uni.setStorageSync('contactsAction', action);
            uni.switchTab({
                url: '/pages/contacts/contacts'
            });
        },

        openTrayConversation() {
            const conversation = uni.getStorageSync('desktopOpenConversation');
            if (!conversation?.id) return;
            uni.removeStorageSync('desktopOpenConversation');
            this.openDialogConversation(conversation);
        },

        showTrayConversationList() {
            this.activeConversation = null;
            this.keyword = '';
            this.loadConversations();
        },

        openDialogConversation(conversation) {
            if (!conversation?.id) return;
            this.showAddFriendDialog = false;
            this.showCreateGroupDialog = false;
            this.conversationOpenRevision += 1;
            this.activeConversation = conversation;
            this.loadConversations();
        },

        handleConversationContext(event, item) {
            if (isTouchContext(event) || this.pendingConversationPress) return;
            const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null;
            this.openMenu(item, false, point);
        },

        handleConversationMenuKey(event, item) {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                this.openMenu(item, false);
            }
        },

        handleConversationLongPress(item) {
            // #ifdef H5
            this.pendingConversationPress = item.id;
            // #endif
            // #ifndef H5
            this.openMenu(item, true);
            // #endif
        },

        finishConversationLongPress(event, item) {
            if (this.pendingConversationPress === item.id) {
                this.pendingConversationPress = '';
                event.preventDefault?.();
                this.openMenu(item, true);
            }
        },

        async openMenu(item, grid, point = null) {
            this.closeSwipe();
            this.closeQuickMenu();
            const actions = [{ id: 'pin', label: item.isPinned ? '取消置顶' : '置顶聊天', icon: 'pin' }];
            if (item.unreadCount > 0) actions.push({ id: 'read', label: '标为已读', icon: 'check' });
            actions.push(
                { id: 'mute', label: item.isMuted ? '开启通知' : '消息免打扰', icon: item.isMuted ? 'bell' : 'bell-off' },
                { id: 'delete', label: '删除聊天', icon: 'trash', danger: true }
            );
            const menu = await locateContextMenu(this, `#conversation-${item.id}`, actions, { grid, point });
            if (menu && this.pageVisible) this.conversationMenu = { ...menu, item };
        },

        closeConversationMenu() {
            this.conversationMenu = null;
        },

        async selectConversationAction(action) {
            const id = this.conversationMenu?.item.id;
            const item = this.conversations.find(conversation => conversation.id === id);
            this.closeConversationMenu();
            if (!item) return;
            if (action === 'pin') return this.togglePin(item);
            if (action === 'delete') return this.deleteConversation(item);

            try {
                if (action === 'read') {
                    await messageApi.markRead(item.id);
                } else if (action === 'mute') {
                    await conversationApi.setMute(item.id, !item.isMuted);
                }
                await this.loadConversations();
            } catch (error) {
                showToast(error.message || '操作失败');
            }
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

        async togglePin(item) {
            try {
                await conversationApi.setPin(item.id, !item.isPinned);
                this.closeSwipe();
                await this.loadConversations();
            } catch (error) {
                console.error('置顶操作失败', error);
                showToast(error.message || '操作失败');
            }
        },

        async deleteConversation(item) {
            try {
                const confirmed = await new Promise((resolve) => {
                    showModal({
                        title: '删除聊天',
                        content: `将“${item.title || '未命名会话'}”从聊天列表移除？历史消息会保留。`,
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
                await this.loadConversations();
            } catch (error) {
                console.error('删除会话失败', error);
                await this.loadConversations();
                showToast(error.message || '删除失败');
            }
        },

        getAvatarText(title) {
            return avatarInitial(title).toUpperCase();
        },

        formatPreview(item) {
            if (!item.lastMessageContent) {
                return item.type === 2 ? translateUi('群聊已创建') : translateUi('开始打个招呼吧');
            }

            const content = formatMessagePreview(item.lastMessageType, item.lastMessageContent);
            const unreadPrefix = item.isMuted && item.unreadCount > 0 ? `[${item.unreadCount}条] ` : '';
            if (item.lastMessageSenderName && item.type === 2) {
                return `${unreadPrefix}${item.lastMessageSenderName}: ${content}`;
            }

            return unreadPrefix + content;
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
                return translateUi('昨天');
            }

            if (date.getFullYear() !== now.getFullYear()) {
                return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
            }

            return translateUi('{n0}月{n1}日', { n0: (date.getMonth() + 1), n1: (date.getDate()) });
        },

        updateFriendBadge({ pendingReceivedCount } = {}) {
            if (typeof pendingReceivedCount === 'number') {
                this.friendBadgeRevision += 1;
                this.pendingFriendCount = pendingReceivedCount;
                syncTabBarBadges({ pendingFriendCount: pendingReceivedCount });
            }
        },

        updateMomentBadge({ unreadNotificationCount, hasUnseenMoments } = {}) {
            if (typeof unreadNotificationCount === 'number') {
                this.momentBadgeRevision += 1;
                this.momentNotificationCount = unreadNotificationCount;
                syncTabBarBadges({ momentNotificationCount: unreadNotificationCount, hasUnseenMoments });
            }
        },

        async refreshActivityBadges() {
            if (this.activityBadgeLoading || observingPage !== this) {
                return;
            }

            this.activityBadgeLoading = true;
            const friendRevision = this.friendBadgeRevision;
            const momentRevision = this.momentBadgeRevision;
            try {
                const [friends, moments] = await Promise.allSettled([
                    friendRequestApi.getStats(),
                    momentApi.getStats()
                ]);
                if (observingPage !== this) {
                    return;
                }

                if (friends.status === 'fulfilled' && friendRevision === this.friendBadgeRevision) {
                    this.updateFriendBadge(friends.value);
                }
                if (moments.status === 'fulfilled' && momentRevision === this.momentBadgeRevision) {
                    this.updateMomentBadge(moments.value);
                }
                if (friends.status === 'fulfilled' && moments.status === 'fulfilled') {
                    this.activityBadgesRefreshedAt = Date.now();
                }
                for (const result of [friends, moments]) {
                    if (result.status === 'rejected') {
                        console.error('同步活动徽标失败', result.reason);
                    }
                }
            } finally {
                this.activityBadgeLoading = false;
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
    position: relative;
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

.search-entry {
    --ui-icon-size: 17px;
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

.search-input {
    flex: 1;
    min-width: 0;
    color: var(--wx-text);
    font-size: 28rpx;
}

.announcement-toolbar-button {
    --ui-icon-size: 17px;
    position: relative;
    display: grid;
    place-items: center;
    flex: 0 0 30px;
    height: 30px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--wx-text);
    &::after { border: 0; }
    &:hover, &:active { background: var(--wx-pressed); }
    &:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
}
.announcement-count {
    position: absolute;
    top: -3px;
    right: -3px;
    min-width: 15px;
    padding: 0 3px;
    border-radius: 9px;
    background: var(--wx-unread, #f35a50);
    color: #fff;
    font-size: 10px;
    line-height: 15px;
    text-align: center;
}
.mobile-conversations .has-announcement-icon {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 16px 8px;
    .search-entry { flex: 1; min-width: 0; margin: 4px 0 0; }
    .announcement-toolbar-button { flex-basis: 38px; height: 38px; }
}

.search-entry :deep(.search-placeholder) {
    color: var(--wx-text-3);
}

.clear-search {
    --ui-icon-size: 16px;
    width: 64rpx;
    height: 100%;
    margin-right: -16rpx;
    border-radius: 12rpx;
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

.swipe-row.with-divider .conversation-row::after {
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

.avatar {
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
    background: var(--wx-badge);
    color: #fff;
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

.mute-indicator { display: block; flex: 0 0 14px; width: 14px; height: 14px; margin-left: 6px; align-self: center; background: var(--wx-text-3); mask: url('/static/icons/bell-off.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/bell-off.svg') center / contain no-repeat; }
.conversation-row.selected .mute-indicator { background: currentColor; opacity: .65; }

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
    flex: 1;
    min-width: 0;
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
    --ui-icon-size: 19px;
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

.desktop {
    --conversation-width: 240px;
    position: fixed;
    z-index: 3;
    inset: 0 0 0 var(--im-desktop-rail, 68px);
    height: auto;
    display: grid;
    grid-template-columns: var(--conversation-width) minmax(0, 1fr);

    .conversation-pane {
        --list-surface: var(--wx-nav);
        border-right: 1px solid var(--wx-line);
    }

    .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view) { scrollbar-gutter: stable; }
    .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view::-webkit-scrollbar) { width: 6px; }
    .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view::-webkit-scrollbar-track) { background: transparent; }
    .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view::-webkit-scrollbar-thumb) { min-height: 40px; border-radius: 3px; background: var(--wx-scrollbar-thumb); }
    .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view::-webkit-scrollbar-thumb:hover) { background: var(--wx-scrollbar-thumb-hover); }
    @supports not selector(::-webkit-scrollbar) {
        .conversation-scroll :deep(.uni-scroll-view > .uni-scroll-view) { scrollbar-width: thin; scrollbar-color: var(--wx-scrollbar-thumb) transparent; }
    }

    .top-bar { min-height: 54px; padding: 0 14px 0 16px; background: var(--list-surface); }
    .page-title { font-size: 17px; }
    .add-btn { width: 32px; height: 32px; border-radius: 8px; }
    .add-btn:hover { background: var(--wx-pressed); }
    .quick-item:hover, .quick-item:focus-visible, .quick-item:active {
        outline: none;
        background: var(--wx-conversation-selected);
        color: var(--wx-conversation-selected-title);

        :deep(.ui-icon) { filter: var(--wx-conversation-selected-icon-filter); }
    }

    .conversation-search-row { display: flex; flex: 0 0 54px; min-height: 54px; box-sizing: border-box; align-items: center; gap: 8px; padding: 12px; }
    .search-entry { --ui-icon-size: 14px; flex: 1; min-width: 0; height: 30px; margin: 0; padding: 0 9px; gap: 7px; border: 1px solid var(--wx-line-soft); border-radius: 7px; background: var(--wx-list-search); }
    .search-input { font-size: 12px; }
    .clear-search { width: 25px; margin-right: -8px; }
    .desktop-add-btn { --ui-icon-size: 17px; width: 30px; height: 30px; border: 1px solid var(--wx-line-soft); border-radius: 7px; color: var(--wx-text-2); }

    .conversation-row {
        --row-gutter: 12px;
        --row-avatar-size: 36px;
        --row-gap: 10px;
        min-height: 65px;
        padding: 10px var(--row-gutter);
        cursor: pointer;
        transition: none;

        &:hover { background: var(--wx-pressed); }
        &.selected {
            background: var(--wx-conversation-selected);
            color: var(--wx-conversation-selected-title);
            box-shadow: none;
        }
        &.selected .name { color: var(--wx-conversation-selected-title); font-weight: 400; }
        &.selected .preview { color: var(--wx-conversation-selected-meta); }
        &.selected .time, &.selected .status-tip { color: var(--wx-conversation-selected-time); }
        &.selected .mention-alert { color: var(--wx-conversation-selected-mention, var(--wx-danger)); }
        &.selected .badge { box-shadow: 0 0 0 3rpx var(--wx-conversation-selected); }
    }

    .swipe-row.with-divider .conversation-row::after { height: 1px; }
    .swipe-row.with-divider .conversation-row.selected::after { display: none; }
    .avatar { border-radius: 5px; font-size: 16px; }
    .badge { min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px; }
    .badge-muted { width: 8px; min-width: 8px; height: 8px; padding: 0; }
    .row-top { margin-bottom: 4px; }
    .name { font-size: 14px; font-weight: 400; }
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
}

@media (prefers-reduced-motion: reduce) {
    .conversation-row { transition: none; }
}
</style>
