<script>
import signalr from './utils/signalr.js';
import { getToken, getUserInfo, invalidateChatSession, showToast } from './utils/request.js';
import { resetChatWire } from './utils/chatWire.js';
import { ensureNotificationPermission, notifyIncomingMessage, notifyIncomingFriendRequest, initializeMessageSound, disposeMessageSound } from './utils/notifications.js';
import { initializeAppearance, disposeAppearance } from './utils/theme.js';
import { tokenSessionId } from './utils/clientSession.js';
import { conversationApi, momentApi } from './utils/api.js';
import { syncTabBarBadges } from './utils/tabbar.js';
import { resetDesktopCacheSession } from './utils/desktopCache.js';
import { ensureChatRetention, lockChatHistory } from './utils/chatRetention.js';
import { initializeDesktopPreferences } from './utils/desktopPreferences.js';
import { initializeLanguage, syncLanguageNavigation } from './utils/i18n.js';
import { preloadEmojiAssets } from './utils/emoji.js';
// #ifdef H5
import { initializeDesktopUpdates } from './utils/desktopUpdates.js';
// #endif

export default {
    onLaunch() {
        // Revalidate before showing history again after background suspension or a disconnected session.
        // #ifdef H5
        this.retentionVisibilityHandler = () => {
            const nativePreview = !!window.imDesktop;
            lockChatHistory('', { preservePreview: nativePreview });
            if (getToken() && (!document.hidden || nativePreview)) {
                void ensureChatRetention(true).catch(error => console.error('同步聊天保留规则失败', error.message));
            }
        };
        document.addEventListener('visibilitychange', this.retentionVisibilityHandler);
        // #endif
        initializeLanguage();
        void preloadEmojiAssets();
        syncLanguageNavigation();
        // #ifdef H5
        if (window.imDesktop?.hasTitleBarOverlay) document.documentElement.classList.add('desktop-window-overlay');
        if (window.imDesktop?.hasWindowMaterial) document.documentElement.classList.add('desktop-window-material');
        // #endif
        initializeAppearance();
        initializeDesktopPreferences();
        initializeMessageSound();
        // #ifdef H5
        this.stopDesktopUpdates = initializeDesktopUpdates();
        this.stopTrayActions = window.imDesktop?.onTrayAction?.(this.handleDesktopTrayAction);
        if (typeof document !== 'undefined' && (!document.title || document.title === 'undefined')) {
            document.title = 'IM即时通讯';
        }
        // #endif

        if (getToken()) {
            signalr.start().catch((error) => {
                console.error('初始化实时连接失败', error);
            });
        }

        ensureNotificationPermission().catch((error) => {
            console.error('通知权限初始化失败', error);
        });

        signalr.on('ReceiveMessage', this.handleGlobalMessage);
        signalr.on('ConversationChanged', this.handleGlobalGroupChange);
        signalr.on('FriendRequestChanged', this.handleFriendRequestNotice);
        signalr.on('AccountSuspended', this.handleAccountSuspended);
        signalr.on('SessionReplaced', this.handleSessionReplaced);
        signalr.on('Closed', this.checkChatSession);
        signalr.on('MomentFeedChanged', this.refreshMomentActivity);
        signalr.on('MomentNotificationChanged', this.refreshMomentActivity);
        signalr.on('Reconnected', this.refreshMomentActivity);
        uni.$on('my-profile-changed', this.refreshMomentActivity);
        if (getToken()) this.refreshMomentActivity();
        uni.$on('chat-session-invalidated', this.clearChatSession);
    },

    onUnload() {
        // #ifdef H5
        document.removeEventListener('visibilitychange', this.retentionVisibilityHandler);
        // #endif
        this.stopTrayActions?.();
        this.stopDesktopUpdates?.();
        disposeAppearance();
        disposeMessageSound();
        signalr.off('ReceiveMessage', this.handleGlobalMessage);
        signalr.off('ConversationChanged', this.handleGlobalGroupChange);
        signalr.off('FriendRequestChanged', this.handleFriendRequestNotice);
        signalr.off('AccountSuspended', this.handleAccountSuspended);
        signalr.off('SessionReplaced', this.handleSessionReplaced);
        signalr.off('Closed', this.checkChatSession);
        signalr.off('MomentFeedChanged', this.refreshMomentActivity);
        signalr.off('MomentNotificationChanged', this.refreshMomentActivity);
        signalr.off('Reconnected', this.refreshMomentActivity);
        uni.$off('my-profile-changed', this.refreshMomentActivity);
        uni.$off('chat-session-invalidated', this.clearChatSession);
    },

    methods: {
        async refreshMomentActivity() {
            const token = getToken();
            if (!token) return;
            const revision = this.momentActivityRevision = (this.momentActivityRevision || 0) + 1;
            try {
                const stats = await momentApi.getStats();
                if (getToken() !== token || revision !== this.momentActivityRevision) return;
                await syncTabBarBadges({ momentNotificationCount: stats.unreadNotificationCount, hasUnseenMoments: stats.hasUnseenMoments });
                if (getToken() !== token || revision !== this.momentActivityRevision) return;
                uni.$emit('moments-notification-refresh', { ...stats, feedOnly: true });
            } catch (error) { console.error('同步朋友圈角标失败', error); }
        },
        async handleDesktopTrayAction(action) {
            const token = getToken();
            if (!token) return;
            try {
                if (action.kind === 'friends') {
                    await new Promise((resolve, reject) => uni.navigateTo({ url: '/pages/friends/new/new', success: () => this.$nextTick(resolve), fail: reject }));
                } else if (action.kind === 'conversation') {
                    const conversation = await conversationApi.getDetail(action.id);
                    if (getToken() !== token) return;
                    uni.setStorageSync('desktopOpenConversation', conversation);
                    await new Promise((resolve, reject) => uni.switchTab({ url: '/pages/index/index', success: () => {
                        uni.$emit('desktop-tray-open'); this.$nextTick(resolve);
                    }, fail: reject }));
                } else if (action.kind === 'list') {
                    uni.removeStorageSync('desktopOpenConversation');
                    await new Promise((resolve, reject) => uni.switchTab({ url: '/pages/index/index', success: () => {
                        uni.$emit('desktop-tray-list'); this.$nextTick(resolve);
                    }, fail: reject }));
                }
            } catch (error) {
                uni.showToast({ title: error.message || '无法打开会话，请重试', icon: 'none' });
            }
        },
        handleFriendRequestNotice(payload) {
            // #ifdef H5
            if (typeof window !== 'undefined') window.imDesktop?.setPendingFriends?.(payload.pendingReceivedCount);
            // #endif
            notifyIncomingFriendRequest(payload).catch(error => console.error('好友申请提醒失败', error));
        },
        handleSessionReplaced(payload) {
            const id = String(payload?.sessionId || '').replace(/-/g, '').toLowerCase();
            if (id && id === tokenSessionId(getToken() || '')) {
                invalidateChatSession(payload.message || '账号已在其他同类型设备登录，当前端已退出');
            }
        },
        handleAccountSuspended(payload) {
            const title = payload?.permanentlySuspended ? '账号已永久封禁' : '账号已被临时封禁';
            const until = payload?.suspendedUntil ? '，解封时间 ' + new Date(payload.suspendedUntil).toLocaleString() : '';
            invalidateChatSession(title + until + (payload?.reason ? '。' + payload.reason : ''));
        },

        async checkChatSession() {
            if (!getToken()) return;
            const { userApi } = await import('./utils/api.js');
            await userApi.getCurrent().catch(() => {});
        },

        clearChatSession() {
            resetDesktopCacheSession();
            resetChatWire();
            signalr.stop().catch(error => console.error('停止实时连接失败', error));
        },

        handleGlobalMessage(payload) {
            notifyIncomingMessage(payload).catch((error) => {
                console.error('系统通知发送失败', error);
            });
        },
        handleGlobalGroupChange(payload) {
            const user = getUserInfo();
            if (payload?.type === 'GroupDissolved' && (payload.dissolvedByAdministrator || payload.creatorId !== (user?.id || user?.userId))) {
                showToast(payload.dissolvedByAdministrator ? '该群已被系统管理员解散' : `“${payload.conversationTitle || '群聊'}”已解散`);
            }
        }
    }
};
</script>

