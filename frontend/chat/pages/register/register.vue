<template>
    <view class="page-shell" :class="appThemeClass">
        <view class="top-bar">
            <text class="back-text" @click="goBack">{{ $ui('取消') }}</text>
            <text class="headline title">{{ $ui('注册') }}</text>
            <view class="holder"></view>
        </view>

        <view class="form-card wx-card">
            <view class="field-row">
                <text class="field-label">{{ $ui('用户名') }}</text>
                <input v-model.trim="form.username" class="field-input" :disabled="loading" maxlength="32" :placeholder="$ui('3–32 位用户名')" :aria-label="$ui('用户名')" @blur="touched.username = true" />
            </view>
            <text v-if="showError('username')" class="field-error" role="alert">{{ errors.username }}</text>
            <view class="field-row">
                <text class="field-label">{{ $ui('昵称') }}</text>
                <input v-model.trim="form.nickname" class="field-input" :disabled="loading" maxlength="32" :placeholder="$ui('给自己一个昵称')" :aria-label="$ui('昵称')" />
            </view>
            <view class="field-row">
                <text class="field-label">{{ $ui('密码') }}</text>
                <input v-model="form.password" class="field-input" :disabled="loading" password maxlength="64" :placeholder="$ui('6–64 位密码')" :aria-label="$ui('密码')" @blur="touched.password = true" />
            </view>
            <text v-if="showError('password')" class="field-error" role="alert">{{ errors.password }}</text>
            <view class="field-row last">
                <text class="field-label">{{ $ui('邮箱') }}</text>
                <input v-model.trim="form.email" class="field-input" :disabled="loading" maxlength="100" :placeholder="$ui('选填，例如 name@example.com')" :aria-label="$ui('邮箱')" @blur="touched.email = true" @confirm="handleRegister" />
            </view>
            <text v-if="showError('email')" class="field-error" role="alert">{{ errors.email }}</text>
        </view>

        <button class="submit-btn" :disabled="loading" @click="handleRegister">
            <text>{{ loading ? $ui('注册中...') : $ui('完成注册') }}</text>
        </button>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { authApi, userApi } from '@/utils/api.js';
import { setRefreshToken, setToken, setUserInfo, showToast } from '@/utils/request.js';
import { registrationErrors } from '@/utils/registrationValidation.js';

export default {
    data() {
        return {
            form: {
                username: '',
                nickname: '',
                password: '',
                email: ''
            },
            loading: false,
            submitted: false,
            touched: { username: false, password: false, email: false }
        };
    },
    computed: {
        errors() { return registrationErrors(this.form); }
    },
    methods: {
        showError(field) {
            return this.errors[field] && (this.submitted || this.touched[field] || this.form[field].length > 0);
        },
        async handleRegister() {
            if (this.loading) {
                return;
            }
            this.submitted = true;
            const firstError = Object.values(this.errors).find(Boolean);
            if (firstError) {
                showToast(firstError);
                return;
            }

            this.loading = true;

            try {
                const result = await authApi.register({
                    username: this.form.username,
                    nickname: this.form.nickname || this.form.username,
                    password: this.form.password,
                    email: this.form.email || null
                });

                setToken(result.token);
                setRefreshToken(result.refreshToken);
                const currentUser = await userApi.getCurrent();
                setUserInfo(currentUser);
                await signalr.start();
                showToast('注册成功', 'success');

                uni.switchTab({
                    url: '/pages/index/index'
                });
            } catch (error) {
                console.error('注册失败', error);
                showToast(error.message || '注册失败');
            } finally {
                this.loading = false;
            }
        },

        goBack() {
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    box-sizing: border-box;
    min-height: 100vh;
    padding: max(88rpx, env(safe-area-inset-top)) 0 calc(40rpx + env(safe-area-inset-bottom));
    background: var(--wx-bg);
}

.page-shell > * {
    width: calc(100% - 64rpx);
    max-width: 432px;
    margin-inline: auto;
}

.top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 42rpx;
}

.back-text,
.holder {
    width: 80rpx;
    font-size: 28rpx;
}

.back-text {
    color: var(--wx-link);
}

.title {
    font-size: 34rpx;
}

.form-card {
    border-radius: var(--wx-radius-xl);
    overflow: hidden;
}

.field-row {
    display: flex;
    align-items: center;
    min-height: 102rpx;
    padding: 0 30rpx;
    border-bottom: 1rpx solid var(--wx-line-soft);

    &.last {
        border-bottom: none;
    }
}

.field-label {
    width: 124rpx;
    color: var(--wx-text);
    font-size: 30rpx;
}

.field-input {
    flex: 1;
    height: 102rpx;
    color: var(--wx-text);
    font-size: 30rpx;
    min-width: 0;
}

.field-error {
    display: block;
    padding: 8px 15px;
    color: var(--wx-danger);
    background: var(--wx-card);
    font-size: 13px;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.submit-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 96rpx;
    margin-top: 46rpx;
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
</style>
