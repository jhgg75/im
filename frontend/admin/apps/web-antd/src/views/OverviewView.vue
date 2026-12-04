<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { LayoutGrid, UserRoundPen, MessageSquareCode, ArrowUpToLine } from '@vben/icons';
import { administration } from '../api';
import type { Group, Overview, User } from '../api';
import { errorMessage, formatDate, initial } from '../format';
import PageHeading from '../components/PageHeading.vue';
const stats = ref<Overview | null>(null), users = shallowRef<User[]>([]), groups = shallowRef<Group[]>([]);
const loading = ref(false), error = ref(''), updated = ref('');
let pending: AbortController | undefined;
const metrics = [
  { key: 'users' as const, label: '用户总数', icon: UserRoundPen, path: '/users' },
  { key: 'groups' as const, label: '群聊总数', icon: LayoutGrid, path: '/groups' },
  { key: 'messages' as const, label: '消息总数', icon: MessageSquareCode, path: '' },
];
async function load() {
  pending?.abort(); const current = new AbortController(); pending = current;
  loading.value = true; error.value = '';
  try {
    const [overview, recentUsers, recentGroups] = await Promise.all([
      administration.overview(current.signal),
      administration.users({ pageNumber: 1, pageSize: 5 }, current.signal),
      administration.groups({ pageNumber: 1, pageSize: 5 }, current.signal),
    ]);
    if (current.signal.aborted) return;
    stats.value = overview; users.value = recentUsers.items; groups.value = recentGroups.items; updated.value = formatDate(new Date().toISOString());
  } catch (failure) { if (!current.signal.aborted) error.value = errorMessage(failure); }
  finally { if (pending === current) loading.value = false; }
}
onMounted(load); onScopeDispose(() => pending?.abort());
</script>
<template>
  <section class="admin-page">
    <PageHeading title="系统概览" description="查看 IM 的用户、群聊与消息数据" :loading="loading" @refresh="load"><span v-if="updated" class="secondary overview-updated">更新于 {{ updated }}</span></PageHeading>
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <div class="metric-grid">
      <article v-for="item in metrics" :key="item.key" class="surface metric-card"><span class="metric-label">{{ item.label }}<component :is="item.icon" :size="19" /></span><a-skeleton v-if="loading && !stats" :paragraph="{ rows: 1 }" :title="false" active /><strong v-else>{{ stats ? new Intl.NumberFormat('zh-CN').format(stats[item.key]) : '—' }}</strong><RouterLink v-if="item.path" :to="item.path">查看{{ item.key === 'users' ? '用户' : '群聊' }}<ArrowUpToLine :size="13" style="transform:rotate(90deg)" /></RouterLink><span v-else class="secondary">已存储的聊天消息</span></article>
    </div>
    <div class="recent-grid">
      <section class="surface recent-panel"><header><h2>最近注册</h2><RouterLink to="/users">全部用户</RouterLink></header><a-skeleton v-if="loading && !users.length" :paragraph="{ rows: 6 }" active /><a-empty v-else-if="!users.length" :description="error ? '数据暂不可用' : '暂无注册记录'" /><ul v-else><li v-for="user in users" :key="user.id"><div class="record"><span class="record-avatar">{{ initial(user.nickname || user.username) }}</span><span class="record-meta"><strong>{{ user.nickname || user.username }}</strong><small>{{ user.username }}</small></span></div><time>{{ formatDate(user.createdAt) }}</time></li></ul></section>
      <section class="surface recent-panel"><header><h2>最近建群</h2><RouterLink to="/groups">全部群聊</RouterLink></header><a-skeleton v-if="loading && !groups.length" :paragraph="{ rows: 6 }" active /><a-empty v-else-if="!groups.length" :description="error ? '数据暂不可用' : '暂无群聊记录'" /><ul v-else><li v-for="group in groups" :key="group.id"><div class="record"><span class="record-avatar"><MessageSquareCode :size="18" /></span><span class="record-meta"><strong>{{ group.title || '未命名群聊' }}</strong><small>{{ group.memberCount }} 位成员 · {{ group.creator || '未知群主' }}</small></span></div><time>{{ formatDate(group.createdAt) }}</time></li></ul></section>
    </div>
  </section>
</template>
<style scoped>
.metric-grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 18px; margin-bottom: 22px; }
.metric-card { padding: 22px 24px; display: flex; flex-direction: column; align-items: flex-start; gap: 16px; }
.metric-label { display: flex; justify-content: space-between; width: 100%; color: hsl(var(--muted-foreground)); font-size: 13px; }
.metric-card strong { font-size: 32px; line-height: 1.2; font-weight: 650; font-variant-numeric: tabular-nums; }
.metric-card a { display: flex; align-items: center; gap: 4px; font-size: 12px; }
.recent-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 18px; }
.recent-panel { padding: 0 22px 10px; }
.recent-panel header { padding: 20px 0; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid hsl(var(--border)); }
.recent-panel h2 { font-size: 15px; font-weight: 600; margin: 0; }
.recent-panel header a { font-size: 12px; }
.recent-panel ul { list-style: none; padding: 0; margin: 0; }
.recent-panel li { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px 0; border-bottom: 1px solid hsl(var(--border) / .6); }
.recent-panel li:last-child { border: 0; }
.recent-panel time { flex-shrink: 0; font-size: 12px; color: hsl(var(--muted-foreground)); }
@media (max-width: 1100px) { .recent-grid { grid-template-columns: 1fr; } }
@media (max-width: 600px) { .metric-grid { gap: 10px; } .metric-card { padding: 16px 12px; gap: 12px; } .metric-card strong { font-size: 26px; } .metric-label svg { display: none; } .metric-card .secondary { font-size: 10px; } .recent-panel { padding: 0 14px 8px; } .recent-panel li { flex-wrap: wrap; gap: 6px; } .recent-panel time { margin-left: 48px; } .overview-updated { display: none; } }
</style>
