<template>
    <view class="appearance-settings" :class="[appThemeClass, { compact }]">
        <text class="section-label">{{ $ui('外观') }}</text>
        <view class="appearance-card" role="group" :aria-label="$ui('外观')">
            <button
                v-for="choice in choices"
                :key="choice.value"
                :data-mode="choice.value"
                class="appearance-row"
                role="button"
                tabindex="0"
                :aria-pressed="mode === choice.value"
                @tap="changeMode(choice.value)"
                @keydown.enter.prevent="changeMode(choice.value)"
                @keydown.space.prevent="changeMode(choice.value)"
            >
                <view
                    v-if="!compact"
                    class="mode-symbol"
                    :class="`mode-symbol-${choice.value}`"
                    aria-hidden="true"
                ><text>{{ choice.icon }}</text></view>
                <text class="mode-label">{{ $ui(choice.label) }}</text>
                <view class="mode-indicator" :class="{ selected: mode === choice.value }" aria-hidden="true"></view>
            </button>
        </view>
    </view>
</template>

<script>
import { appearancePreference, setAppearanceMode } from '@/utils/theme.js';

const choices = [
    { value: 'light', label: '浅色模式', icon: '☀' },
    { value: 'dark', label: '深色模式', icon: '☾' },
    { value: 'wecom', label: '企业微信', icon: '▦' },
    { value: 'system', label: '跟随系统', icon: '◐' }
];

export default {
    props: {
        compact: { type: Boolean, default: false }
    },
    data() {
        return { choices };
    },
    computed: {
        mode() {
            return appearancePreference.value;
        }
    },
    methods: {
        changeMode(mode) {
            if (mode !== this.mode) setAppearanceMode(mode);
        }
    }
};
</script>

<style lang="scss" scoped>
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

.appearance-row:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: -2px;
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

.mode-symbol-wecom { color: #2785f5; background: #dbeaf7; }
.mode-symbol-system { color: var(--wx-text-2); background: var(--wx-input); }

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

.compact {
    background: transparent;
    .section-label { margin: 0 0 10px; font-size: 13px; }
    .appearance-card { border-width: 1px; border-radius: 5px; }
    .appearance-row { min-height: 52px; gap: 12px; padding: 0 14px; }
    .appearance-row + .appearance-row { border-top-width: 1px; }
    .appearance-row:hover { background: var(--wx-pressed); }
    .mode-symbol { width: 28px; height: 28px; border-radius: 6px; font-size: 21px; }
    .mode-label { font-size: 14px; }
    .mode-indicator { width: 18px; height: 18px; border-width: 1px; }
    .mode-indicator.selected::after { width: 8px; height: 5px; border-width: 0 0 2px 2px; transform: translateY(-1px) rotate(-45deg); }
}
</style>