<style lang="scss">
@use './styles/appearance';
@use './styles/mobile-pages';
@use './styles/page-loading';

page,
.im-theme-light,
.im-theme-dark,
.im-theme-wecom {
    background: var(--wx-bg);
    color: var(--wx-text);
    font-family: 'PingFang SC', 'SF Pro Text', 'Hiragino Sans GB', 'Microsoft YaHei', 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif;
}

.emoji-item { font-family: inherit; }

view,
text,
button,
input,
textarea,
scroll-view {
    box-sizing: border-box;
}

.safe-bottom {
    padding-bottom: env(safe-area-inset-bottom);
}

.wx-card {
    background: var(--wx-card);
    border: 1rpx solid var(--wx-line-soft);
    box-shadow: var(--wx-shadow);
}

.headline {
    color: var(--wx-text);
    font-weight: 600;
}

.muted {
    color: var(--wx-text-2);
}

.ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

button {
    border: 0;
    background: transparent;
    padding: 0;
    margin: 0;
    color: inherit;

    &::after {
        display: none;
    }
}

/* #ifdef H5 */
.desktop-window-overlay::before { content: ''; position: fixed; top: 0; left: 0; right: 138px; height: 30px; z-index: 1000; -webkit-app-region: drag; }
.desktop-window-overlay::after { content: ''; position: fixed; top: 0; left: 0; right: 0; height: 30px; z-index: 999; background: var(--wx-window-chrome, var(--wx-rail)); backdrop-filter: blur(24px) saturate(1.12); -webkit-backdrop-filter: blur(24px) saturate(1.12); pointer-events: none; }
html.desktop-window-material,
html.desktop-window-material body,
html.desktop-window-material uni-app,
html.desktop-window-material uni-page-body { background: transparent; }
html.desktop-window-overlay body { padding-top: 30px; box-sizing: border-box; }
html.desktop-window-overlay uni-app, html.desktop-window-overlay uni-page, html.desktop-window-overlay uni-page-wrapper, html.desktop-window-overlay uni-page-body { height: calc(100dvh - 30px); min-height: 0; }
html.desktop-window-overlay .page-shell, html.desktop-window-overlay .page-shell.desktop, html.desktop-window-overlay .discover-page.desktop { height: calc(100dvh - 30px); min-height: calc(100dvh - 30px); }
html.desktop-window-overlay uni-tabbar.uni-tabbar-bottom { top: 30px; }
html.desktop-window-overlay .rail-profile { top: 48px; }
html.desktop-window-overlay uni-page-body > .page-shell.desktop,
html.desktop-window-overlay .desktop-discovery { top: 30px; }
html.desktop-window-overlay uni-page-body > .chat-shell.desktop-chat { height: calc(100dvh - 30px); }
html,
body,
uni-app,
uni-page-body {
    background: var(--wx-bg);
    color: var(--wx-text);
}

