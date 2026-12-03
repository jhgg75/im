<template>
    <view class="loading-skeleton" :class="[`skeleton-${variant}`, { 'skeleton-dense': dense }]" role="status" aria-busy="true" :aria-label="$ui(label)">
        <view v-for="index in count" :key="index" class="skeleton-row" :class="{ 'skeleton-outgoing': variant === 'messages' && index % 3 === 0 }" aria-hidden="true">
            <view v-if="!['inline', 'form'].includes(variant)" class="skeleton-block skeleton-avatar" />
            <view class="skeleton-content">
                <view class="skeleton-block skeleton-heading" />
                <view v-if="variant !== 'inline'" class="skeleton-block skeleton-line" />
                <view v-if="['moments', 'profile'].includes(variant)" class="skeleton-block skeleton-line skeleton-short" />
                <view v-if="variant === 'moments' && index === 1" class="skeleton-block skeleton-media" />
            </view>
        </view>
    </view>
</template>

<script>
export default {
    props: {
        variant: { type: String, default: 'list', validator: value => ['list', 'messages', 'moments', 'profile', 'form', 'inline'].includes(value) },
        rows: { type: Number, default: 4 },
        label: { type: String, default: '正在加载内容' },
        dense: Boolean
    },
    computed: {
        count() { return Math.min(8, Math.max(1, Math.floor(this.rows) || 1)); }
    }
};
</script>

<style lang="scss" scoped>
.loading-skeleton { width: 100%; box-sizing: border-box; padding: 8px 16px; pointer-events: none; animation: im-skeleton-pulse 1.6s ease-in-out infinite; }
.skeleton-row { display: flex; align-items: center; gap: 12px; min-width: 0; padding: 14px 0; }
.skeleton-block { border-radius: 4px; background: var(--wx-skeleton); }
.skeleton-avatar { flex: 0 0 36px; width: 36px; height: 36px; border-radius: 6px; }
.skeleton-content { flex: 1; min-width: 0; }
.skeleton-heading { width: 48%; max-width: 180px; height: 12px; }
.skeleton-line { width: 82%; max-width: 300px; height: 10px; margin-top: 10px; }
.skeleton-row:nth-child(2n) .skeleton-line { width: 66%; }
.skeleton-short { width: 38%; }
.skeleton-dense { padding: 0 12px; }
.skeleton-dense .skeleton-row { gap: 9px; padding: 9px 0; }
.skeleton-dense .skeleton-avatar { flex-basis: 30px; width: 30px; height: 30px; }
.skeleton-dense .skeleton-heading { height: 10px; }
.skeleton-dense .skeleton-line { height: 8px; margin-top: 7px; }
.skeleton-messages { padding: 20px; }
.skeleton-messages .skeleton-row { align-items: flex-start; gap: 10px; padding: 12px 0; }
.skeleton-messages .skeleton-content { flex: 0 1 54%; max-width: 280px; }
.skeleton-messages .skeleton-heading { width: 76px; height: 9px; margin-bottom: 8px; }
.skeleton-messages .skeleton-line { width: 100%; height: 36px; margin: 0; border-radius: 5px; }
.skeleton-messages .skeleton-row:nth-child(2n) .skeleton-line { width: 72%; }
.skeleton-messages .skeleton-outgoing { flex-direction: row-reverse; }
.skeleton-outgoing .skeleton-content { display: flex; flex-direction: column; align-items: flex-end; }
.skeleton-moments { max-width: 620px; margin: 0 auto; padding: 12px 20px; }
.skeleton-moments .skeleton-row { align-items: flex-start; padding: 24px 0; }
.skeleton-moments .skeleton-content { padding-top: 4px; }
.skeleton-moments .skeleton-line { margin-top: 14px; }
.skeleton-media { width: min(240px, 100%); aspect-ratio: 4 / 3; margin-top: 18px; }
.skeleton-profile { padding: 20px 0; }
.skeleton-profile .skeleton-row { align-items: flex-start; }
.skeleton-profile .skeleton-avatar { flex-basis: 64px; width: 64px; height: 64px; border-radius: 8px; }
.skeleton-profile .skeleton-content { padding-top: 6px; }
.skeleton-form { padding: 8px 0; }
.skeleton-form .skeleton-row { padding: 18px 0; }
.skeleton-inline { width: 120px; max-width: 100%; padding: 0; }
.skeleton-inline .skeleton-row { padding: 0; }
.skeleton-inline .skeleton-heading { width: 100%; height: 10px; }
@keyframes im-skeleton-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .loading-skeleton { animation: none; } }
</style>
