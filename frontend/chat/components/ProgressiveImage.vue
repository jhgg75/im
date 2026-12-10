<template>
    <view class="progressive-image" :class="{ 'is-loaded': loaded, 'is-failed': failed }" :style="frameStyle" :aria-busy="!loaded && !failed" @tap="$emit('tap', $event)">
        <image v-if="resolved" :key="imageRevision" class="progressive-content" :src="resolved" :mode="mode" @load="onLoad" @error="onError" />
        <view v-if="!loaded && !failed" class="progressive-placeholder" :aria-label="$ui('图片加载中')"><view class="progressive-picture-mark" /><text>{{ $ui('图片加载中') }}</text></view>
        <button v-if="failed" class="progressive-retry" :aria-label="$ui('重新加载图片')" @tap.stop="retry"><text>{{ $ui('图片加载失败') }}</text><text>{{ $ui('点击重试') }}</text></button>
    </view>
</template>

<script>
import { resolveCachedImage } from '@/utils/desktopCache.js';
const dimensions = new Map();
export default {
    props: { src: String, cacheKey: String, createdAt: String, conversationId: String, imageWidth: Number, imageHeight: Number, autoSize: Boolean, mode: { type: String, default: 'aspectFill' } },
    emits: ['load', 'error', 'tap'],
    data() { return { resolved: '', loaded: false, failed: false, started: false, attempt: 0, imageRevision: 0, width: 0, height: 0 }; },
    computed: {
        frameStyle() {
            const width = this.imageWidth || this.width, height = this.imageHeight || this.height;
            return this.autoSize && width > 0 && height > 0
                ? { aspectRatio: String(width / height), maxWidth: `min(100%, ${360 * width / height}px)` }
                : {};
        }
    },
    watch: { src() { const preserve = this.loaded && !!this.resolved; this.attempt++; this.started = false; if (!preserve) this.resolved = ''; this.load(preserve); } },
    mounted() {
        const known = dimensions.get(this.cacheKey || this.src);
        if (known) { this.width = known.width; this.height = known.height; }
        // #ifdef H5
        if (typeof IntersectionObserver !== 'undefined') {
            this.observer = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) { this.observer.disconnect(); this.load(); }
            }, { rootMargin: '240px' });
            this.observer.observe(this.$el); return;
        }
        // #endif
        this.load();
    },
    beforeUnmount() { this.disposed = true; this.attempt++; this.observer?.disconnect(); },
    methods: {
        async load(preserve = false) {
            if (this.started || !this.src) return;
            this.started = true; if (!preserve) this.loaded = false; this.failed = false;
            const version = ++this.attempt;
            try {
                let cached = null;
                if (this.cacheKey) {
                    try { cached = await resolveCachedImage({ key: this.cacheKey, url: this.src, createdAt: this.createdAt, conversationId: this.conversationId }); }
                    catch { /* A cache/decoder failure can still use the current protected server URL. */ }
                }
                if (this.disposed || version !== this.attempt) return;
                if (cached) { this.width = cached.width; this.height = cached.height; }
                this.resolved = cached?.dataUrl || this.src;
            } catch (error) { if (!this.disposed && version === this.attempt) this.onError(error); }
        },
        onLoad(event) {
            const detail = event.detail || {};
            this.width = Number(detail.width || detail.naturalWidth || this.width);
            this.height = Number(detail.height || detail.naturalHeight || this.height);
            if (this.width > 0 && this.height > 0) {
                dimensions.set(this.cacheKey || this.src, { width: this.width, height: this.height });
                if (dimensions.size > 500) dimensions.delete(dimensions.keys().next().value);
            }
            this.loaded = true; this.failed = false;
            this.$emit('load', event);
        },
        onError(error) { this.loaded = false; this.failed = true; this.$emit('error', error); },
        retry() { this.attempt++; this.imageRevision++; this.resolved = ''; this.started = false; this.load(); }
    }
};
</script>

<style scoped>
.progressive-image { position: relative; display: block; overflow: hidden; background: var(--wx-card-muted); }
.progressive-image.is-loaded { background: transparent; }
.progressive-content { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 180ms ease-out; }
.is-loaded .progressive-content { opacity: 1; }
.progressive-placeholder, .progressive-retry { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; margin: 0; padding: 8px; border: 0; border-radius: 0; background: transparent; color: var(--wx-text-3); font-size: 12px; line-height: 1.4; }
.progressive-placeholder { background: var(--wx-skeleton); animation: im-image-skeleton-pulse 1.6s ease-in-out infinite; }
@keyframes im-image-skeleton-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
.progressive-picture-mark { width: 25px; height: 19px; border: 1px solid currentColor; border-radius: 2px; opacity: .55; }
.progressive-retry { width: 100%; height: 100%; cursor: pointer; }
.progressive-retry:after { border: 0; }
@media (prefers-reduced-motion: reduce) { .progressive-content { transition: none; } .progressive-placeholder { animation: none; } }
</style>