.uni-tabbar .uni-tabbar-border {
    background: var(--wx-line) !important;
}

.uni-tabbar__reddot { background-color: var(--wx-badge) !important; }
.uni-tabbar__reddot:not(.uni-tabbar__badge) { box-sizing: border-box; width: 8px !important; height: 8px !important; min-width: 0; min-height: 0; padding: 0 !important; border: 0; border-radius: 50%; }
.uni-tabbar__badge {
    background-color: var(--wx-badge) !important;
    color: #fff !important;
}

.uni-tabbar-bottom .uni-tabbar {
    background: var(--wx-nav) !important;
}

@supports selector(:has(*)) {
    .uni-tabbar-bottom .uni-tabbar__label {
        color: var(--wx-text-2) !important;
    }

    .uni-tabbar-bottom .uni-tabbar__bd:has(img[src*="-selected-"]) {
        .uni-tabbar__label {
            color: var(--wx-brand) !important;
            font-weight: 600;
        }

        .uni-tabbar__icon {
            background: transparent;
            box-shadow: none;
        }
    }
}

.uni-input-placeholder,
.uni-textarea-placeholder {
    color: var(--wx-text-3);
}

.im-theme-light uni-button,
.im-theme-dark uni-button,
.im-theme-wecom uni-button {
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
}

