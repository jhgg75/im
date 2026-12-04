<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { BasicLayout, ThemeToggle, UserDropdown } from '@vben/layouts';
import { LockKeyhole } from '@vben/icons';
import { endSession, session } from './session';
const router = useRouter();
const logo = `${import.meta.env.BASE_URL}logo.svg`;
const accountMenus = computed(() => [{ text: '修改密码', icon: LockKeyhole, handler: () => router.push('/account') }]);
</script>
<template>
  <BasicLayout @click-logo="router.push('/overview')" @clear-preferences-and-logout="endSession()">
    <template #header-right-155><ThemeToggle /></template>
    <template #user-dropdown><UserDropdown :avatar="logo" :text="session?.nickname || session?.username" :description="session?.username" :menus="accountMenus" @logout="endSession()" /></template>
  </BasicLayout>
</template>
