<template>
    <view class="message-text">
        <template v-for="(part, index) in parts" :key="index">
            <!-- #ifdef H5 -->
            <component :is="'a'" v-if="part.href" class="message-link" :href="part.href" target="_blank" rel="noopener noreferrer" draggable="false" @click.stop="openLink($event, part.href)">{{ part.text }}</component>
            <!-- #endif -->
            <!-- #ifndef H5 -->
            <text v-if="part.href" class="message-link" @tap.stop="openLink(null, part.href)">{{ part.text }}</text>
            <!-- #endif -->
            <EmojiText v-else :text="part.text" />
        </template>
    </view>
</template>
<script>
import EmojiText from './EmojiText.vue';
import { splitMessageLinks } from '@/utils/messageLinks.js';
export default {
    components: { EmojiText },
    props: { text: { type: String, default: '' } },
    computed: { parts() { return splitMessageLinks(this.text); } },
    beforeUnmount() { clearTimeout(this.linkTimer); },
    methods: {
        openLink(event, href) {
            // #ifdef H5
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.detail === 0 || innerWidth < 860) return;
            event.preventDefault(); clearTimeout(this.linkTimer);
            if (event.detail > 1) return;
            // Delay the native open just enough to distinguish a double-click selection.
            this.linkTimer = setTimeout(() => {
                if (!window.getSelection()?.isCollapsed) return;
                const link = document.createElement('a'); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.click();
            }, 500);
            // #endif
            // #ifdef APP-PLUS
            plus.runtime.openURL(href);
            // #endif
        }
    }
};
</script>
<style scoped>
.message-text { display: inline; white-space: inherit; }
.message-link, .message-link:visited { color: var(--wx-message-link, #576b95); text-decoration: none; text-underline-offset: 2px; overflow-wrap: anywhere; cursor: pointer; user-select: text; }
.message-link:hover { text-decoration: underline; }
.message-link:focus-visible { outline: 1px solid currentColor; outline-offset: 2px; }
</style>