.im-theme-light uni-button::after,
.im-theme-dark uni-button::after,
.im-theme-wecom uni-button::after {
    display: none;
}

.uni-modal,
.uni-actionsheet .uni-actionsheet__menu,
.uni-actionsheet .uni-actionsheet__action,
.uni-actionsheet .uni-actionsheet__title {
    background: var(--wx-card);
    color: var(--wx-text);
}

.uni-modal {
    border-radius: 12px;
}

.uni-modal .uni-modal__bd,
.uni-actionsheet .uni-actionsheet__title {
    color: var(--wx-text-2);
}

.uni-modal .uni-modal__textarea {
    background: var(--wx-input);
    color: var(--wx-text);
}

.uni-modal .uni-modal__btn:active,
.uni-actionsheet .uni-actionsheet__cell:active {
    background: var(--wx-pressed);
}

.uni-modal .uni-modal__ft::after,
.uni-modal .uni-modal__btn::after,
.uni-actionsheet .uni-actionsheet__cell::before,
.uni-actionsheet .uni-actionsheet__title {
    border-color: var(--wx-line);
}

.uni-mask.uni-modal__mask {
    background: var(--wx-overlay);
}

@media (max-width: 859px) {
    .uni-tabbar-bottom .uni-tabbar__icon {
        width: 25px !important;
        height: 25px !important;
    }

    .uni-tabbar-bottom .uni-tabbar__label {
        margin-top: 3px !important;
        font-size: 11px !important;
    }
}

@media (min-width: 860px) {
    uni-actionsheet .uni-actionsheet__menu,
    uni-actionsheet .uni-actionsheet__action { background: var(--wx-card); }
    // uni-app sets its default item color inline.
    uni-actionsheet .uni-actionsheet__cell { color: var(--wx-text) !important; }
    uni-actionsheet .uni-actionsheet__cell:hover,
    uni-actionsheet .uni-actionsheet__cell:active,
    uni-actionsheet .uni-actionsheet__cell:focus-visible {
        outline: none;
        background: var(--wx-conversation-selected);
        color: var(--wx-conversation-selected-title) !important;
    }
    #u-a-p > div > div:last-child { left: auto !important; right: 8px !important; top: 8px !important; width: 44px !important; border-radius: 6px; background: rgba(0, 0, 0, .35); }
    :root { --im-desktop-rail: 68px; }

    .uni-app--showtabbar uni-page-wrapper {
        margin-left: var(--im-desktop-rail);
        width: calc(100% - var(--im-desktop-rail));
        height: 100%;
    }

    .uni-app--showtabbar uni-page-wrapper::after,
    .uni-tabbar-bottom .uni-placeholder,
    .uni-tabbar-bottom .uni-tabbar-border { display: none; }

    uni-tabbar.uni-tabbar-bottom {
        top: 0;
        bottom: 0;
        right: auto;
        width: var(--im-desktop-rail);
        background: var(--wx-rail);
        backdrop-filter: blur(24px) saturate(1.12);
        -webkit-backdrop-filter: blur(24px) saturate(1.12);
        border-right: 1px solid var(--wx-line);
        z-index: 2;
    }

    .uni-tabbar-bottom .uni-tabbar {
        position: static;
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        gap: 4px;
        padding-top: 67px;
        background: transparent !important;
    }

    .uni-tabbar-bottom .uni-tabbar__item { flex: 0 0 auto; }
    .uni-tabbar-bottom .uni-tabbar__item:last-child { display: none; }
    .uni-tabbar-bottom .uni-tabbar__bd {
        width: 52px;
        height: 44px !important;
        border-radius: 6px;
    }

    .uni-tabbar-bottom .uni-tabbar__bd:hover { background: var(--wx-pressed); }
    .uni-tabbar-bottom .uni-tabbar__bd:has(img[src*="-selected-"]) { background: transparent; }
    .uni-tabbar-bottom .uni-tabbar__label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .uni-tabbar-bottom .uni-tabbar__icon { margin-top: 0; }
    .uni-tabbar-bottom .uni-tabbar__bd:has(img[src*="-selected-"]) .uni-tabbar__icon { background: transparent; box-shadow: none; }
}
/* #endif */
</style>
