<script setup lang="ts">
defineProps<{ disabled?: boolean }>();
const password = defineModel<string>('password', { required: true });
const confirmation = defineModel<string>('confirmation', { required: true });
</script>
<template>
  <a-form-item label="新密码" name="password" :rules="[{ required: true, message: '请输入新密码' }, { min: 6, max: 64, message: '密码长度需为 6 至 64 个字符' }]" extra="6 至 64 个字符，建议同时使用字母、数字和符号。">
    <a-input-password v-model:value="password" :maxlength="64" autocomplete="new-password" :disabled="disabled" placeholder="请输入新密码" />
  </a-form-item>
  <a-form-item label="确认新密码" name="confirmation" :dependencies="['password']" :rules="[{ required: true, message: '请再次输入新密码' }, { validator: async (_rule: unknown, value: string) => { if (value !== password) throw new Error('两次输入的密码不一致'); } }]">
    <a-input-password v-model:value="confirmation" :maxlength="64" autocomplete="new-password" :disabled="disabled" placeholder="再次输入新密码" />
  </a-form-item>
</template>
