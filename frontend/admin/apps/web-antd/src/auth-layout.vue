<script setup lang="ts">
import { AuthPageLayout } from '@vben/layouts';
import { preferences } from '@vben/preferences';
</script>

<template>
  <AuthPageLayout
    :app-name="preferences.app.name"
    :logo="preferences.logo.source"
    :logo-dark="preferences.logo.sourceDark"
    page-title="IM 管理台"
    page-description="用户、群聊、反馈与客户端版本管理"
  />
</template>
