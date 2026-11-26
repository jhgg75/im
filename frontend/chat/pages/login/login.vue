<template>
    <view class="page-shell" :class="appThemeClass">
        <view class="brand-block">
            <view class="logo-box">IM</view>
            <text class="headline app-title">登录 IM</text>
        </view>

        <view v-if="notice" class="login-notice" role="alert">{{ notice }}</view>
        <view class="form-card wx-card">
            <view class="field-row">
                <text class="field-label">用户名</text>
                <input v-model.trim="form.username" class="field-input" maxlength="32" placeholder="请输入用户名" />
            </view>
            <view class="field-row last">
                <text class="field-label">密码</text>
                <input
                    v-model="form.password"
                    class="field-input"
                    :password="!showPassword"
                    maxlength="64"
                    placeholder="请输入密码"
                    confirm-type="done"
                    @confirm="handleLogin"
                />
            </view>
        </view>

        <view class="option-row">
            <view class="option-item" @click="rememberMe = !rememberMe">
                <view class="checkbox" :class="{ active: rememberMe }"></view>
                <text>记住账号</text>
            </view>
            <text class="option-link" @click="showPassword = !showPassword">{{ showPassword ? '隐藏密码' : '显示密码' }}</text>
        </view>

        <button class="submit-btn" :disabled="loading || !canSubmit" @click="handleLogin">
            <text>{{ loading ? '登录中...' : '登录' }}</text>
        </button>

        <view class="oauth-area">
            <view class="oauth-divider">
                <text>其他登录方式</text>
            </view>
            <view class="oauth-buttons">
                <button class="oauth-icon-btn github-btn" aria-label="GitHub 登录" @click="handleThirdPartyLogin('GitHub')">
                    <image class="oauth-icon" src="/static/oauth/github.svg" mode="aspectFit" />
                </button>
                <button class="oauth-icon-btn gitee-btn" aria-label="Gitee 登录" @click="handleThirdPartyLogin('Gitee')">
                    <image class="oauth-icon" src="/static/oauth/gitee.svg" mode="aspectFit" />
                </button>
            </view>
        </view>

        <view class="register-row">
            <text class="muted">还没有账号？</text>
            <text class="register-link" @click="goRegister">去注册</text>
        </view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { authApi, userApi } from '@/utils/api.js';
import { getDefaultBaseUrl, setBaseUrl, setRefreshToken, setToken, setUserInfo, shouldUseStoredBaseUrl, showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            form: {
                username: '',
                password: ''
            },
            serverBaseUrl: getDefaultBaseUrl(),
            notice: '',
            showPassword: false,
            rememberMe: true,
            loading: false
        };
    },
    computed: {
        canSubmit() {
            return this.form.username.length >= 3 && this.form.password.length >= 6;
        }
    },
    onLoad() {
        this.notice = uni.getStorageSync('chat-session-notice') || '';
        uni.removeStorageSync('chat-session-notice');
        const savedAccount = uni.getStorageSync('loginAccount');
        const savedBaseUrl = uni.getStorageSync('serverBaseUrl');
        uni.removeStorageSync('loginPassword');

        if (savedAccount) {
            this.form.username = savedAccount;
        }

        if (savedBaseUrl && shouldUseStoredBaseUrl(savedBaseUrl)) {
            this.serverBaseUrl = savedBaseUrl;
        } else if (savedBaseUrl) {
            uni.removeStorageSync('serverBaseUrl');
            this.serverBaseUrl = getDefaultBaseUrl();
        }
    },
    methods: {
        async handleLogin() {
            if (!this.canSubmit || this.loading) {
                return;
            }

            this.loading = true;
            this.notice = '';

            try {
                setBaseUrl(this.serverBaseUrl);
                const result = await authApi.login({
                    username: this.form.username,
                    password: this.form.password
                });

                setToken(result.token);
                setRefreshToken(result.refreshToken);

                const currentUser = await userApi.getCurrent();
                setUserInfo(currentUser);

                if (this.rememberMe) {
                    uni.setStorageSync('loginAccount', this.form.username);
                } else {
                    uni.removeStorageSync('loginAccount');
                }

                await signalr.start();
                showToast('登录成功', 'success');

                uni.switchTab({
                    url: '/pages/index/index'
                });
            } catch (error) {
                console.error('登录失败', error);
                this.notice = error.message || '登录失败';
            } finally {
                this.loading = false;
            }
        },

        goRegister() {
            uni.navigateTo({
                url: '/pages/register/register'
            });
        },

        handleThirdPartyLogin(provider) {
            showToast(`${provider} 登录即将接入`);
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    padding: max(104rpx, env(safe-area-inset-top)) 0 calc(40rpx + env(safe-area-inset-bottom));
    background: var(--wx-bg);
}

.page-shell > * {
    width: calc(100% - 64rpx);
    max-width: 432px;
    margin-inline: auto;
}

.brand-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 56rpx;
}

