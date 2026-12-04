<template>
    <view class="compose-page safe-bottom" :class="appThemeClass">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <button class="cancel-btn" @click="goBack">{{ $ui('取消') }}</button>
                <text class="headline title">{{ $ui('发表动态') }}</text>
                <button class="publish-btn" :disabled="publishing || !canPublish" @click="publishMoment">
                    {{ publishing ? $ui('发表中') : $ui('发表') }}
                </button>
            </view>
        </view>

        <view class="content">
            <view class="editor-card">
                <textarea
                    v-model.trim="draft"
                    :disabled="publishing"
                    class="moment-input"
                    maxlength="500"
                    auto-height
                    :aria-label="$ui('动态内容')"
                    :placeholder="$ui('这一刻的想法...')"
                    placeholder-class="input-placeholder"
                />
                <text class="character-count">{{ draft.length }}/500</text>

                <view class="image-grid">
                    <view v-for="(image, index) in selectedImages" :key="`${image}-${index}`" class="image-cell">
                        <image class="preview-image" :src="image" mode="aspectFill" />
                        <button class="remove-image" :disabled="publishing" :aria-label="$ui('移除第 {n0} 张图片', { n0: (index + 1) })" @click="removeImage(index)">×</button>
                    </view>
                    <button v-if="selectedImages.length < 9" class="add-cell" :disabled="publishing" :aria-label="imageSource === 'camera' ? $ui('拍摄图片') : $ui('添加图片')" @click="chooseImages(imageSource)">
                        <text class="plus-mark" aria-hidden="true">＋</text>
                        <text class="add-label">{{ imageSource === 'camera' ? $ui('拍摄图片') : $ui('添加图片') }}</text>
                    </button>
                </view>
                <MomentPublishOptions v-model="publishOptions" :disabled="publishing" />
            </view>
        </view>
    </view>
</template>

<script>
import { showLoading } from '@/utils/request.js';
import { momentApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import { chooseImage, supportsCameraCapture } from '@/utils/mediaPicker.js';
import MomentPublishOptions from '@/components/moments/MomentPublishOptions.vue';
import { momentAudiencePayload } from '@/utils/momentAudience.js';

export default {
    components: { MomentPublishOptions },
    data() {
        return {
            statusBarHeight: 0,
            draft: '',
            selectedImages: [],
            selectedFiles: {},
            selectedReleases: {},
            imageSource: 'album',
            publishOptions: { visibility: 0, audienceUsers: [], mentionUsers: [] },
            publishing: false
        };
    },
    computed: {
        canPublish() {
            return !!this.draft || this.selectedImages.length > 0;
        }
    },
    onLoad(options = {}) {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        // A lazy route can outlive transient user activation. Open native pickers
        // from the visible button's click, never automatically during page loading.
        this.imageSource = options.source === 'camera' && supportsCameraCapture() ? 'camera' : 'album';
    },
    onUnload() {
        this.imagePicker?.cancel?.();
        this.selectedImages.forEach(path => this.selectedReleases[path]?.(path));
    },
    methods: {
        chooseImages(source = 'album') {
            if (this.publishing || this.selectedImages.length >= 9) return;
            this.imagePicker = chooseImage({
                count: Math.max(1, 9 - this.selectedImages.length),
                sizeType: ['compressed'],
                sourceType: [source],
                success: (res) => {
                    const paths = res?.tempFilePaths || [];
                    paths.forEach((path, index) => { this.selectedFiles[path] = res.tempFiles?.[index]; this.selectedReleases[path] = res.release; });
                    this.selectedImages = [...this.selectedImages, ...paths].slice(0, 9);
                },
                fail: error => { if (!error.errMsg?.includes('cancel')) showToast(error.errMsg || '选择图片失败'); }
            });
        },

        removeImage(index) {
            if (this.publishing) return;
            const [path] = this.selectedImages.splice(index, 1);
            this.selectedReleases[path]?.(path);
            delete this.selectedReleases[path];
            delete this.selectedFiles[path];
        },

        async publishMoment() {
            if (!this.canPublish || this.publishing) {
                return;
            }

            this.publishing = true;
            showLoading({
                title: '发表中...'
            });

            try {
                const audience = momentAudiencePayload(this.publishOptions);
                const images = [];
                for (const filePath of this.selectedImages) {
                    const file = this.selectedFiles[filePath];
                    const uploaded = await momentApi.uploadImage(typeof File !== 'undefined' && file instanceof File ? file : filePath);
                    images.push(uploaded.reference);
                }

                await momentApi.create({
                    content: this.draft,
                    images,
                    ...audience
                });
                uni.$emit('moments-refresh');
                showToast('已发表', 'success');
                setTimeout(() => {
                    uni.navigateBack();
                }, 180);
            } catch (error) {
                console.error('发表朋友圈失败', error);
                showToast(error.message || '发表失败');
            } finally {
                this.publishing = false;
                uni.hideLoading();
            }
        },

        goBack() {
            if (this.publishing) return;
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
.compose-page {
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--wx-bg);
    color: var(--wx-text);
}

.top-bar {
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.top-bar-inner,
.content {
    max-width: 660px;
    margin: 0 auto;
}

.top-bar-inner {
    min-height: 100rpx;
    padding: 0 26rpx;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 10rpx;
}

.title {
    font-size: 33rpx;
}

.cancel-btn,
.publish-btn {
    width: max-content;
    min-height: 65rpx;
    padding: 0 18rpx;
    border-radius: 12rpx;
    font-size: 28rpx;
    line-height: 65rpx;
}

.cancel-btn {
    color: var(--wx-text-2);
}

.cancel-btn:active {
    background: var(--wx-pressed);
}

.publish-btn {
    justify-self: end;
    background: var(--wx-brand);
    color: var(--wx-on-brand);
    font-weight: 600;
}

.publish-btn[disabled] {
    background: var(--wx-card-muted);
    color: var(--wx-text-3);
}

.content {
    padding: 24rpx 32rpx 40rpx;
}

.editor-card {
    padding: 30rpx;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 22rpx;
    background: var(--wx-card);
}

.moment-input {
    width: 100%;
    min-height: 176rpx;
    color: var(--wx-text);
    font-size: 32rpx;
    line-height: 1.6;
}

.input-placeholder {
    color: var(--wx-text-3);
}

/* #ifdef H5 */
.moment-input :deep(.uni-textarea-placeholder) {
    color: var(--wx-text-3);
}
/* #endif */

.character-count {
    display: block;
    margin-top: 12rpx;
    color: var(--wx-text-3);
    text-align: right;
    font-size: 24rpx;
}

.image-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14rpx;
    margin-top: 26rpx;
    max-width: 500rpx;
}

.image-cell,
.add-cell {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 14rpx;
    overflow: hidden;
    background: var(--wx-card-muted);
}

.preview-image {
    width: 100%;
    height: 100%;
}

.remove-image {
    position: absolute;
    top: 7rpx;
    right: 7rpx;
    width: 38rpx;
    height: 38rpx;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.64);
    color: #fff;
    text-align: center;
    font-size: 32rpx;
    line-height: 38rpx;
}

.add-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: 1rpx dashed var(--wx-line);
    color: var(--wx-text-2);
    line-height: 1.3;
}

.add-cell:active {
    background: var(--wx-pressed);
}

.cancel-btn:focus-visible,
.publish-btn:focus-visible,
.add-cell:focus-visible,
.remove-image:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: 2px;
}

.plus-mark {
    margin-bottom: 4rpx;
    color: var(--wx-brand-deep);
    font-size: 48rpx;
    line-height: 1;
}

.add-label {
    font-size: 22rpx;
}
</style>
