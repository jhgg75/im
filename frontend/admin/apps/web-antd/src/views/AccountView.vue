<script setup lang="ts">
import { reactive, ref } from 'vue';
import { App } from 'ant-design-vue';
import { LockKeyhole } from '@vben/icons';
import PasswordFields from '../components/PasswordFields.vue';
import { administration } from '../api';
import { endSession, session } from '../session';
import { errorMessage } from '../format';
const form = reactive({ currentPassword: '', password: '', confirmation: '' });
const busy = ref(false), error = ref('');
const { message, modal } = App.useApp();
function confirmChange() {
  if (busy.value) return;
  modal.confirm({ title: '确认修改管理员密码？', content: '修改成功后，后台和所有已登录的聊天设备都需要使用新密码重新登录。', okText: '确认修改', cancelText: '取消', onOk: save });
}
async function save() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const result = await administration.changePassword(form.currentPassword, form.password, form.confirmation);
    if (!result.success) throw new Error(result.message);
    form.currentPassword = ''; form.password = ''; form.confirmation = '';
    message.success('密码已修改，请重新登录'); endSession('密码已修改，请使用新密码登录');
  } catch (failure) { error.value = errorMessage(failure); }
  finally { busy.value = false; }
}
</script>
<template>
  <section class="admin-page">
    <header class="page-heading"><div><h1>账号安全</h1><p>管理当前管理员的登录密码</p></div></header>
    <div class="surface account-card">
      <h2>修改密码</h2>
      <div class="dialog-target"><span class="record-avatar"><LockKeyhole :size="18" /></span><span class="record-meta"><strong>{{ session?.nickname || session?.username }}</strong><small>{{ session?.username }}</small></span></div>
      <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
      <a-form :model="form" layout="vertical" @finish="confirmChange">
        <a-form-item label="当前密码" name="currentPassword" :rules="[{ required: true, message: '请输入当前密码' }]"><a-input-password v-model:value="form.currentPassword" autocomplete="current-password" :disabled="busy" :maxlength="1024" placeholder="请输入当前密码" /></a-form-item>
        <PasswordFields v-model:password="form.password" v-model:confirmation="form.confirmation" :disabled="busy" />
        <p class="dialog-note">修改后所有旧会话立即失效，请妥善保存新密码。</p>
        <a-button type="primary" html-type="submit" :loading="busy"><template #icon><LockKeyhole :size="15" /></template>修改密码</a-button>
      </a-form>
    </div>
  </section>
</template>
