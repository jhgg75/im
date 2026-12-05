<template>
    <view class="account-password-settings" :class="{ compact }">
        <view class="password-setting-row">
            <text>{{ $ui('登录密码') }}</text>
            <button v-if="canChangePassword" class="password-button" role="button" tabindex="0" :disabled="disabled || pending || !account" :aria-expanded="expanded" @tap="toggleForm" @keydown.enter.stop.prevent="toggleForm" @keydown.space.stop.prevent="toggleForm">{{ expanded ? $ui('取消修改') : $ui('修改密码') }}</button>
            <text v-else class="password-setting-note">{{ externalAccount ? $ui('第三方授权登录，不支持修改密码') : $ui('正在加载账号资料') }}</text>
        </view>
        <view v-if="expanded && canChangePassword" class="password-form" role="group" :aria-label="$ui('修改密码')">
            <text class="password-account">{{ $ui('当前账号：{account}', { account }) }}</text>
            <label class="password-field"><text>{{ $ui('当前密码') }}</text><input v-model="form.currentPassword" :password="true" :aria-label="$ui('当前密码')" :placeholder="$ui('请输入当前密码')" :disabled="disabled || pending" maxlength="1024" autocomplete="current-password" @input="error = ''" /></label>
            <label class="password-field"><text>{{ $ui('新密码') }}</text><input v-model="form.newPassword" :password="true" :aria-label="$ui('新密码')" :placeholder="$ui('6–64 位，与当前密码不同')" :disabled="disabled || pending" maxlength="64" autocomplete="new-password" @input="error = ''" /></label>
            <label class="password-field"><text>{{ $ui('确认新密码') }}</text><input v-model="form.confirmPassword" :password="true" :aria-label="$ui('确认新密码')" :placeholder="$ui('请再次输入新密码')" :disabled="disabled || pending" maxlength="64" autocomplete="new-password" confirm-type="done" @input="error = ''" @confirm="submit" /></label>
            <text class="password-description">{{ $ui('修改后，所有设备都需要使用新密码重新登录。') }}</text>
            <text v-if="error" class="password-error" role="alert">{{ $ui(error) }}</text>
            <view class="password-actions"><button class="password-button password-submit" role="button" tabindex="0" :disabled="disabled || pending" @tap="submit" @keydown.enter.stop.prevent="submit" @keydown.space.stop.prevent="submit">{{ submitting ? $ui('修改中…') : $ui('保存新密码') }}</button></view>
        </view>
    </view>
</template>

<script>
import { authApi } from '@/utils/api.js';
import { getToken, invalidateChatSession, showModal } from '@/utils/request.js';

const emptyForm = () => ({ currentPassword: '', newPassword: '', confirmPassword: '' });

export default {
    props: { account: { type: String, default: '' }, compact: Boolean, disabled: Boolean, canChangePassword: Boolean, externalAccount: Boolean },
    emits: ['busy-change'],
    data() { return { expanded: false, form: emptyForm(), error: '', pending: false, submitting: false }; },
    watch: {
        pending(value) { this.$emit('busy-change', value); },
        canChangePassword(value) { if (!value) { this.form = emptyForm(); this.expanded = false; this.error = ''; } }
    },
    beforeUnmount() { this.disposed = true; this.form = emptyForm(); this.$emit('busy-change', false); },
    methods: {
        toggleForm() {
            if (this.disabled || this.pending || !this.canChangePassword) return;
            this.form = emptyForm(); this.error = ''; this.expanded = !this.expanded;
        },
        validate() {
            const { currentPassword, newPassword, confirmPassword } = this.form;
            if (!currentPassword.trim()) return '请输入当前密码';
            if (!newPassword.trim()) return '请输入新密码';
            if (newPassword.length < 6 || newPassword.length > 64) return '密码长度应为 6–64 位';
            if (newPassword === currentPassword) return '新密码不能与原密码相同';
            if (!confirmPassword) return '请再次输入新密码';
            if (newPassword !== confirmPassword) return '两次输入的新密码不一致';
            return '';
        },
        async submit() {
            if (this.disabled || this.pending || !this.account || !this.canChangePassword) return;
            this.error = this.validate();
            if (this.error) return;
            this.pending = true;
            try {
                const confirmed = await new Promise(resolve => showModal({
                    title: '确认修改密码',
                    content: this.$ui('即将修改账号 {account} 的密码。修改后所有设备都需要重新登录。', { account: this.account }),
                    confirmText: '确认修改',
                    success: result => resolve(result.confirm), fail: () => resolve(false)
                }));
                if (!confirmed || this.disposed) return;
                this.submitting = true;
                const token = getToken();
                await authApi.changePassword({ currentPassword: this.form.currentPassword, newPassword: this.form.newPassword });
                this.form = emptyForm(); this.expanded = false;
                if (getToken() === token) invalidateChatSession('密码已修改，请使用新密码重新登录');
            } catch (error) {
                if (!this.disposed) this.error = error.message || '密码修改失败，请重试';
            } finally { this.pending = false; this.submitting = false; }
        }
    }
};
</script>

<style scoped>
.account-password-settings { overflow: hidden; border: 1px solid var(--wx-line-soft); border-radius: var(--wx-radius-lg); background: var(--wx-card); color: var(--wx-text); font-size: 15px; }
.password-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 60px; padding: 12px 16px; box-sizing: border-box; }
.password-button { display: flex; align-items: center; justify-content: center; flex: 0 0 auto; min-height: 32px; margin: 0; padding: 5px 12px; border-radius: 5px; background: var(--wx-dim-button); color: var(--wx-text); font-size: 13px; line-height: 1.5; }
.password-button:hover { background: var(--wx-pressed); }
.password-button[disabled] { opacity: .5; cursor: default; }
.password-button:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 2px; }
.password-form { padding: 16px; border-top: 1px solid var(--wx-line-soft); }
.password-account { display: block; margin-bottom: 18px; color: var(--wx-text-2); font-size: 12px; overflow-wrap: anywhere; }
.password-setting-note { max-width: 65%; color: var(--wx-text-3); font-size: 12px; line-height: 1.5; text-align: right; }
.password-field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; font-size: 13px; }
.password-field > input { min-width: 0; height: 42px; padding: 0 10px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); color: var(--wx-text); font-size: 14px; }
.password-field > input:focus-within { border-color: var(--wx-brand); }
.password-description { display: block; color: var(--wx-text-3); font-size: 12px; line-height: 1.6; }
.password-error { display: block; margin-top: 10px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
.password-actions { display: flex; justify-content: flex-end; margin-top: 16px; }
.password-submit, .password-submit:hover { min-height: 38px; padding: 6px 18px; background: var(--wx-brand); color: #fff; }
.compact { border: 0; border-bottom: 1px solid var(--wx-line-soft); border-radius: 0; background: transparent; font-size: 14px; }
.compact .password-setting-row { padding-right: 0; padding-left: 0; }
.compact .password-form { padding: 16px 0; }
.compact .password-button { min-height: 26px; padding: 4px 12px; font-size: 12px; }
@media (min-width: 720px) { .compact .password-field { display: grid; grid-template-columns: 84px minmax(0, 1fr); align-items: center; gap: 12px; } .compact .password-field > input { height: 34px; font-size: 13px; } }
</style>
