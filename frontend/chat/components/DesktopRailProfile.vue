<template>
    <view v-if="desktop && (profile.id || profile.userId)" class="desktop-rail-tools" :class="appThemeClass">
        <view class="rail-profile" role="button" tabindex="0" :aria-label="`当前账号：${profile.nickname || profile.username || '我'}`" :aria-expanded="profileCardOpen" @tap="openProfileCard">
            <image v-if="profile.avatar" class="rail-avatar" :src="profile.avatar" mode="aspectFill" />
            <text v-else>{{ initial }}</text>
        </view>
        <UserProfilePopover v-if="profileCardOpen" :user-id="profile.id || profile.userId" :user="profile" :anchor="profileAnchor" @close="profileCardOpen = false" @open-chat="openProfileChat" @open-moments="openProfileMoments" />
        <button class="rail-menu-button" role="button" tabindex="0" aria-label="更多" aria-haspopup="menu" :aria-expanded="menuOpen" @tap="toggleMenu">
            <UiIcon name="menu" />
        </button>
        <view v-if="menuOpen" class="rail-menu-host">
            <ContextMenu :menu="menu" label="更多菜单" @close="closeMenu" @select="openPanel" />
        </view>
        <view v-if="panel" class="rail-dialog-overlay" @tap="closePanel">
            <view class="rail-dialog" role="dialog" aria-modal="true" :aria-label="panel === 'settings' ? '设置' : '意见反馈'" @tap.stop>
                <view class="rail-dialog-heading">
                    <text>{{ panel === 'settings' ? '设置' : '意见反馈' }}</text>
                    <button class="rail-dialog-close" role="button" tabindex="0" :disabled="loggingOut" aria-label="关闭窗口" @tap="closePanel"><UiIcon name="close" /></button>
                </view>
                <view v-if="panel === 'settings'" class="rail-dialog-content">
                    <AppearanceSettings ref="appearance" compact />
                    <view v-if="desktopUpdateSupported" class="rail-account-settings">
                        <text class="rail-section-label">软件更新</text>
                        <view class="rail-update-row"><text class="rail-update-version">当前版本 {{ updateState.version }}</text><button class="rail-check-update" role="button" tabindex="0" :disabled="updateChecking || ['checking', 'downloading', 'installing'].includes(updateState.status)" @tap="checkDesktopUpdates"><UiIcon name="refresh" /><text>{{ updateState.status === 'downloaded' ? '重启并更新' : '检查更新' }}</text></button></view>
                        <text v-if="updateState.status === 'downloading'" class="rail-update-status" role="status">正在下载 {{ updateState.percent || 0 }}%，可继续聊天</text>
                        <text v-else-if="updateState.status === 'checking'" class="rail-update-status" role="status">正在检查更新…</text>
                        <text v-else-if="updateState.status === 'current'" class="rail-update-status" role="status">当前已是最新可用版本</text>
                        <text v-else-if="updateState.status === 'error'" class="feedback-error" role="alert">{{ updateState.error }}</text>
                    </view>
                    <view class="rail-account-settings">
                        <text class="rail-section-label">账号</text>
                        <button class="rail-logout" role="button" tabindex="0" :disabled="loggingOut" @tap="logout"><text>{{ loggingOut ? '正在退出...' : '退出登录' }}</text></button>
                    </view>
                </view>
                <view v-else class="rail-dialog-content">
                    <text class="feedback-description">描述遇到的问题或建议，复制后可发送给项目负责人。</text>
                    <textarea v-model="feedback" class="feedback-input" aria-label="反馈内容" placeholder="请填写问题描述或改进建议" maxlength="1000" :disabled="copying" @input="feedbackCopied = false; feedbackError = ''" />
                    <text class="feedback-count">{{ feedback.length }}/1000</text>
                    <text v-if="feedbackError" class="feedback-error" role="alert">{{ feedbackError }}</text>
                    <text v-else-if="feedbackCopied" class="feedback-success" role="status">反馈内容已复制</text>
                    <button class="feedback-copy" role="button" tabindex="0" :disabled="!feedback.trim() || copying" @tap="copyFeedback"><UiIcon name="copy" /><text>{{ copying ? '复制中...' : '复制反馈内容' }}</text></button>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import AppearanceSettings from '@/components/AppearanceSettings.vue';
import UserProfilePopover from '@/components/UserProfilePopover.vue';
import ContextMenu from '@/components/ContextMenu.vue';
import UiIcon from '@/components/UiIcon.vue';
import { authApi } from '@/utils/api.js';
import { clearAuth, getUserInfo } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
import { subscribeWebLayout } from '@/utils/webLayout.js';

