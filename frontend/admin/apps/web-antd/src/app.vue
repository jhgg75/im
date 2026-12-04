<script setup lang="ts">
import { computed } from 'vue';
import { App, ConfigProvider, theme } from 'ant-design-vue';
import zhCN from 'ant-design-vue/es/locale/zh_CN';
import { useAntdDesignTokens } from '@vben/hooks';
import { usePreferences } from '@vben/preferences';
const { isDark } = usePreferences();
const { tokens } = useAntdDesignTokens();
const appearance = computed(() => ({
  algorithm: isDark.value ? theme.darkAlgorithm : theme.defaultAlgorithm,
  token: tokens,
}));
</script>
<template><ConfigProvider :locale="zhCN" :theme="appearance" :auto-insert-space-in-button="false"><App><RouterView /></App></ConfigProvider></template>
