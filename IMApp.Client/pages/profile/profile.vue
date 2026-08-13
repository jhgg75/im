<template>
    <view class="page-shell safe-bottom">
        <view class="profile-head" :style="{ paddingTop: statusBarHeight + 84 + 'px' }">
            <view class="avatar avatar-tap" @click="chooseAvatar">
                <image v-if="form.avatar" class="avatar-image" :src="form.avatar" mode="aspectFill" />
                <text v-else>{{ getAvatarText(form.nickname || form.username) }}</text>
            </view>
            <view class="user-meta">
                <text class="headline user-name">{{ form.nickname || form.username || '未登录' }}</text>
                <text class="user-id">微信号：{{ form.username || '-' }}</text>
                <view class="status-row">
                    <text class="status-pill">+ 状态</text>
                    <text class="status-pill friend-pill">2 个朋友 <text class="status-dot"></text></text>
                </view>
            </view>
            <view class="profile-tail">
                <text class="qr-icon"></text>
                <text class="chevron">›</text>
            </view>
        </view>

        <view class="menu-section service-section">
            <view class="menu-row" @click="showComingSoon('服务')">
                <text class="menu-icon service-icon"></text>
                <text class="menu-title">服务</text>
                <text class="chevron">›</text>
            </view>
        </view>

        <view class="menu-section">
            <view class="menu-row" @click="showComingSoon('收藏')">
                <text class="menu-icon cube-icon"></text>
                <text class="menu-title">收藏</text>
                <text class="chevron">›</text>
            </view>
            <view class="menu-row" @click="openMoments">
                <text class="menu-icon picture-icon"></text>
                <text class="menu-title">朋友圈</text>
                <text class="chevron">›</text>
            </view>
            <view class="menu-row" @click="showComingSoon('视频号')">
                <text class="menu-icon video-icon"></text>
                <text class="menu-title">视频号</text>
                <text class="chevron">›</text>
            </view>
            <view class="menu-row" @click="showComingSoon('小店与卡包')">
                <text class="menu-icon card-icon"></text>
                <text class="menu-title">小店与卡包</text>
                <text class="chevron">›</text>
            </view>
            <view class="menu-row" @click="showComingSoon('表情')">
                <text class="menu-icon emoji-icon"></text>
                <text class="menu-title">表情</text>
                <text class="chevron">›</text>
            </view>
        </view>

        <view class="menu-section">
            <view class="menu-row" @click="showComingSoon('设置')">
                <text class="menu-icon setting-icon"></text>
                <text class="menu-title">设置</text>
                <text class="chevron">›</text>
            </view>
        </view>

        <button class="logout-btn" @click="logout">退出登录</button>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { authApi, userApi } from '@/utils/api.js';
