<template>
    <view class="settings-page" :class="appThemeClass">
        <view class="settings-header" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="settings-toolbar">
                <button
                    class="back-button"
                    role="button"
                    tabindex="0"
                    :aria-label="$ui('返回')"
                    :disabled="passwordBusy"
                    @tap="goBack"
                    @keydown.enter.prevent="goBack"
                    @keydown.space.prevent="goBack"
                >
                    <view class="back-chevron" aria-hidden="true"></view>
                </button>
                <text class="settings-title">{{ $ui('设置') }}</text>
            </view>
        </view>

        <view class="settings-content">
            <LanguageSettings />
            <AppearanceSettings />
            <view class="account-settings">
                <text class="account-title">{{ $ui('账号') }}</text>
                <AccountPasswordSettings :account="account" :can-change-password="canChangePassword" :external-account="externalAccount" :disabled="loggingOut || accountLoading" @busy-change="passwordBusy = $event" />
                <view v-if="accountError" class="account-error" role="alert">{{ $ui(accountError) }}<button @tap="refreshAccount">{{ $ui('重新加载') }}</button></view>
                <button class="logout-button" :disabled="loggingOut || passwordBusy" @tap="logout">{{ loggingOut ? $ui('正在退出...') : $ui('退出登录') }}</button>
            </view>
        </view>
    </view>
</template>

<script>
import AppearanceSettings from '@/components/AppearanceSettings.vue';
import LanguageSettings from '@/components/LanguageSettings.vue';
import AccountPasswordSettings from '@/components/AccountPasswordSettings.vue';
import { authApi, userApi } from '@/utils/api.js';
import { clearAuth, getToken, getUserInfo, setUserInfo } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
// #ifdef H5
import { getWebLayout } from '@/utils/webLayout.js';
// #endif

export default {
    components: { AppearanceSettings, LanguageSettings, AccountPasswordSettings },
    data() {
        return {
            statusBarHeight: 0,
            loggingOut: false, passwordBusy: false, account: '', canChangePassword: false, externalAccount: false, accountLoading: false, accountError: ''
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
    },
    onShow() { this.refreshAccount(); },
    onUnload() { this.disposed = true; },
    methods: {
        applyAccount(profile) { this.account = profile?.username || ''; this.canChangePassword = profile?.isExternalAccount === false; this.externalAccount = profile?.isExternalAccount === true; },
        async refreshAccount() {
            if (this.accountLoading) return;
            const token = getToken(); this.applyAccount(getUserInfo()); this.accountLoading = true; this.accountError = '';
            try {
                const profile = await userApi.getCurrent();
                if (!this.disposed && getToken() === token) { this.applyAccount(profile); setUserInfo(profile); }
            } catch (error) { if (!this.disposed && getToken() === token) this.accountError = error.message || '账号资料加载失败'; }
            finally { this.accountLoading = false; }
        },
        async logout() {
            if (this.loggingOut || this.passwordBusy) return;
            this.loggingOut = true;
            try { await authApi.logout(); }
            catch (error) { console.error('退出登录请求失败', error); }
            finally {
                await signalr.stop();
                clearAuth();
                uni.reLaunch({ url: '/pages/login/login' });
                this.loggingOut = false;
            }
        },
        goBack() {
            if (this.passwordBusy) return;
            uni.navigateBack({
                fail: () => {
                    let url = '/pages/profile/profile';
                    // #ifdef H5
                    if (getWebLayout().desktop) url = '/pages/index/index';
                    // #endif
                    uni.switchTab({ url });
                }
            });
        }
    }
};
</script>

<style lang="scss" scoped>
.settings-page {
    min-height: 100vh;
    padding-bottom: env(safe-area-inset-bottom);
    background: var(--wx-bg);
}

.settings-header {
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line);
}

.settings-toolbar {
    display: grid;
    grid-template-columns: 96rpx 1fr 96rpx;
    align-items: center;
    min-height: 96rpx;
    max-width: 640px;
    margin: 0 auto;
}

.back-button {
    display: grid;
    place-items: center;
    align-self: stretch;
    background: transparent;
    color: var(--wx-text);
    border-radius: 0;
}

.back-button:active {
    background: var(--wx-pressed);
}

.back-chevron {
    width: 20rpx;
    height: 20rpx;
    border-left: 3rpx solid currentColor;
    border-bottom: 3rpx solid currentColor;
    transform: translateX(3rpx) rotate(45deg);
}

.settings-title {
    text-align: center;
    color: var(--wx-text);
    font-size: 34rpx;
    font-weight: 600;
}

.settings-content {
    width: 100%;
    max-width: 568px;
    margin: 0 auto;
    padding: 36rpx 26rpx;
}

.account-settings { margin-top: 28px; }
.account-title { display: block; margin: 0 2px 12px; color: var(--wx-text-2); font-size: 13px; }
.account-error { margin-top: 10px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
.account-error button { display: inline; margin-left: 8px; padding: 0; color: var(--wx-link); font-size: inherit; }
.logout-button { display: flex; align-items: center; justify-content: center; width: 100%; height: 48px; margin-top: 16px; border: 1px solid var(--wx-line-soft); border-radius: 5px; background: var(--wx-card); color: var(--wx-danger); font-size: 16px; }
</style>
