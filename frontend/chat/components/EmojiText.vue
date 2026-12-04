<template>
    <view class="emoji-text" :class="{ 'single-line': singleLine }" :data-emoji-text="text">
        <template v-for="(part, index) in parts" :key="index">
            <image v-if="part.image" class="emoji-asset" :src="part.image" :alt="part.text" :aria-label="part.text" role="img" mode="aspectFit" />
            <text v-else>{{ part.text }}</text>
        </template>
    </view>
</template>

<script>
import { splitEmojiText } from '@/utils/emoji.js';

export default {
    props: { text: { type: String, default: '' }, singleLine: Boolean },
    computed: {
        parts() {
            return splitEmojiText(this.text);
        }
    }
};
</script>

<style scoped>
.emoji-text { display: inline; white-space: inherit; }
.emoji-text.single-line { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emoji-text > text { white-space: inherit; }
.emoji-asset { display: inline-block; width: 1em; height: 1em; vertical-align: -0.15em; background: transparent; }
</style>
