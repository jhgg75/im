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
            <text id="appearance-heading" class="section-label">外观</text>
            <view class="appearance-card" role="group" aria-labelledby="appearance-heading">
                <button
                    v-for="choice in choices"
                    :key="choice.value"
                    class="appearance-row"
                    role="button"
                    tabindex="0"
                    :aria-pressed="mode === choice.value"
                    @tap="changeMode(choice.value)"
                    @keydown.enter.prevent="changeMode(choice.value)"
                    @keydown.space.prevent="changeMode(choice.value)"
                >
                    <view
                        class="mode-symbol"
                        :class="choice.value === 'light' ? 'mode-symbol-light' : 'mode-symbol-dark'"
                        aria-hidden="true"
                    ><text>{{ choice.icon }}</text></view>
                    <text class="mode-label">{{ choice.label }}</text>
                    <view class="mode-indicator" :class="{ selected: mode === choice.value }" aria-hidden="true"></view>
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import { appearanceMode, setAppearanceMode } from '@/utils/theme.js';

const choices = [
    { value: 'light', label: '浅色模式', icon: '☀' },
    { value: 'dark', label: '深色模式', icon: '☾' }
];

export default {
    data() {
        return {
            statusBarHeight: 0,
            choices
        };
    },
    computed: {
        mode() {
            return appearanceMode.value;
        }
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
    },
    methods: {
        changeMode(mode) {
            if (mode !== this.mode) {
                setAppearanceMode(mode);
            }
        },
        goBack() {
            uni.navigateBack({
                fail: () => uni.switchTab({ url: '/pages/profile/profile' })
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

.section-label {
    display: block;
    margin: 0 4rpx 14rpx;
    color: var(--wx-text-2);
    font-size: 25rpx;
}

.appearance-card {
    overflow: hidden;
    background: var(--wx-card);
    border: 1rpx solid var(--wx-line-soft);
    border-radius: var(--wx-radius-lg);
}

.appearance-row {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 110rpx;
    gap: 22rpx;
    padding: 0 26rpx;
    background: transparent;
    border-radius: 0;
    line-height: 1.35;
    text-align: left;
}

.appearance-row + .appearance-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.appearance-row:active {
    background: var(--wx-pressed);
}

.mode-symbol {
    display: grid;
    place-items: center;
    width: 56rpx;
    height: 56rpx;
    border-radius: 14rpx;
    font-size: 38rpx;
    font-variant-emoji: text;
    line-height: 1;
}

.mode-symbol-light {
    color: #926015;
    background: #fae7bf;
}

.mode-symbol-dark {
    color: var(--wx-link);
    background: var(--wx-input);
}

.mode-label {
    flex: 1;
    color: var(--wx-text);
    font-size: 30rpx;
}

.mode-indicator {
    display: grid;
    place-items: center;
    width: 38rpx;
    height: 38rpx;
    border: 2rpx solid var(--wx-text-3);
    border-radius: 50%;
}

.mode-indicator.selected {
    background: var(--wx-brand);
    border-color: var(--wx-brand);
}

.mode-indicator.selected::after {
    content: '';
    width: 16rpx;
    height: 9rpx;
    border: solid var(--wx-on-brand);
    border-width: 0 0 3rpx 3rpx;
    transform: translateY(-2rpx) rotate(-45deg);
}
</style>
