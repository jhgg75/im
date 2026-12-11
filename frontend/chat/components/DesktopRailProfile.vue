<template>
    <view v-if="desktop && (profile.id || profile.userId)" class="desktop-rail-tools" :class="appThemeClass">
        <view class="rail-profile" role="button" tabindex="0" :aria-label="$ui('当前账号：{n0}', { n0: (profile.nickname || profile.username || $ui('我')) })" :aria-expanded="profileCardOpen" @tap="openProfileCard">
            <image v-if="profile.avatar" class="rail-avatar" :src="profile.avatar" mode="aspectFill" />
            <text v-else>{{ initial }}</text>
        </view>
        <UserProfilePopover v-if="profileCardOpen" :user-id="profile.id || profile.userId" :user="profile" :anchor="profileAnchor" @close="profileCardOpen = false" @open-chat="openProfileChat" @open-moments="openProfileMoments" />
        <button class="rail-menu-button" role="button" tabindex="0" :aria-label="$ui('更多')" aria-haspopup="menu" :aria-expanded="menuOpen" @tap="toggleMenu">
            <UiIcon name="menu" />
        </button>
        <view v-if="menuOpen" class="rail-menu-host">
            <ContextMenu :menu="menu" :label="$ui('更多菜单')" @close="closeMenu" @select="openPanel" />
        </view>
        <view v-if="panel" class="rail-dialog-overlay" @tap="closePanel">
            <view class="rail-dialog" :class="{ 'rail-settings-dialog': panel === 'settings' }" role="dialog" aria-modal="true" :aria-label="panel === 'settings' ? $ui('设置') : $ui('意见反馈')" @tap.stop>
                <view class="rail-dialog-heading">
                    <text v-if="panel !== 'settings'">{{ $ui('意见反馈') }}</text>
                    <button class="rail-dialog-close" role="button" tabindex="0" :disabled="loggingOut || submittingFeedback || settingsBusy" :aria-label="$ui('关闭窗口')" @tap="closePanel"><UiIcon name="close" /></button>
                </view>
                <DesktopSettings v-if="panel === 'settings'" :profile="profile" :update-state="updateState" :update-supported="desktopUpdateSupported" :update-checking="updateChecking" :logging-out="loggingOut" @busy-change="settingsBusy = $event" @logout="logout" @check-updates="checkDesktopUpdates" @feedback="openPanel('feedback')" />
                <view v-else class="rail-dialog-content">
                    <text class="feedback-description">{{ $ui('描述遇到的问题或建议，提交后由管理员查看和处理。') }}</text>
                    <textarea v-model="feedback" class="feedback-input" :aria-label="$ui('反馈内容')" :placeholder="$ui('请填写问题描述或改进建议')" maxlength="1000" :disabled="submittingFeedback" @input="feedbackSubmitted = false; feedbackError = ''" />
                    <text class="feedback-count">{{ feedback.length }}/1000</text>
                    <text v-if="feedbackError" class="feedback-error" role="alert">{{ feedbackError }}</text>
                    <text v-else-if="feedbackSubmitted" class="feedback-success" role="status">{{ $ui('反馈已提交，感谢你的建议。') }}</text>
                    <button class="feedback-submit" role="button" tabindex="0" :disabled="!feedback.trim() || submittingFeedback" @tap="submitFeedback"><text>{{ submittingFeedback ? $ui('提交中...') : $ui('提交反馈') }}</text></button>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import DesktopSettings from '@/components/DesktopSettings.vue';
import UserProfilePopover from '@/components/UserProfilePopover.vue';
import ContextMenu from '@/components/ContextMenu.vue';
import UiIcon from '@/components/UiIcon.vue';
import { authApi, feedbackApi } from '@/utils/api.js';
import { clearAuth, getUserInfo } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
import { subscribeWebLayout } from '@/utils/webLayout.js';

export default {
    components: { DesktopSettings, UserProfilePopover, ContextMenu, UiIcon },
    data() {
        return { profile: {}, desktop: false, profileCardOpen: false, profileAnchor: {}, menuOpen: false, panel: '', feedback: '', submittingFeedback: false, feedbackSubmitted: false, feedbackError: '', loggingOut: false, settingsBusy: false,
            desktopUpdateSupported: false, updateChecking: false, updateState: { version: '', status: 'idle' } };
    },
    computed: {
        initial() {
            return avatarInitial(this.profile.nickname || this.profile.username).toUpperCase();
        },
        menu() {
            return {
                style: { left: '22px', bottom: '62px', width: '148px' },
                actions: [
                    { id: 'settings', label: '设置', icon: 'settings' }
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
            if (this.loggingOut || this.submittingFeedback || this.settingsBusy) return;
            this.panel = '';
            this.restoreMenuFocus();
        },
        handleKey(event) {
            if (!this.desktop || !this.$el?.contains?.(event.target)) return;
            if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ')) {
                const control = event.target?.closest?.('.rail-profile, .rail-menu-button, .context-menu-action, .rail-dialog-close, .rail-logout, .feedback-submit, .rail-check-update');
                if (control && !control.hasAttribute('disabled')) {
                    event.preventDefault();
                    if (control.matches('.rail-profile')) this.openProfileCard();
                    else if (control.matches('.rail-menu-button')) this.toggleMenu();
                    else if (control.matches('.rail-dialog-close')) this.closePanel();
                    else if (control.matches('.rail-logout')) this.logout();
                    else if (control.matches('.rail-check-update')) this.checkDesktopUpdates();
                    else if (control.matches('.feedback-submit')) this.submitFeedback();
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
                const focusable = [...this.$el.querySelectorAll('.rail-dialog [tabindex="0"]:not([disabled]), .rail-dialog textarea:not([disabled]), .rail-dialog input:not([disabled]), .rail-dialog select:not([disabled])')].filter(element => element.getClientRects().length);
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        },
        async submitFeedback() {
            if (!this.feedback.trim() || this.submittingFeedback) return;
            this.submittingFeedback = true;
            this.feedbackError = '';
            const content = this.feedback.trim();
            if (!this.feedbackSubmission || this.feedbackSubmission.content !== content) {
                this.feedbackSubmission = { content, requestId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) };
            }
            try {
                await feedbackApi.submit({ ...this.feedbackSubmission, clientVersion: this.updateState.version || 'Web' });
                this.feedbackSubmitted = true; this.feedback = ''; this.feedbackSubmission = null;
            } catch (error) { this.feedbackError = error.message || '提交失败，请重试'; }
            finally { this.submittingFeedback = false; }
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
    .rail-settings-dialog { --settings-surface: #fafafa; --settings-sidebar: #eeeef0; display: flex; flex-direction: column; width: 640px; height: min(560px, calc(100dvh - 40px)); overflow: hidden; background: var(--settings-surface); }
    .im-theme-dark .rail-settings-dialog { --settings-surface: #2b2b2c; --settings-sidebar: #2f2f30; }
    .rail-settings-dialog .rail-dialog-heading { flex: 0 0 36px; min-height: 36px; border: 0; background: linear-gradient(to right, var(--settings-sidebar) 160px, var(--settings-surface) 160px); }
    .rail-settings-dialog :deep(.desktop-settings) { flex: 1; height: auto; min-height: 0; }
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
    .feedback-submit { display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; height: 36px; margin: 18px 0 0; border-radius: 4px; background: var(--wx-brand) !important; color: var(--wx-on-brand) !important; font-size: 13px; --ui-icon-size: 16px; }
    .feedback-submit[disabled] { opacity: .5; }
}
</style>
