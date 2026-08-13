<template>
    <view class="compose-page safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="cancel-btn" @click="goBack">取消</text>
            <button class="publish-btn" :disabled="publishing || !canPublish" @click="publishMoment">
                {{ publishing ? '发表中' : '发表' }}
            </button>
        </view>

        <view class="content-area">
            <textarea
                v-model.trim="draft"
                class="moment-input"
                maxlength="500"
                auto-height
                placeholder="这一刻的想法..."
                placeholder-class="input-placeholder"
            />

            <view class="image-grid">
                <view v-for="(image, index) in selectedImages" :key="`${image}-${index}`" class="image-cell">
                    <image class="preview-image" :src="image" mode="aspectFill" />
                    <text class="remove-image" @click="removeImage(index)">×</text>
                </view>
                <view v-if="selectedImages.length < 9" class="add-cell" @click="chooseImages('album')">
                    <text class="plus-line plus-line-h"></text>
                    <text class="plus-line plus-line-v"></text>
                </view>
            </view>
        </view>

        <view class="settings-list">
            <view class="setting-row" @click="showComingSoon('所在位置')">
                <text class="setting-icon location-icon"></text>
                <text class="setting-title">所在位置</text>
                <text class="setting-value"></text>
                <text class="chevron">›</text>
            </view>
            <view class="setting-row" @click="showComingSoon('提醒谁看')">
                <text class="setting-icon at-icon">@</text>
                <text class="setting-title">提醒谁看</text>
                <text class="setting-value"></text>
                <text class="chevron">›</text>
            </view>
            <view class="setting-row" @click="showVisibilitySheet">
                <text class="setting-icon person-icon"></text>
                <text class="setting-title">谁可以看</text>
                <text class="setting-value">{{ visibilityText }}</text>
                <text class="chevron">›</text>
            </view>
        </view>
    </view>
</template>

<script>
import { messageApi, momentApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            draft: '',
            selectedImages: [],
            publishing: false,
            visibilityText: '公开'
        };
    },
    computed: {
        canPublish() {
            return !!this.draft || this.selectedImages.length > 0;
        }
    },
    onLoad(options = {}) {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 24;
        if (options.source === 'camera' || options.source === 'album') {
            this.$nextTick(() => this.chooseImages(options.source));
        }
    },
    methods: {
        chooseImages(source = 'album') {
            uni.chooseImage({
                count: Math.max(1, 9 - this.selectedImages.length),
                sizeType: ['compressed'],
                sourceType: [source],
                success: (res) => {
                    const paths = res?.tempFilePaths || [];
                    this.selectedImages = [...this.selectedImages, ...paths].slice(0, 9);
                }
            });
        },

        removeImage(index) {
            this.selectedImages.splice(index, 1);
        },

        async publishMoment() {
            if (!this.canPublish || this.publishing) {
                return;
            }

            this.publishing = true;
            uni.showLoading({
                title: '发表中...'
            });

            try {
                const images = [];
                for (const filePath of this.selectedImages) {
                    try {
                        const uploaded = await messageApi.uploadMedia(filePath);
                        images.push(uploaded?.fileUrl || filePath);
                    } catch (error) {
                        console.error('朋友圈图片上传失败，使用本地预览路径', error);
                        images.push(filePath);
                    }
                }

                await momentApi.create({
                    content: this.draft,
                    images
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

        showVisibilitySheet() {
            uni.showActionSheet({
                itemList: ['公开', '私密', '部分可见', '不给谁看'],
                success: ({ tapIndex }) => {
                    this.visibilityText = ['公开', '私密', '部分可见', '不给谁看'][tapIndex] || '公开';
                }
            });
        },

        showComingSoon(name) {
            showToast(`${name}暂未开放`);
        },

        goBack() {
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
.compose-page {
    min-height: 100vh;
    background: #191919;
    color: #d8d8d8;
}

.top-bar {
    height: 118rpx;
    padding-left: 32rpx;
    padding-right: 32rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.cancel-btn {
    color: #d7d7d7;
    font-size: 34rpx;
}

.publish-btn {
    min-width: 104rpx;
    height: 66rpx;
    padding: 0 24rpx;
    border-radius: 12rpx;
    background: var(--wx-brand);
    color: #fff;
    font-size: 30rpx;
    line-height: 66rpx;
}

.publish-btn[disabled] {
    background: #0f6f3c;
    color: rgba(255, 255, 255, 0.56);
}

.content-area {
    padding: 64rpx 64rpx 110rpx;
}

.moment-input {
    width: 100%;
    min-height: 164rpx;
    color: #e9e9e9;
    font-size: 36rpx;
    line-height: 1.5;
}

.input-placeholder {
    color: #5f5f5f;
}

/* #ifdef H5 */
.moment-input :deep(.uni-textarea-placeholder) {
    color: #5f5f5f;
}
/* #endif */

.image-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14rpx;
    margin-top: 76rpx;
    max-width: 520rpx;
}

.image-cell,
.add-cell {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    background: #222;
}

.preview-image {
    width: 100%;
    height: 100%;
}

.remove-image {
    position: absolute;
    top: -12rpx;
    right: -12rpx;
    width: 36rpx;
    height: 36rpx;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.72);
    color: #fff;
    font-size: 28rpx;
    line-height: 32rpx;
    text-align: center;
}

.add-cell {
    display: flex;
    align-items: center;
    justify-content: center;
}

.plus-line {
    position: absolute;
    width: 78rpx;
    height: 4rpx;
    border-radius: 4rpx;
    background: #8f8f8f;
}

.plus-line-v {
    transform: rotate(90deg);
}

.settings-list {
    margin: 0 62rpx;
    border-top: 1rpx solid #2a2a2a;
}

.setting-row {
    height: 108rpx;
    border-bottom: 1rpx solid #2a2a2a;
    display: flex;
    align-items: center;
}

.setting-icon {
    width: 52rpx;
    height: 52rpx;
    margin-right: 30rpx;
    color: #d7d7d7;
    font-size: 42rpx;
    line-height: 52rpx;
    text-align: center;
    flex: 0 0 auto;
    position: relative;
}

.location-icon {
    border: 4rpx solid #d7d7d7;
    border-radius: 50% 50% 50% 0;
    transform: rotate(-45deg) scale(0.76);
}

.location-icon::after {
    content: '';
    position: absolute;
    width: 16rpx;
    height: 16rpx;
    left: 14rpx;
    top: 14rpx;
    border-radius: 50%;
    border: 4rpx solid #d7d7d7;
}

.person-icon::before {
    content: '';
    position: absolute;
    width: 22rpx;
    height: 22rpx;
    left: 13rpx;
    top: 4rpx;
    border: 4rpx solid #d7d7d7;
    border-radius: 50%;
}

.person-icon::after {
    content: '';
    position: absolute;
    width: 42rpx;
    height: 22rpx;
    left: 3rpx;
    bottom: 2rpx;
    border: 4rpx solid #d7d7d7;
    border-top-left-radius: 24rpx;
    border-top-right-radius: 24rpx;
    border-bottom: 0;
}

.setting-title {
    flex: 1;
    color: #d7d7d7;
    font-size: 36rpx;
}

.setting-value {
    margin-right: 18rpx;
    color: #d7d7d7;
    font-size: 34rpx;
}

.chevron {
    color: #5a5a5a;
    font-size: 58rpx;
    line-height: 1;
}
</style>
