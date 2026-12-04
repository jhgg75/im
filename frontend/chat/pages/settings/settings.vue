<template>
    <view class="settings-page" :class="appThemeClass">
        <view class="settings-header" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="settings-toolbar">
                <button
                    class="back-button"
                    role="button"
                    tabindex="0"
                    :aria-label="$ui('返回')"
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
            <view class="account-settings"><text class="account-title">{{ $ui('账号') }}</text><button class="logout-button" :disabled="loggingOut" @tap="logout">{{ loggingOut ? $ui('正在退出...') : $ui('退出登录') }}</button></view>
        </view>
    </view>
</template>

<script>
import AppearanceSettings from '@/components/AppearanceSettings.vue';
import LanguageSettings from '@/components/LanguageSettings.vue';
import { authApi } from '@/utils/api.js';
import { clearAuth } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
// #ifdef H5
import { getWebLayout } from '@/utils/webLayout.js';
// #endif

export default {
    components: { AppearanceSettings, LanguageSettings },
    data() {
        return {
            statusBarHeight: 0,
            loggingOut: false
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
    },
    methods: {
        async logout() {
            if (this.loggingOut) return;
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
.logout-button { display: flex; align-items: center; justify-content: center; width: 100%; height: 48px; border: 1px solid var(--wx-line-soft); border-radius: 5px; background: var(--wx-card); color: var(--wx-danger); font-size: 16px; }
</style>
