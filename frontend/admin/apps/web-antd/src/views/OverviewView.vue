<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { MessageSquareCode, RotateCw } from '@vben/icons';
import { administration } from '../api';
import type { Group, Overview, User } from '../api';
import { errorMessage, formatDate, initial } from '../format';
import OverviewTrend from '../components/OverviewTrend.vue';
const stats = ref<Overview | null>(null), users = shallowRef<User[]>([]), groups = shallowRef<Group[]>([]);
const loading = ref(true), error = ref('');
const numberFormat = new Intl.NumberFormat('zh-CN');
let pending: AbortController | undefined;
const metrics = [
  { key: 'users', label: '用户总数', trend: '新增用户' },
  { key: 'groups', label: '群聊总数', trend: '新增群聊' },
  { key: 'messages', label: '消息总数', trend: '新增消息' },
] as const;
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
    stats.value = overview; users.value = recentUsers.items; groups.value = recentGroups.items;
  } catch (failure) { if (!current.signal.aborted) error.value = errorMessage(failure); }
  finally { if (pending === current) loading.value = false; }
}
onMounted(load); onScopeDispose(() => pending?.abort());
</script>
<template>
  <section class="admin-page">
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <section class="surface activity-panel" aria-labelledby="overview-activity">
      <header class="activity-toolbar">
        <div>
          <h2 id="overview-activity">近期趋势</h2>
          <span v-if="stats?.activity?.length" class="secondary">近 {{ stats.activity.length }} 天 · 北京时间</span>
        </div>
        <a-button size="small" :loading="loading" @click="load"><template #icon><RotateCw :size="14" /></template>刷新</a-button>
      </header>
      <div class="metric-grid">
        <article v-for="item in metrics" :key="item.key" class="metric-card">
          <h3>{{ item.label }}</h3>
          <strong>{{ stats ? numberFormat.format(stats[item.key]) : '—' }}</strong>
          <p class="secondary trend-label">{{ item.trend }}</p>
          <OverviewTrend v-if="stats?.activity?.length" :days="stats.activity" :metric="item.key" :label="item.trend" />
          <div v-else class="trend-placeholder">
            <a-skeleton v-if="loading" :paragraph="{ rows: 3 }" :title="false" active />
            <a-empty v-else :description="error ? '趋势暂不可用' : '暂无趋势数据'" />
          </div>
        </article>
      </div>
    </section>
    <div class="recent-grid">
      <section class="surface recent-panel"><header><h2>最近注册</h2><RouterLink to="/users">全部用户</RouterLink></header><a-skeleton v-if="loading && !users.length" :paragraph="{ rows: 6 }" active /><a-empty v-else-if="!users.length" :description="error ? '数据暂不可用' : '暂无注册记录'" /><ul v-else><li v-for="user in users" :key="user.id"><div class="record"><span class="record-avatar">{{ initial(user.nickname || user.username) }}</span><span class="record-meta"><strong>{{ user.nickname || user.username }}</strong><small>{{ user.username }}</small></span></div><time>{{ formatDate(user.createdAt) }}</time></li></ul></section>
      <section class="surface recent-panel"><header><h2>最近建群</h2><RouterLink to="/groups">全部群聊</RouterLink></header><a-skeleton v-if="loading && !groups.length" :paragraph="{ rows: 6 }" active /><a-empty v-else-if="!groups.length" :description="error ? '数据暂不可用' : '暂无群聊记录'" /><ul v-else><li v-for="group in groups" :key="group.id"><div class="record"><span class="record-avatar"><MessageSquareCode :size="18" /></span><span class="record-meta"><strong>{{ group.title || '未命名群聊' }}</strong><small>{{ group.memberCount }} 位成员 · {{ group.creator || '未知群主' }}</small></span></div><time>{{ formatDate(group.createdAt) }}</time></li></ul></section>
    </div>
  </section>
</template>
<style scoped>
.activity-panel { margin-bottom: 18px; }
.activity-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid hsl(var(--border)); }
.activity-toolbar > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.activity-toolbar h2 { margin: 0; font-size: 15px; font-weight: 600; }
.metric-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.metric-card { min-width: 0; padding: 16px 16px 10px; }
.metric-card + .metric-card { border-inline-start: 1px solid hsl(var(--border)); }
.metric-card h3 { margin: 0 0 4px; color: hsl(var(--muted-foreground)); font-size: 13px; font-weight: 500; }
.metric-card strong { font-size: 28px; line-height: 1.25; font-weight: 650; font-variant-numeric: tabular-nums; }
.trend-label { margin: 12px 0 2px; }
.trend-placeholder { min-height: 172px; display: grid; align-items: center; }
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
@media (max-width: 900px) {
  .metric-grid { grid-template-columns: 1fr; }
  .metric-card + .metric-card { border-inline-start: 0; border-top: 1px solid hsl(var(--border)); }
}
@media (max-width: 600px) {
  .activity-toolbar { padding: 12px 14px; }
  .metric-card { padding: 14px 12px 8px; }
  .recent-panel { padding: 0 14px 8px; }
  .recent-panel li { flex-wrap: wrap; gap: 6px; }
  .recent-panel time { margin-left: 48px; }
}
</style>
