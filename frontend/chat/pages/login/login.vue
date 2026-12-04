<template>
    <view class="page-shell" :class="appThemeClass">
      <view class="login-panel">
        <view class="brand-block">
            <view class="logo-box"><image src="/static/icons/group-chat.svg" mode="aspectFit" /></view>
            <text class="headline app-title">{{ $ui('欢迎回来') }}</text>
            <text class="app-subtitle">{{ $ui('登录 IM，与朋友保持联系') }}</text>
        </view>

        <view v-if="notice" class="login-notice" role="alert">{{ $ui(notice) }}</view>
        <view class="form-card wx-card">
            <view class="field-row">
                <text class="field-label">{{ $ui('用户名') }}</text>
                <input v-model.trim="form.username" class="field-input" :disabled="loading" maxlength="32" :placeholder="$ui('请输入用户名')" :aria-label="$ui('用户名')" />
            </view>
            <view class="field-row last">
                <text class="field-label">{{ $ui('密码') }}</text>
                <input
                    v-model="form.password"
                    class="field-input"
                    :disabled="loading"
                    :aria-label="$ui('密码')"
                    :password="!showPassword"
                    maxlength="64"
                    :placeholder="$ui('请输入密码')"
                    confirm-type="done"
                    @confirm="handleLogin"
                />
            </view>
        </view>

        <view class="option-row">
            <view class="option-item" @click="rememberMe = !rememberMe">
                <view class="checkbox" :class="{ active: rememberMe }"></view>
                <text>{{ $ui('记住账号') }}</text>
            </view>
            <text class="option-link" @click="showPassword = !showPassword">{{ showPassword ? $ui('隐藏密码') : $ui('显示密码') }}</text>
        </view>

        <button class="submit-btn" :disabled="loading || oauthLoading || !canSubmit" @click="handleLogin">
            <text>{{ loading ? $ui('登录中...') : $ui('登录') }}</text>
        </button>

        <view class="oauth-area">
            <view class="oauth-divider">
                <text>{{ $ui('其他登录方式') }}</text>
            </view>
            <view class="oauth-buttons">
                <button class="oauth-icon-btn github-btn" :aria-label="$ui('GitHub 登录')" :disabled="loading || oauthLoading || !providersEnabled.github" @click="handleThirdPartyLogin('GitHub')">
                    <image class="oauth-icon" src="/static/oauth/github.svg" mode="aspectFit" />
                    <text>{{ oauthLoading && oauthProvider === 'github' ? $ui('等待授权…') : 'GitHub' }}</text>
                </button>
                <button class="oauth-icon-btn gitee-btn" :aria-label="$ui('Gitee 登录')" :disabled="loading || oauthLoading || !providersEnabled.gitee" @click="handleThirdPartyLogin('Gitee')">
                    <image class="oauth-icon" src="/static/oauth/gitee.svg" mode="aspectFit" />
                    <text>{{ oauthLoading && oauthProvider === 'gitee' ? $ui('等待授权…') : 'Gitee' }}</text>
                </button>
            </view>
            <LoadingSkeleton v-if="providersPending && !oauthLoading" variant="inline" :rows="1" :label="$ui('正在加载登录方式')" />
            <text v-else class="oauth-status">{{ oauthLoading ? $ui('请在浏览器完成 {n0} 授权，完成后将自动登录', { n0: (oauthProvider === 'github' ? 'GitHub' : 'Gitee') }) : providersEnabled.github || providersEnabled.gitee ? $ui('首次使用第三方授权将自动注册 IM 账号') : $ui('第三方登录暂不可用，请使用账号密码登录') }}</text>
            <button v-if="oauthLoading" class="oauth-cancel" @click="cancelOAuthLogin">{{ $ui('取消授权登录') }}</button>
        </view>
        <view class="register-row">
            <text class="muted">{{ $ui('还没有账号？') }}</text>
            <text class="register-link" @click="goRegister">{{ $ui('去注册') }}</text>
        </view>
      </view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { authApi, userApi } from '@/utils/api.js';