.logo-box {
    width: 132rpx;
    height: 132rpx;
    border-radius: 28rpx;
    background: var(--wx-brand);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--wx-on-brand);
    font-size: 56rpx;
    font-weight: 700;
    box-shadow: var(--wx-shadow);
}

.app-title {
    margin-top: 26rpx;
    font-size: 40rpx;
}

.login-notice {
    margin-bottom: 24rpx;
    padding: 20rpx 24rpx;
    border: 1rpx solid var(--wx-line);
    border-inline-start: 4rpx solid var(--wx-danger);
    border-radius: 12rpx;
    background: var(--wx-card);
    color: var(--wx-danger);
    font-size: 25rpx;
}

.form-card {
    border-radius: 18rpx;
    overflow: hidden;
    box-shadow: var(--wx-shadow);
}

.field-row {
    display: flex;
    align-items: center;
    min-height: 104rpx;
    padding: 0 30rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);

    &.last {
        border-bottom: none;
    }
}

.field-label {
    width: 136rpx;
    color: var(--wx-text);
    font-size: 30rpx;
}

.field-input {
    flex: 1;
    height: 104rpx;
    color: var(--wx-text);
    font-size: 30rpx;
}

.option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 28rpx;
    margin-bottom: 42rpx;
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.option-item {
    display: flex;
    align-items: center;
}

.checkbox {
    width: 30rpx;
    height: 30rpx;
    margin-right: 12rpx;
    border-radius: 50%;
    border: 2rpx solid var(--wx-line);
    background: var(--wx-card);

    &.active {
        border-color: var(--wx-brand);
        background: var(--wx-brand);
        box-shadow: inset 0 0 0 6rpx var(--wx-card);
    }
}

.option-link {
    color: var(--wx-link);
}

.submit-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 96rpx;
    padding: 0 18rpx;
    border-radius: 12rpx;
    background: var(--wx-brand);
    color: var(--wx-on-brand);
    font-size: 32rpx;
    font-weight: 500;
    line-height: 1.3;

    &[disabled] {
        background: var(--wx-dim-button);
        color: var(--wx-text-2);
    }
}

.oauth-area {
    margin-top: 44rpx;
}

.oauth-divider {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--wx-text-3);
    font-size: 23rpx;

    &::before,
    &::after {
        content: '';
        flex: 1;
        height: 1rpx;
        background: var(--wx-line);
    }

    text {
        padding: 0 22rpx;
    }
}

.oauth-buttons {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 30rpx;
    margin-top: 22rpx;
}

.oauth-icon-btn {
    width: 76rpx;
    height: 76rpx;
    margin: 0;
    padding: 0;
    border-radius: 50%;
    border: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 76rpx;
    overflow: hidden;
    box-shadow: var(--wx-shadow);
    transition: transform 0.15s ease, opacity 0.15s ease;
}

.oauth-icon-btn::after {
    border: 0;
}

.oauth-icon-btn:active {
    opacity: 0.86;
    transform: scale(0.94);
}

.github-btn {
    background: transparent;
}

.gitee-btn {
    background: transparent;
}

.oauth-icon {
    width: 100%;
    height: 100%;
    display: block;
}

.register-row {
    display: flex;
    justify-content: center;
    gap: 10rpx;
    margin-top: 34rpx;
    font-size: 25rpx;
}

.register-link {
    color: var(--wx-link);
}
</style>
