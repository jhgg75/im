<template>
    <view class="emoji-text" :data-emoji-text="text">
        <template v-for="(part, index) in parts" :key="index">
            <image v-if="part.image" class="emoji-asset" :src="part.image" :aria-label="part.text" role="img" mode="aspectFit" />
            <text v-else>{{ part.text }}</text>
        </template>
    </view>
</template>

<script>
// These recent emoji render as blank glyphs with the previous COLR web font on Windows.
const imageEmoji = /([\u{1F979}\u{1F97A}\u{1FAE0}\u{1FAE1}\u{1FAE3}\u{1FAF6}]\uFE0F?)/u;

export default {
    props: { text: { type: String, default: '' } },
    computed: {
        parts() {
            return this.text.split(imageEmoji).filter(Boolean).map(text => ({
                text,
                image: imageEmoji.test(text) ? `/static/emoji/${text.codePointAt(0).toString(16)}.png` : ''
            }));
        }
    }
};
</script>

<style scoped>
.emoji-text { display: inline; white-space: inherit; }
.emoji-text > text { white-space: inherit; }
.emoji-asset { display: inline-block; width: 1em; height: 1em; vertical-align: -0.15em; background: transparent; }
</style>