export default {
    components: { AppearanceSettings, UserProfilePopover, ContextMenu, UiIcon },
    data() {
        return { profile: {}, desktop: false, profileCardOpen: false, profileAnchor: {}, menuOpen: false, panel: '', feedback: '', copying: false, feedbackCopied: false, feedbackError: '', loggingOut: false,
            desktopUpdateSupported: false, updateChecking: false, updateState: { version: '', status: 'idle' } };
    },
    computed: {
        initial() {
            return Array.from(this.profile.nickname || this.profile.username || '?')[0]?.toUpperCase();
        },
        menu() {
            return {
                style: { left: '22px', bottom: '62px', width: '148px' },
                actions: [
                    { id: 'settings', label: '设置', icon: 'settings' },
                    { id: 'feedback', label: '意见反馈', icon: 'group-chat' }
                ]
            };
        }
    },
    mounted() {
        this.desktopUpdateSupported = typeof window.imDesktop?.checkForUpdates === 'function';
        if (this.desktopUpdateSupported) {
            window.imDesktop.getUpdateState().then(state => { if (state) this.updateState = state; }).catch(() => {});
            this.stopUpdateState = window.imDesktop.onUpdateState(state => { if (state) this.updateState = state; });
        }
        this.loadProfile();
        uni.$on('my-profile-changed', this.loadProfile);
        this.stopWebLayout = subscribeWebLayout(({ desktop }) => {
            this.desktop = desktop;
            if (!desktop) { this.menuOpen = false; this.panel = ''; this.profileCardOpen = false; }
        });
        window.addEventListener('keydown', this.handleKey);
    },
    beforeUnmount() {
        this.stopUpdateState?.();
        uni.$off('my-profile-changed', this.loadProfile);
        this.stopWebLayout?.();
        window.removeEventListener('keydown', this.handleKey);
    },
    methods: {
        async checkDesktopUpdates() {
            if (this.updateChecking) return;
            this.updateChecking = true;
            try { const state = await window.imDesktop.checkForUpdates(); if (state) this.updateState = state; }
            catch { this.updateState = { ...this.updateState, status: 'error', error: '检查更新失败，请稍后重试' }; }
            finally { this.updateChecking = false; }
        },
        loadProfile() {
            this.profile = getUserInfo() || {};
        },
        toggleMenu() {
            this.profileCardOpen = false;
            this.menuOpen = !this.menuOpen;
        },
        openProfileCard() {
            const element = this.$el.querySelector('.rail-profile');
            const rect = element?.getBoundingClientRect();
            this.profileAnchor = rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : {};
            this.menuOpen = false;
            this.profileCardOpen = !this.profileCardOpen;
        },
        openProfileChat(conversation) {
            this.profileCardOpen = false;
            uni.setStorageSync('desktopOpenConversation', conversation);
            uni.switchTab({ url: '/pages/index/index' });
        },
        openProfileMoments(userId) {
            this.profileCardOpen = false;
            uni.navigateTo({ url: `/pages/moments/moments?userId=${encodeURIComponent(userId)}` });
        },
        restoreMenuFocus() {
            this.$nextTick(() => this.$el?.querySelector?.('.rail-menu-button')?.focus());
        },
        closeMenu() {
            this.menuOpen = false;
            this.restoreMenuFocus();
        },
        openPanel(panel) {
            this.menuOpen = false;
            this.panel = panel;
            this.$nextTick(() => this.$el.querySelector('.rail-dialog textarea, .rail-dialog [tabindex="0"]:not([disabled])')?.focus());
        },
        closePanel() {
            if (this.loggingOut || this.copying) return;
            this.panel = '';
            this.restoreMenuFocus();
        },
        handleKey(event) {
            if (!this.desktop || !this.$el?.contains?.(event.target)) return;
            if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ')) {
                const control = event.target.closest('.rail-profile, .rail-menu-button, .context-menu-action, .rail-dialog-close, .rail-logout, .feedback-copy, .appearance-row, .rail-check-update');
                if (control && !control.hasAttribute('disabled')) {
                    event.preventDefault();
                    if (control.matches('.rail-profile')) this.openProfileCard();
                    else if (control.matches('.rail-menu-button')) this.toggleMenu();
                    else if (control.matches('.rail-dialog-close')) this.closePanel();
                    else if (control.matches('.rail-logout')) this.logout();
                    else if (control.matches('.rail-check-update')) this.checkDesktopUpdates();
                    else if (control.matches('.feedback-copy')) this.copyFeedback();
                    else if (control.matches('.appearance-row')) this.$refs.appearance?.changeMode(control.dataset.mode);
                    else if (this.menuOpen) {
                        const actions = [...this.$el.querySelectorAll('.context-menu-action')];
                        const action = this.menu.actions[actions.indexOf(control)];
                        if (action) this.openPanel(action.id);
                    }
                }
            }
            if (!this.panel) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                this.closePanel();
            }
            if (event.key === 'Tab') {
                const focusable = [...this.$el.querySelectorAll('.rail-dialog [tabindex="0"]:not([disabled]), .rail-dialog textarea:not([disabled])')];
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        },
        copyFeedback() {
            if (!this.feedback.trim() || this.copying) return;
            this.copying = true;
            this.feedbackError = '';
            uni.setClipboardData({
                data: this.feedback.trim(),
                success: () => { this.feedbackCopied = true; },
                fail: () => { this.feedbackError = '复制失败，请选中文字手动复制。'; },
                complete: () => { this.copying = false; }
            });
        },
        async logout() {
            if (this.loggingOut) return;
            this.loggingOut = true;
            try {
                await authApi.logout();
            } catch (error) {
                console.error('退出登录请求失败', error);
            }
            try {
                await signalr.stop();
            } catch (error) {
                console.error('停止实时连接失败', error);
            }
            clearAuth();
            uni.reLaunch({ url: '/pages/login/login' });
        }
    }
};
</script>

