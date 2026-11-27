<template>
    <view class="settings-page" :class="appThemeClass">
        <view class="settings-header" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="settings-toolbar">
                <button
                    class="back-button"
                    role="button"
                    tabindex="0"
                    aria-label="返回"
                    @tap="goBack"
                    @keydown.enter.prevent="goBack"
                    @keydown.space.prevent="goBack"
                >
                    <view class="back-chevron" aria-hidden="true"></view>
                </button>
                <text class="settings-title">设置</text>
            </view>
        </view>

        <view class="settings-content">
            <AppearanceSettings />
        </view>
    </view>
</template>

<script>
import AppearanceSettings from '@/components/AppearanceSettings.vue';
// #ifdef H5
import { getWebLayout } from '@/utils/webLayout.js';
// #endif

export default {
    components: { AppearanceSettings },
    data() {
        return {
            statusBarHeight: 0
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
    },
    methods: {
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

</style>
