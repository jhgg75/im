<template>
    <view class="sticker-image-frame" :class="{ 'sticker-image-ready': loaded, 'sticker-image-failed': failed }">
        <image v-if="!failed" :key="attempt" class="sticker-image-content" :src="source" :alt="alt" mode="aspectFit" lazy-load @load="loaded = true" @error="failed = true" />
        <view v-if="failed" class="sticker-image-retry" role="button" tabindex="0" :aria-label="$ui('重试加载图片')" @tap.stop="retry" @keydown.enter.stop.prevent="retry"><UiIcon name="refresh" /><text>{{ $ui('重试') }}</text></view>
        <view v-else-if="!loaded" class="sticker-image-placeholder" aria-hidden="true" />
    </view>
</template>
<script>
import UiIcon from './UiIcon.vue';
export default {
    components: { UiIcon }, props: { src: { type: String, default: '' }, alt: { type: String, default: '' } },
    data() { return { loaded: false, failed: false, attempt: 0 }; },
    computed: { source() { return this.attempt ? this.src + (this.src.includes('?') ? '&' : '?') + 'retry=' + this.attempt : this.src; } },
    watch: { src() { this.loaded = false; this.failed = false; this.attempt = 0; } },
    methods: { retry() { this.loaded = false; this.failed = false; this.attempt++; } }
};
</script>
<style scoped>
.sticker-image-frame { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; }
.sticker-image-content { display: block; width: 100%; height: 100%; opacity: 0; transition: opacity 120ms ease; }
.sticker-image-ready .sticker-image-content { opacity: 1; }
.sticker-image-placeholder, .sticker-image-retry { position: absolute; inset: 0; background: var(--wx-card-muted); border-radius: 4px; }
.sticker-image-placeholder { opacity: .5; }
.sticker-image-retry { display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 5px; color: var(--wx-text-2); font-size: 11px; --ui-icon-size: 17px; cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .sticker-image-content { transition: none; } }
</style>
