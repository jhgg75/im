<template>
    <view class="page-shell safe-bottom">
        <view class="profile-head" :style="{ paddingTop: statusBarHeight + 30 + 'px' }">
            <view class="avatar avatar-tap" @click="chooseAvatar">
                <image v-if="form.avatar" class="avatar-image" :src="form.avatar" mode="aspectFill" />
                <text v-else>{{ getAvatarText(form.nickname || form.username) }}</text>
            </view>
            <view class="user-meta">
                <text class="headline user-name">{{ form.nickname || form.username || '未登录' }}</text>
                <text class="user-id">微信号：{{ form.username || '-' }}</text>
                <text class="user-id">未读消息：{{ stats.unreadMessageCount || 0 }}</text>
            </view>
        </view>

        <view class="section wx-card">
            <view class="row">
                <text class="label">昵称</text>
                <input v-model.trim="form.nickname" class="value-input" placeholder="请输入昵称" />
            </view>
            <view class="row">
                <text class="label">邮箱</text>
                <input v-model.trim="form.email" class="value-input" placeholder="请输入邮箱" />
            </view>
            <view class="row last">
                <text class="label">手机号</text>
                <input v-model.trim="form.phoneNumber" class="value-input" placeholder="请输入手机号" />
            </view>
        </view>

        <button class="primary-btn" :disabled="saving" @click="saveProfile">
            <text>{{ saving ? '保存中...' : '保存资料' }}</text>
        </button>

        <button class="logout-btn" @click="logout">
            <text>退出登录</text>
        </button>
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
}

.profile-head {
    display: flex;
    align-items: center;
    padding: 0 30rpx 40rpx;
}

.avatar {
    width: 132rpx;
    height: 132rpx;
    margin-right: 24rpx;
    border-radius: 18rpx;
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
    font-size: 42rpx;
}

.user-id {
    display: block;
    margin-top: 12rpx;
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.section {
    margin-bottom: 20rpx;
    background: #fff;
}

.row {
    display: flex;
    align-items: center;
    min-height: 100rpx;
    padding: 0 28rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);

    &.last {
        border-bottom: none;
    }
}

.label {
    width: 132rpx;
    color: var(--wx-text);
    font-size: 30rpx;
}

.value-input {
    flex: 1;
    height: 100rpx;
    color: var(--wx-text-2);
    font-size: 28rpx;
    text-align: right;
}

.primary-btn,
.logout-btn {
    height: 92rpx;
    margin: 30rpx 34rpx 0;
    border-radius: 12rpx;
    font-size: 31rpx;
}

.primary-btn {
    background: var(--wx-brand);
    color: #fff;
}

.logout-btn {
    background: #fff;
    color: var(--wx-danger);
}
</style>