import { clearAuth, getDefaultBaseUrl, setBaseUrl, setRefreshToken, setToken, setUserInfo, shouldUseStoredBaseUrl, showToast } from '@/utils/request.js';
import { forgetOAuthFlow, openOAuthAuthorization, pendingOAuthFlow, prepareOAuthWindow, rememberOAuthFlow } from '@/utils/oauthLogin.js';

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
            loading: false,
            providersEnabled: { github: false, gitee: false },
            providersPending: 2,
            oauthProvider: 'github',
            oauthLoading: false
        };
    },
    computed: {
        canSubmit() {
            return this.form.username.length >= 3 && this.form.password.length >= 6;
        }
    },
    async onLoad() {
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
        setBaseUrl(this.serverBaseUrl);
        for (const provider of ['github', 'gitee']) {
            authApi.oauthStatus(provider).then(result => { this.providersEnabled[provider] = !!result.enabled; }).catch(() => { this.providersEnabled[provider] = false; }).finally(() => { this.providersPending = Math.max(0, this.providersPending - 1); });
        }
        let pending = pendingOAuthFlow();
        // #ifdef H5
        this.stopOAuthWake = window.imDesktop?.oauthReturn?.onWake(action => {
            if (this.oauthFlow?.ticket === action.ticket && this.oauthFlow?.provider === action.provider && !this.oauthPolling) this.pollOAuthLogin();
        });
        if (!pending && window.imDesktop?.oauthReturn) {
            try { pending = await window.imDesktop.oauthReturn.pending(); }
            catch { this.notice = '未能恢复之前的授权，请重新登录'; }
        }
        // #endif
        if (pending) {
            this.oauthFlow = pending;
            this.oauthProvider = pending.provider;
            this.oauthLoading = true;
            this.pollOAuthLogin();
        }
    },
    onShow() {
        if (this.oauthLoading && !this.oauthPolling) this.pollOAuthLogin();
    },
    onUnload() {
        this.stopOAuthWake?.();
        clearTimeout(this.oauthTimer);
        this.oauthStopped = true;
    },
    methods: {
        async handleLogin() {
            if (!this.canSubmit || this.loading || this.oauthLoading) {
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

                await this.completeLogin(result);
            } catch (error) {
                console.error('登录失败', error);
                this.notice = error.message || '登录失败';
            } finally {
                this.loading = false;
            }
        },

        goRegister() {
            if (this.oauthLoading || this.loading) return;
            uni.navigateTo({
                url: '/pages/register/register'
            });
        },

        async completeLogin(result) {
            setToken(result.token);
            setRefreshToken(result.refreshToken);
            try {
                setUserInfo(await userApi.getCurrent());
                if (this.rememberMe) uni.setStorageSync('loginAccount', result.username);
                else uni.removeStorageSync('loginAccount');
                await signalr.start();
                showToast('登录成功', 'success');
                uni.switchTab({ url: '/pages/index/index' });
            } catch (error) {
                clearAuth();
                throw error;
            }
        },

        async handleThirdPartyLogin(provider) {
            provider = provider.toLowerCase();
            if (!['github', 'gitee'].includes(provider)) return;
            if (this.loading || this.oauthLoading || !this.providersEnabled[provider]) return;
            this.oauthProvider = provider;
            const popup = prepareOAuthWindow();
            this.oauthPopup = popup;
            this.oauthLoading = true;
            this.notice = '';
            this.oauthStopped = false;
            const attempt = this.oauthAttempt = (this.oauthAttempt || 0) + 1;
            try {
                const flow = await authApi.startOAuthLogin(provider);
                if (this.oauthStopped || attempt !== this.oauthAttempt) {
                    await authApi.cancelOAuthLogin(flow.provider, { ticket: flow.ticket, secret: flow.secret });
                    return;
                }
                this.oauthFlow = flow;
                rememberOAuthFlow(flow);
                // #ifdef H5
                if (window.imDesktop?.oauthReturn) await window.imDesktop.oauthReturn.register(flow);
                // #endif
                if (this.oauthStopped || attempt !== this.oauthAttempt) return;
                openOAuthAuthorization(flow, popup);
                this.pollOAuthLogin();
            } catch (error) {
                popup?.close();
                if (attempt !== this.oauthAttempt) return;
                this.notice = error.message || '第三方登录未能启动';
                await this.cancelOAuthLogin();
            }
        },

        async pollOAuthLogin() {
            clearTimeout(this.oauthTimer);
            if (!this.oauthFlow || this.oauthStopped || this.oauthPolling) return;
            const flow = this.oauthFlow;
            this.oauthPolling = true;
            try {
                if (Date.parse(flow.expiresAt) <= Date.now()) throw Error('授权已过期，请重新登录');
                const result = await authApi.pollOAuthLogin(flow.provider, { ticket: flow.ticket, secret: flow.secret });
                if (this.oauthStopped || this.oauthFlow !== flow) return;
                if (result.status === 'completed') {
                    forgetOAuthFlow();
                    this.oauthPopup?.close();
                    // #ifdef H5
                    await window.imDesktop?.oauthReturn?.clear({ provider: flow.provider, ticket: flow.ticket, completed: true });
                    // #endif
                    await this.completeLogin(result.login);
                    this.oauthFlow = null;
                    this.oauthLoading = false;
                } else if (result.status === 'failed') {
                    throw Error(result.message || '授权未完成，请重新尝试');
                } else {
                    this.oauthTimer = setTimeout(() => this.pollOAuthLogin(), 2000);
                }
            } catch (error) {
                if (!this.oauthStopped && this.oauthFlow === flow) {
                    this.notice = error.message || '第三方登录失败，请重新尝试';
                    forgetOAuthFlow();
                    // #ifdef H5
                    window.imDesktop?.oauthReturn?.clear({ provider: flow.provider, ticket: flow.ticket, completed: true }).catch(() => {});
                    // #endif
                    this.oauthLoading = false;
                    this.oauthFlow = null;
                    this.oauthPopup?.close();
                }
            } finally {
                this.oauthPolling = false;
            }
        },

        async cancelOAuthLogin() {
            this.oauthAttempt = (this.oauthAttempt || 0) + 1;
            clearTimeout(this.oauthTimer);
            const flow = this.oauthFlow;
            this.oauthFlow = null;
            this.oauthStopped = true;
            this.oauthLoading = false;
            forgetOAuthFlow();
            this.oauthPopup?.close();
            if (flow) {
                // #ifdef H5
                await window.imDesktop?.oauthReturn?.clear({ provider: flow.provider, ticket: flow.ticket });
                // #endif
                try { await authApi.cancelOAuthLogin(flow.provider, { ticket: flow.ticket, secret: flow.secret }); }
                catch { /* The handoff may already have expired or been consumed. */ }
            }
        }
    }
};
</script>

<style lang="scss" scoped src="./login.scss"></style>
