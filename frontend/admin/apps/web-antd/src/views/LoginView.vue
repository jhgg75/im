<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { LockKeyhole, UserRoundPen } from '@vben/icons';
import { administration } from '../api';
import { beginSession, sessionNotice } from '../session';
import { errorMessage } from '../format';
const form = reactive({ username: '', password: '' }), busy = ref(false), error = ref('');
const router = useRouter(), route = useRoute();
const logo = `${import.meta.env.BASE_URL}logo.svg`;
async function signIn() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const account = await administration.login({ username: form.username.trim(), password: form.password });
    beginSession(account); form.password = '';
    const target = typeof route.query.redirect === 'string' ? route.query.redirect : '/overview';
    await router.replace(target.startsWith('/') && !target.startsWith('//') ? target : '/overview');
  } catch (failure) { error.value = errorMessage(failure); }
  finally { busy.value = false; }
}
</script>
<template>
  <main class="login-page">
    <a class="login-brand" :href="`${$router.options.history.base}/`"><img :src="logo" alt="" />IM 管理台</a>
    <section class="login-card surface">
      <div class="login-mark"><LockKeyhole :size="24" /></div>
      <h1>登录管理台</h1><p class="login-description">使用已获管理权限的 IM 账号登录</p>
      <a-alert v-if="sessionNotice && !error" :message="sessionNotice" type="info" show-icon class="view-alert" />
      <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
      <a-form :model="form" layout="vertical" @finish="signIn">
        <a-form-item label="管理员账号" name="username" :rules="[{ required: true, whitespace: true, message: '请输入管理员账号' }]">
          <a-input v-model:value="form.username" size="large" autocomplete="username" placeholder="请输入账号" :maxlength="100" :disabled="busy"><template #prefix><UserRoundPen :size="17" class="secondary" /></template></a-input>
        </a-form-item>
        <a-form-item label="密码" name="password" :rules="[{ required: true, message: '请输入密码' }]">
          <a-input-password v-model:value="form.password" size="large" autocomplete="current-password" placeholder="请输入密码" :disabled="busy" :maxlength="1024"><template #prefix><LockKeyhole :size="17" class="secondary" /></template></a-input-password>
        </a-form-item>
        <a-button type="primary" html-type="submit" size="large" block :loading="busy">登录</a-button>
      </a-form>
      <div class="login-footer">账号没有权限或忘记密码？请联系部署管理员。</div>
    </section>
    <footer class="login-copyright">IM · 系统管理</footer>
  </main>
</template>
<style scoped>
.login-page { min-height: 100dvh; display: grid; place-items: center; padding: 90px 20px 60px; background: hsl(var(--background)); }
.login-brand { position: absolute; left: 32px; top: 26px; display: flex; align-items: center; gap: 12px; color: hsl(var(--foreground)); font-size: 17px; font-weight: 650; }
.login-brand img { width: 34px; height: 34px; }
.login-card { width: 420px; max-width: 100%; padding: 36px; box-shadow: 0 8px 32px #162a4508; }
.login-mark { width: 48px; height: 48px; display: grid; place-items: center; background: hsl(var(--primary) / .08); color: hsl(var(--primary)); border-radius: 12px; margin-bottom: 22px; }
h1 { font-size: 25px; font-weight: 650; margin: 0; }
.login-description { margin: 8px 0 28px; color: hsl(var(--muted-foreground)); }
.login-footer { font-size: 12px; color: hsl(var(--muted-foreground)); border-top: 1px solid hsl(var(--border)); padding-top: 22px; margin-top: 28px; line-height: 1.7; }
.login-copyright { position: absolute; bottom: 24px; color: hsl(var(--muted-foreground)); font-size: 12px; }
@media (max-width: 500px) { .login-card { padding: 26px 22px; } .login-brand { left: 22px; } }
</style>
