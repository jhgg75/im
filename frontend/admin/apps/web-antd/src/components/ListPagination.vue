<script setup lang="ts">
defineProps<{ page: number; pageSize: number; total: number; loading?: boolean }>();
defineEmits<{ change: [page: number, size: number] }>();
</script>
<template><div class="list-pagination"><a-pagination :current="page" :page-size="pageSize" :total="total" :disabled="loading" :page-size-options="['10','20','50','100']" :show-total="(n: number) => `共 ${n} 条`" show-size-changer show-less-items @change="(p: number, s: number) => $emit('change', p, s)" /></div></template>
