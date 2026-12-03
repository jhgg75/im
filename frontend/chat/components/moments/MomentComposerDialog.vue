<template>
    <view class="publish-overlay" @tap.stop>
        <view class="publish-dialog" :class="appThemeClass" role="dialog" aria-label="发表朋友圈" aria-modal="true" @tap.stop="showEmoji = false" @keydown.esc.stop.prevent="cancel">
            <button class="publish-close" aria-label="关闭发表窗口" :disabled="publishing" @tap="cancel"><UiIcon name="close" /></button>
            <scroll-view class="publish-body" scroll-y>
                <textarea v-model="draft" class="publish-input" maxlength="500" :disabled="publishing" aria-label="朋友圈内容" placeholder="这一刻的想法..." @blur="rememberSelection" @input="error = ''" />
                <view class="publish-tools">
                    <button class="publish-emoji-button" aria-label="表情" :aria-expanded="showEmoji" :disabled="publishing" @tap.stop="toggleEmoji"><UiIcon name="smile" /></button>
                    <text v-if="draft.length" class="publish-count">{{ draft.length }}/500</text>
                    <view v-if="showEmoji" class="publish-emoji-panel" @tap.stop>
                        <button v-for="emoji in emojis" :key="emoji" :aria-label="`插入表情 ${emoji}`" @tap="insertEmoji(emoji)"><EmojiText :text="emoji" /></button>
                    </view>
                </view>
                <view class="publish-images">
                    <view v-for="(image, index) in selectedImages" :key="image.id" class="publish-image-cell">
                        <image :src="image.path" mode="aspectFill" @tap="previewImage(index)" />
                        <button class="publish-image-remove" :aria-label="`移除第 ${index + 1} 张图片`" :disabled="publishing" @tap="removeImage(index)">×</button>
                    </view>
                    <button v-if="selectedImages.length < 9" class="publish-image-add" aria-label="添加图片" :disabled="publishing" @tap="chooseImages"><UiIcon name="plus" /></button>
                </view>
                <view class="publish-options">
                    <view class="publish-option unavailable" aria-disabled="true"><UiIcon name="at-sign" /><text class="publish-option-label">提醒谁看</text><text class="publish-option-value">暂不可用</text></view>
                    <button class="publish-option" :aria-expanded="showAudienceInfo" @tap.stop="showAudienceInfo = !showAudienceInfo"><UiIcon name="person" /><text class="publish-option-label">谁可以看</text><text class="publish-option-value">好友</text><UiIcon name="chevron-left" class="publish-option-chevron" /></button>
                    <text v-if="showAudienceInfo" class="publish-audience-info">当前动态仅自己和未拉黑的双向好友可见。</text>
                </view>
                <text v-if="error" class="publish-error" role="alert">{{ error }}</text>
                <text v-else-if="publishing" class="publish-progress">{{ uploadProgress }}</text>
            </scroll-view>
            <view class="publish-footer"><button class="publish-submit" :disabled="publishing || !canPublish" @tap="publish">{{ publishing ? '发布中...' : '发布' }}</button><button class="publish-cancel" :disabled="publishing" @tap="cancel">取消</button></view>
        </view>
    </view>
</template>

