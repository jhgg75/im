<script setup lang="ts">
import type { VbenFormSchema } from '@vben/common-ui';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { AuthenticationLogin, z } from '@vben/common-ui';
import { administration } from '../api';
import { beginSession, sessionNotice } from '../session';
import { errorMessage } from '../format';

defineOptions({ name: 'Login' });

const busy = ref(false), error = ref('');
const loginForm = ref<InstanceType<typeof AuthenticationLogin>>();
const router = useRouter(), route = useRoute();
const usernameRules = z.string({ required_error: '请输入管理员账号' }).trim().min(1, '请输入管理员账号').max(100, '账号最多 100 个字符');
const passwordRules = z.string({ required_error: '请输入密码' }).min(1, '请输入密码').max(1024, '密码过长');
const formSchema = computed((): VbenFormSchema[] => [
  {
    component: 'VbenInput', fieldName: 'username', label: '管理员账号',
    componentProps: {
      placeholder: '请输入管理员账号', 'aria-label': '管理员账号',
      autocomplete: 'username', maxlength: 100, disabled: busy.value,
    },
    rules: usernameRules,
  },
  {
    component: 'VbenInputPassword', fieldName: 'password', label: '密码',
    componentProps: {
      placeholder: '请输入密码', 'aria-label': '密码',
      autocomplete: 'current-password', maxlength: 1024, disabled: busy.value,
    },
    rules: passwordRules,
  },
]);

function guardPendingSubmit(event: KeyboardEvent) {
  if (busy.value) { event.preventDefault(); event.stopPropagation(); }
}

async function signIn(values: Record<string, unknown>) {
  if (busy.value || typeof values.username !== 'string' || typeof values.password !== 'string') return;
  busy.value = true; error.value = '';
  try {
    const account = await administration.login({ username: values.username.trim(), password: values.password });
    await loginForm.value?.getFormApi().resetForm({ values: { username: values.username, password: '' } });
    beginSession(account);
    const target = typeof route.query.redirect === 'string' ? route.query.redirect : '/overview';
    await router.replace(target.startsWith('/') && !target.startsWith('//') ? target : '/overview');
  } catch (failure) { error.value = errorMessage(failure); }
  finally { busy.value = false; }
}
</script>

<template>
  <div @keydown.enter.capture="guardPendingSubmit">
    <a-alert v-if="sessionNotice && !error" :message="sessionNotice" type="info" show-icon class="mb-6" />
    <a-alert v-if="error" :message="error" type="error" show-icon class="mb-6" />
    <AuthenticationLogin
      ref="loginForm"
      :form-schema="formSchema"
      :loading="busy"
      sub-title="使用已获管理权限的 IM 账号登录"
      :show-code-login="false"
      :show-forget-password="false"
      :show-qrcode-login="false"
      :show-register="false"
      :show-third-party-login="false"
      @submit="signIn"
    />
  </div>
</template>
