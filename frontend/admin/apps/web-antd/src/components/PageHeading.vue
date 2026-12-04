<script setup lang="ts">
import { RotateCw } from '@vben/icons';
defineProps<{ title: string; description: string; loading?: boolean }>();
defineEmits<{ refresh: [] }>();
</script>
<template><header class="page-heading"><div><h1>{{ title }}</h1><p>{{ description }}</p></div><div class="heading-actions"><slot /><a-button :loading="loading" @click="$emit('refresh')"><template #icon><RotateCw :size="15" /></template>刷新</a-button></div></header></template>