<style scoped>
.desktop-rail-tools { display: none; }
@media (min-width: 860px) {
    .desktop-rail-tools { display: contents; }
    .rail-profile { position: fixed; z-index: 5; top: 18px; left: calc((var(--im-desktop-rail, 68px) - 36px) / 2); display: grid; place-items: center; width: 36px; height: 36px; overflow: hidden; border-radius: 9px; background: var(--wx-accent-muted); color: var(--wx-brand-deep); font-size: 15px; font-weight: 600; }
    .rail-avatar { display: block; width: 100%; height: 100%; }
    .rail-menu-button { position: fixed; z-index: 5; bottom: 14px; left: calc((var(--im-desktop-rail, 68px) - 36px) / 2); display: grid; place-items: center; width: 36px; height: 36px; margin: 0; padding: 0; border-radius: 5px; color: var(--wx-text-2); --ui-icon-size: 21px; cursor: pointer; }
    .rail-menu-button:hover, .rail-menu-button[aria-expanded='true'], .rail-dialog-close:hover { background: var(--wx-pressed); }
    .rail-menu-button:focus-visible, .rail-dialog button:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
    .rail-menu-host { position: fixed; inset: 0; z-index: 60; }
    .rail-dialog-overlay { position: fixed; inset: 0; z-index: 65; display: flex; align-items: center; justify-content: center; padding: 20px; background: transparent; }
    .rail-dialog { width: 390px; max-width: 100%; max-height: calc(100dvh - 40px); overflow-y: auto; border: 1px solid var(--wx-line); border-radius: 7px; background: var(--wx-card); color: var(--wx-text); box-shadow: 0 4px 22px rgba(0, 0, 0, .18); }
    .rail-dialog-heading { position: relative; display: flex; align-items: center; justify-content: center; min-height: 50px; border-bottom: 1px solid var(--wx-line-soft); font-size: 15px; }
    .rail-dialog-close { position: absolute; right: 10px; display: grid; place-items: center; width: 30px; height: 30px; margin: 0; padding: 0; border-radius: 4px; --ui-icon-size: 17px; }
    .rail-dialog-content { padding: 22px; }
    .rail-account-settings { margin-top: 24px; }
    .rail-section-label { display: block; margin-bottom: 10px; color: var(--wx-text-2); font-size: 13px; }
    .rail-update-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .rail-update-version { color: var(--wx-text-2); font-size: 13px; }
    .rail-check-update { display: flex; align-items: center; gap: 5px; padding: 7px 10px !important; border: 1px solid var(--wx-line) !important; border-radius: 4px; font-size: 12px; --ui-icon-size: 14px; }
    .rail-check-update[disabled] { opacity: .5; }
    .rail-update-status { display: block; margin-top: 8px; color: var(--wx-text-3); font-size: 12px; }
    .rail-logout { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 36px; margin: 0; border: 1px solid var(--wx-line) !important; border-radius: 4px; color: var(--wx-danger) !important; font-size: 13px; --ui-icon-size: 16px; }
    .rail-logout:hover { background: var(--wx-pressed); }
    .feedback-description { display: block; margin-bottom: 14px; color: var(--wx-text-2); font-size: 13px; line-height: 1.7; }
    .feedback-input { width: 100%; height: 148px; padding: 12px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); color: var(--wx-text); font-size: 13px; line-height: 1.7; }
    .feedback-input:focus-within { border-color: var(--wx-brand); }
    .feedback-count { display: block; margin-top: 6px; color: var(--wx-text-3); font-size: 11px; text-align: right; }
    .feedback-error, .feedback-success { display: block; margin-top: 10px; font-size: 12px; line-height: 1.5; }
    .feedback-error { color: var(--wx-danger); }
    .feedback-success { color: var(--wx-brand-deep); }
    .feedback-copy { display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; height: 36px; margin: 18px 0 0; border-radius: 4px; background: var(--wx-brand) !important; color: var(--wx-on-brand) !important; font-size: 13px; --ui-icon-size: 16px; }
    .feedback-copy[disabled] { opacity: .5; }
}
</style>