<script>
import UiIcon from '@/components/UiIcon.vue';
import EmojiText from '@/components/EmojiText.vue';
import { emojiList } from '@/utils/emoji.js';
import { momentApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import { chooseImage } from '@/utils/mediaPicker.js';

let imageSequence = 0;
const emojis = emojiList;

export default {
    components: { UiIcon, EmojiText },
    emits: ['close', 'published', 'publishing-change'],
    data() {
        return { draft: '', selectedImages: [], publishing: false, error: '', showEmoji: false, showAudienceInfo: false, uploadProgress: '', emojis, selectionStart: 0, selectionEnd: 0 };
    },
    computed: {
        canPublish() {
            return !!this.draft.trim() || this.selectedImages.length > 0;
        }
    },
    beforeUnmount() {
        this.imagePicker?.cancel?.();
        this.selectedImages.forEach(image => image.release?.(image.path));
    },
    methods: {
        rememberSelection() {
            // #ifdef H5
            const input = this.$el?.querySelector('.publish-input textarea');
            if (input) {
                this.selectionStart = input.selectionStart;
                this.selectionEnd = input.selectionEnd;
            }
            // #endif
        },
        toggleEmoji() {
            if (this.publishing) return;
            this.showEmoji = !this.showEmoji;
        },
        insertEmoji(emoji) {
            const start = Math.min(this.selectionStart, this.draft.length);
            const end = Math.max(start, Math.min(this.selectionEnd, this.draft.length));
            const next = this.draft.slice(0, start) + emoji + this.draft.slice(end);
            if (next.length > 500) {
                showToast('朋友圈内容最多 500 个字符');
                return;
            }
            this.draft = next;
            this.selectionStart = this.selectionEnd = start + emoji.length;
            this.$nextTick(() => {
                // #ifdef H5
                const input = this.$el?.querySelector('.publish-input textarea');
                input?.focus({ preventScroll: true });
                input?.setSelectionRange(this.selectionStart, this.selectionEnd);
                // #endif
            });
        },
        chooseImages() {
            if (this.publishing || this.selectedImages.length >= 9) return;
            this.showEmoji = false;
            this.imagePicker = chooseImage({
                count: 9 - this.selectedImages.length,
                sizeType: ['compressed'],
                sourceType: ['album'],
                success: result => {
                    const images = (result.tempFilePaths || []).map((path, index) => ({ id: ++imageSequence, path, file: result.tempFiles?.[index], size: result.tempFiles?.[index]?.size || 0, release: result.release }));
                    const acceptable = images.filter(image => image.size <= 20 * 1024 * 1024);
                    images.filter(image => image.size > 20 * 1024 * 1024).forEach(image => image.release?.(image.path));
                    if (acceptable.length !== images.length) this.error = '部分图片超过20 MB，未添加；请确认下方图片后再发布。';
                    this.selectedImages = [...this.selectedImages, ...acceptable].slice(0, 9);
                    if (acceptable.length === images.length) this.error = '';
                },
                fail: error => {
                    if (!String(error?.errMsg || '').includes('cancel')) this.error = '选择图片失败，请重试';
                }
            });
        },
        removeImage(index) {
            if (!this.publishing) {
                const [image] = this.selectedImages.splice(index, 1);
                image?.release?.(image.path);
            }
        },
        previewImage(index) {
            uni.previewImage({ current: index, urls: this.selectedImages.map(image => image.path) });
        },
        async publish() {
            if (this.publishing || !this.canPublish) return;
            this.publishing = true;
            this.$emit('publishing-change', true);
            this.error = '';
            this.showEmoji = false;
            try {
                const images = [];
                for (let index = 0; index < this.selectedImages.length; index++) {
                    this.uploadProgress = `正在上传图片 ${index + 1}/${this.selectedImages.length}...`;
                    const selected = this.selectedImages[index];
                    const uploaded = await momentApi.uploadImage(typeof File !== 'undefined' && selected.file instanceof File ? selected.file : selected.path);
                    images.push(uploaded.reference);
                }
                this.uploadProgress = '正在发布...';
                const created = await momentApi.create({ content: this.draft.trim(), images });
                this.$emit('published', created);
            } catch (error) {
                this.error = error.message || '发布失败，请重试';
            } finally {
                this.publishing = false;
                this.$emit('publishing-change', false);
                this.uploadProgress = '';
            }
        },
        cancel() {
            if (!this.publishing) this.$emit('close');
        }
    }
};
</script>

<style scoped>
.publish-overlay { position: fixed; z-index: 80; inset: 0; display: flex; align-items: center; justify-content: center; padding: 18px; background: rgba(0,0,0,.04); }
.publish-dialog { position: relative; display: flex; flex-direction: column; width: 362px; max-width: 100%; max-height: calc(100dvh - 36px); padding: 31px 32px 24px; border: 1px solid var(--wx-line); border-radius: 9px; background: var(--wx-card); box-shadow: 0 4px 24px rgba(0,0,0,.2); color: var(--wx-text); }
.publish-close { position: absolute; top: 8px; right: 9px; display: grid; place-items: center; width: 24px; height: 24px; margin: 0; border-radius: 3px; --ui-icon-size: 14px; }
.publish-close:hover, .publish-emoji-button:hover { background: var(--wx-pressed); }
.publish-body { min-height: 0; max-height: calc(100dvh - 142px); }
.publish-input { width: 100%; height: 60px; padding: 6px 1px; background: transparent; color: var(--wx-text); font-size: 13px; line-height: 1.6; }
.publish-tools { position: relative; display: flex; align-items: center; justify-content: space-between; height: 32px; }
.publish-emoji-button { display: grid; place-items: center; width: 28px; height: 28px; margin: 0; border-radius: 4px; --ui-icon-size: 19px; }
.publish-count { color: var(--wx-text-3); font-size: 10px; }
.publish-emoji-panel { position: absolute; z-index: 2; top: 32px; left: 0; display: grid; grid-template-columns: repeat(8, 1fr); width: 320px; max-height: 240px; overflow-y: auto; max-width: 100%; padding: 8px; border: 1px solid var(--wx-line); border-radius: 5px; background: var(--wx-card); box-shadow: 0 3px 14px rgba(0,0,0,.15); }
.publish-emoji-panel button { display: grid; place-items: center; height: 31px; margin: 0; padding: 0; border-radius: 3px; font-size: 21px; line-height: 1; }
.publish-emoji-panel button:hover { background: var(--wx-pressed); }
.publish-images { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; margin-top: 13px; min-height: 96px; }
.publish-image-cell { position: relative; min-width: 0; height: 96px; }
.publish-image-cell > image { width: 100%; height: 100%; cursor: pointer; }
.publish-image-remove { position: absolute; top: 3px; right: 3px; display: grid; place-items: center; width: 18px; height: 18px; margin: 0; border-radius: 50%; background: rgba(0,0,0,.55); color: #fff; font-size: 16px; line-height: 1; }
.publish-image-add { display: grid; place-items: center; width: 100%; height: 96px; margin: 0; border-radius: 0; background: var(--wx-card-muted); --ui-icon-size: 29px; }
.publish-options { margin-top: 33px; border-top: 1px solid var(--wx-line-soft); }
.publish-option { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; margin: 0; padding: 0; border-radius: 0; border-bottom: 1px solid var(--wx-line-soft); color: var(--wx-text); line-height: 1.4; text-align: left; --ui-icon-size: 20px; }
.publish-option-label { flex: 1; font-size: 13px; }
.publish-option-value { color: var(--wx-text-2); font-size: 12px; }
.publish-option.unavailable { color: var(--wx-text-3); }
.publish-option.unavailable .publish-option-value { color: var(--wx-text-3); font-size: 11px; }
.publish-option-chevron { transform: rotate(180deg); opacity: .55; --ui-icon-size: 13px; }
.publish-audience-info { display: block; padding: 10px 0; color: var(--wx-text-3); font-size: 11px; line-height: 1.6; }
.publish-error, .publish-progress { display: block; margin-top: 12px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.publish-progress { color: var(--wx-text-3); }
.publish-footer { display: flex; justify-content: center; gap: 8px; margin-top: 18px; }
.publish-submit, .publish-cancel { display: flex; align-items: center; justify-content: center; width: 112px; height: 31px; margin: 0; border-radius: 5px; font-size: 14px; line-height: 1.4; }
.publish-submit { background: var(--wx-brand); color: var(--wx-on-brand); }
.publish-cancel { background: var(--wx-input); color: var(--wx-text); }
.publish-submit[disabled], .publish-cancel[disabled], .publish-image-add[disabled] { opacity: .55; }
.publish-dialog button:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 1px; }
</style>
