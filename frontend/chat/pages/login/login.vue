<template>
    <view class="page-shell" :class="appThemeClass">
      <view class="login-panel">
        <view class="brand-block">
            <view class="logo-box"><image src="/static/icons/group-chat.svg" mode="aspectFit" /></view>
            <text class="headline app-title">欢迎回来</text>
            <text class="app-subtitle">登录 IM，与朋友保持联系</text>
        </view>

        <view v-if="notice" class="login-notice" role="alert">{{ notice }}</view>
        <view class="form-card wx-card">
            <view class="field-row">
                <text class="field-label">用户名</text>
                <input v-model.trim="form.username" class="field-input" :disabled="loading" maxlength="32" placeholder="请输入用户名" aria-label="用户名" />
            </view>
            <view class="field-row last">
                <text class="field-label">密码</text>
                <input
                    v-model="form.password"
                    class="field-input"
                    :disabled="loading"
                    aria-label="密码"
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
                    <text>GitHub</text>
                </button>
                <button class="oauth-icon-btn gitee-btn" aria-label="Gitee 登录" @click="handleThirdPartyLogin('Gitee')">
                    <image class="oauth-icon" src="/static/oauth/gitee.svg" mode="aspectFit" />
                    <text>Gitee</text>
                </button>
            </view>
            <text class="oauth-status">第三方登录暂未接入，请使用账号密码登录</text>
        </view>
        <view class="register-row">
            <text class="muted">还没有账号？</text>
            <text class="register-link" @click="goRegister">去注册</text>
        </view>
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
            showToast(`${provider} 登录尚未配置，请使用账号密码登录`);
        }
    }
};
</script>

<style lang="scss" scoped src="./login.scss"></style>
