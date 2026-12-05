<template>
    <view v-if="knownProviders.length" class="account-provider-badges" :class="appThemeClass" role="group" :aria-label="$ui('第三方授权账号')">
        <view v-for="provider in knownProviders" :key="provider" class="provider-badge" :title="$ui('{provider} 授权账号', { provider: labels[provider] })">
            <image class="provider-icon" :class="'provider-icon-' + provider" :src="'/static/oauth/' + provider + '.svg'" mode="aspectFit" aria-hidden="true" />
            <text>{{ labels[provider] }}</text>
        </view>
    </view>
</template>

<script>
const labels = { github: 'GitHub', gitee: 'Gitee' };
export default {
    props: { providers: { type: Array, default: () => [] } },
    data() { return { labels }; },
    computed: { knownProviders() { return [...new Set(this.providers.filter(provider => Object.prototype.hasOwnProperty.call(labels, provider)))]; } }
};
</script>

<style scoped>
.account-provider-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 5px; }
.provider-badge { display: inline-flex; align-items: center; gap: 4px; min-height: 21px; padding: 1px 6px; border: 1px solid var(--wx-line-soft); border-radius: 4px; background: var(--wx-input); color: var(--wx-text-2); font-size: 11px; line-height: 1.4; }
.provider-icon { display: block; flex: 0 0 12px; width: 12px; height: 12px; }
.im-theme-dark .provider-icon-github { filter: brightness(0) invert(1); }
</style>
