<template>
    <view class="moments-page">
        <MomentsFeed ref="feed" :desktop="desktop" :active="feedActive" :status-bar-height="statusBarHeight" :user-id="userId" />
    </view>
</template>

<script>
import MomentsFeed from '@/components/moments/MomentsFeed.vue';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';

export default {
    components: { MomentsFeed },
    data() {
        return { desktop: false, statusBarHeight: 0, userId: '', feedActive: false };
    },
    onLoad(options = {}) {
        this.userId = typeof options.userId === 'string' ? options.userId : '';
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.updateWindowLayout(info.windowWidth);
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(() => this.updateWindowLayout());
        // #endif
    },
    onShow() {
        this.feedActive = true;
        this.$refs.feed?.bootstrap();
    },
    onHide() {
        this.feedActive = false;
        this.$refs.feed?.closeNotifications();
    },
    onResize({ size }) {
        this.updateWindowLayout(size.windowWidth);
    },
    onUnload() {
        this.stopWebLayout?.();
    },
    methods: {
        updateWindowLayout(width) {
            // #ifdef H5
            this.desktop = getWebLayout().desktop;
            // #endif
        }
    }
};
</script>

<style scoped>
.moments-page {
    height: 100vh;
    height: 100dvh;
}
</style>