import { clearAuth, getUserInfo, setUserInfo, showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            stats: {},
            form: {
                username: '',
                nickname: '',
                avatar: '',
                email: '',
                phoneNumber: ''
            },
            saving: false,
            avatarUploading: false
        };
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 24;
    },
    onShow() {
        this.bootstrap();
    },
    methods: {
        async bootstrap() {
            try {
                const current = await userApi.getCurrent();
                this.stats = current;
                this.form = {
                    username: current.username || getUserInfo()?.username || '',
                    nickname: current.nickname || '',
                    avatar: current.avatar || '',
                    email: current.email || '',
                    phoneNumber: current.phoneNumber || ''
                };
                setUserInfo(current);
            } catch (error) {
                console.error('加载当前用户失败', error);
            }
        },

        async saveProfile() {
            this.saving = true;

            try {
                const result = await userApi.updateProfile({
                    nickname: this.form.nickname || null,
                    avatar: this.form.avatar || null,
                    email: this.form.email || null,
                    phoneNumber: this.form.phoneNumber || null
                });

                setUserInfo({
                    ...this.stats,
                    ...result
                });
                showToast('资料已保存', 'success');
                await this.bootstrap();
            } catch (error) {
                console.error('保存资料失败', error);
                showToast(error.message || '保存失败');
            } finally {
                this.saving = false;
            }
        },

        async logout() {
            try {
                await authApi.logout();
            } catch (error) {
                console.error('退出登录请求失败', error);
            }

            await signalr.stop();
            clearAuth();
            uni.reLaunch({
                url: '/pages/login/login'
            });
        },

        chooseAvatar() {
            uni.chooseImage({
                count: 1,
                sizeType: ['compressed'],
                sourceType: ['album', 'camera'],
                success: async (res) => {
                    const filePath = res?.tempFilePaths?.[0];
                    if (!filePath) {
                        showToast('未获取到头像文件');
                        return;
                    }

                    this.avatarUploading = true;
                    uni.showLoading({
                        title: '上传中...'
                    });

                    try {
                        const current = await userApi.uploadAvatar(filePath);
                        this.stats = current;
                        this.form = {
                            username: current.username || getUserInfo()?.username || '',
                            nickname: current.nickname || '',
                            avatar: current.avatar || '',
                            email: current.email || '',
                            phoneNumber: current.phoneNumber || ''
                        };
                        setUserInfo(current);
                        showToast('头像已更新', 'success');
                    } catch (error) {
                        console.error('上传头像失败', error);
                        showToast(error.message || '头像上传失败');
                    } finally {
                        this.avatarUploading = false;
                        uni.hideLoading();
                    }
                }
            });
        },

        openMoments() {
            uni.navigateTo({
                url: '/pages/moments/moments'
            });
        },

        showComingSoon(name) {
            showToast(`${name}暂未开放`);
        },

        getAvatarText(name) {
            return (name || '?').slice(0, 1).toUpperCase();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    padding-bottom: 40rpx;
    background: #111;
}

.profile-head {
    display: flex;
    align-items: center;
    padding-left: 54rpx;
    padding-right: 36rpx;
    padding-bottom: 92rpx;
    border-bottom: 1rpx solid #292929;
    background: #181818;
}

.avatar {
    width: 124rpx;
    height: 124rpx;
    margin-right: 40rpx;
    border-radius: 10rpx;
    background: linear-gradient(180deg, #63d58b, #38bf6e);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 48rpx;
    overflow: hidden;
}

.avatar-tap {
    position: relative;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.user-meta {
    flex: 1;
}

.user-name {
    display: block;
    color: #d8d8d8;
    font-size: 42rpx;
}

.user-id {
    display: block;
    margin-top: 12rpx;
    color: #8a8a8a;
    font-size: 30rpx;
}

.status-row {
    display: flex;
    align-items: center;
    gap: 14rpx;
    margin-top: 20rpx;
}

.status-pill {
    height: 44rpx;
    padding: 0 18rpx;
    border: 1rpx solid #343434;
    border-radius: 24rpx;
    color: #8d8d8d;
    font-size: 24rpx;
    line-height: 42rpx;
}

.status-dot {
    display: inline-block;
    width: 14rpx;
    height: 14rpx;
    margin-left: 8rpx;
    border-radius: 50%;
    background: #fa5151;
}

.profile-tail {
    display: flex;
    align-items: center;
    gap: 24rpx;
}

.qr-icon {
    width: 44rpx;
    height: 44rpx;
    background:
        linear-gradient(#8ca0bf 0 0) left top / 14rpx 14rpx no-repeat,
        linear-gradient(#8ca0bf 0 0) right top / 14rpx 14rpx no-repeat,
        linear-gradient(#8ca0bf 0 0) left bottom / 14rpx 14rpx no-repeat,
        linear-gradient(#8ca0bf 0 0) right bottom / 14rpx 14rpx no-repeat;
}

.chevron {
    color: #5a5a5a;
    font-size: 58rpx;
    line-height: 1;
}

.menu-section {
    margin-top: 18rpx;
    border-top: 1rpx solid #292929;
    border-bottom: 1rpx solid #292929;
    background: #181818;
}

.service-section {
    margin-top: 18rpx;
}

.menu-row {
    display: flex;
    align-items: center;
    min-height: 112rpx;
    padding: 0 34rpx;
    border-bottom: 1rpx solid #292929;
}

.menu-row:last-child {
    border-bottom: 0;
}

.menu-title {
    flex: 1;
    color: #d8d8d8;
    font-size: 34rpx;
}

.menu-icon {
    width: 54rpx;
    height: 54rpx;
    margin-right: 44rpx;
    position: relative;
    flex: 0 0 auto;
}

.service-icon {
    border: 4rpx solid #07c160;
    border-radius: 50%;
}

.service-icon::after {
    content: '';
    position: absolute;
    left: 8rpx;
    bottom: -2rpx;
    border-top: 13rpx solid #07c160;
    border-right: 13rpx solid transparent;
}

.cube-icon {
    border: 4rpx solid #188be8;
    transform: rotate(30deg);
}

.picture-icon {
    border: 4rpx solid #188be8;
}

.picture-icon::after {
    content: '';
    position: absolute;
    left: 7rpx;
    bottom: 8rpx;
    width: 32rpx;
    height: 18rpx;
    background: linear-gradient(135deg, transparent 45%, #188be8 46% 58%, transparent 59%);
}

.video-icon {
    border: 4rpx solid #c07a2b;
}

.video-icon::after {
    content: '';
    position: absolute;
    left: 18rpx;
    top: 12rpx;
    border-left: 16rpx solid #c07a2b;
    border-top: 11rpx solid transparent;
    border-bottom: 11rpx solid transparent;
}

.card-icon {
    border: 4rpx solid #ef5f59;
    border-radius: 18rpx 18rpx 10rpx 10rpx;
}

.emoji-icon {
    border: 4rpx solid #d6a600;
    border-radius: 50%;
}

.emoji-icon::after {
    content: '';
    position: absolute;
    left: 14rpx;
    top: 28rpx;
    width: 22rpx;
    height: 10rpx;
    border-bottom: 4rpx solid #d6a600;
    border-radius: 0 0 20rpx 20rpx;
}

.setting-icon {
    border: 4rpx solid #1398f5;
    border-radius: 50%;
}

.setting-icon::after {
    content: '';
    position: absolute;
    left: 15rpx;
    top: 15rpx;
    width: 16rpx;
    height: 16rpx;
    border-radius: 50%;
    background: #1398f5;
}

.logout-btn {
    height: 82rpx;
    margin: 34rpx;
    border-radius: 10rpx;
    background: #181818;
    color: var(--wx-danger);
    font-size: 28rpx;
    line-height: 82rpx;
}
</style>
