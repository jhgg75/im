<template>
    <button class="copyable-account" role="button" tabindex="0" :aria-label="$ui('复制账号 {n0}', { n0: (account) })" :title="$ui('点击复制账号')" :disabled="!account || copying" @tap.stop="copy" @keydown.enter.stop.prevent="copy" @keydown.space.stop.prevent="copy">
        <text class="account-value" selectable>{{ label }}{{ account }}</text><UiIcon name="copy" class="account-copy-icon" />
    </button>
</template>

<script>
import UiIcon from '@/components/UiIcon.vue';
import { showToast } from '@/utils/request.js';

export default {
    components: { UiIcon },
    props: { account: { type: String, default: '' }, label: { type: String, default: '账号：' } },
    data() { return { copying: false }; },
    methods: {
        copy() {
            if (!this.account || this.copying) return;
            this.copying = true;
            uni.setClipboardData({ data: this.account, showToast: false,
                success: () => showToast('账号已复制'),
                fail: () => showToast('复制失败，请选择账号后手动复制'),
                complete: () => { this.copying = false; }
            });
        }
    }
};
</script>

<style scoped>
.copyable-account { display: inline-flex; align-items: flex-start; gap: 5px; max-width: 100%; min-height: 0; margin: 0; padding: 0; border: 0; background: transparent; color: var(--wx-text-2); font-size: 12px; line-height: 1.5; text-align: left; white-space: normal; cursor: pointer; }
.copyable-account::after { border: 0; }
.copyable-account:hover { color: var(--wx-link); }
.copyable-account:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 3px; border-radius: 3px; }
.account-value { min-width: 0; overflow-wrap: anywhere; user-select: text; }
.account-copy-icon { align-self: center; opacity: .65; --ui-icon-size: 13px; }
</style>
