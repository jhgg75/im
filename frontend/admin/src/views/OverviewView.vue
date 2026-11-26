<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { ChatDotRound, ChatLineRound, Refresh, User, ArrowRight } from '@element-plus/icons-vue';
import { administration } from '../api.js';
import { formatDate, formatNumber, formatTime, initial } from '../format.js';

const metrics = [
    { key: 'users', label: '用户总数', icon: User },
    { key: 'groups', label: '群聊总数', icon: ChatDotRound },
    { key: 'messages', label: '消息总数', icon: ChatLineRound }
];
const stats = ref({});
const recentUsers = ref([]);
const recentGroups = ref([]);
const updated = ref(null);
const loading = ref(true);
const error = ref('');
let pending;

async function load() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    loading.value = true;
    error.value = '';
    const filters = { pageNumber: 1, pageSize: 5 };
    try {
        const [overview, users, groups] = await Promise.all([
            administration.overview(request.signal),
            administration.directory('users', filters, request.signal),
            administration.directory('groups', filters, request.signal)
        ]);
        if (request.signal.aborted) return;
        stats.value = overview;
        recentUsers.value = users.items;
        recentGroups.value = groups.items;
        updated.value = new Date();
    } catch (failure) {
        if (!request.signal.aborted) error.value = failure.message;
    } finally {
        if (pending === request) loading.value = false;
    }
}

onMounted(load);
onUnmounted(() => pending?.abort());
</script>

<template>
    <section>
        <div class="page-heading">
            <h1>系统概览</h1>
            <div class="heading-actions">
                <span v-if="updated" class="updated-at">更新于 {{ formatTime(updated) }}</span>
                <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
            </div>
        </div>
        <el-alert v-if="error" class="view-alert" :title="error" type="error" show-icon :closable="false" />
        <div class="metric-strip" aria-label="IM 系统数据" :aria-busy="loading">
            <article v-for="metric in metrics" :key="metric.key" class="metric">
                <div class="metric-top">
                    <h2>{{ metric.label }}</h2>
                    <el-icon><component :is="metric.icon" /></el-icon>
                </div>
                <strong>{{ formatNumber(stats[metric.key]) }}</strong>
            </article>
        </div>
        <div class="overview-panels">
            <section class="panel" :aria-busy="loading">
                <div class="panel-heading">
                    <h2>最近注册</h2>
                    <RouterLink class="panel-link" :to="{ name: 'users' }">
                        查看用户 <el-icon><ArrowRight /></el-icon>
                    </RouterLink>
                </div>
                <p v-if="!recentUsers.length" class="panel-empty">{{ loading ? '正在加载用户…' : '暂无注册记录' }}</p>
                <ul v-else class="recent-list">
                    <li v-for="user in recentUsers" :key="user.id">
                        <span class="record-avatar">{{ initial(user.nickname || user.username) }}</span>
                        <span class="record-meta">
                            <strong>{{ user.nickname || user.username }}</strong>
                            <small>@{{ user.username }}</small>
                        </span>
                        <span class="recent-date">{{ formatDate(user.createdAt) }}</span>
                    </li>
                </ul>
            </section>
            <section class="panel" :aria-busy="loading">
                <div class="panel-heading">
                    <h2>最近建群</h2>
                    <RouterLink class="panel-link" :to="{ name: 'groups' }">
                        查看群聊 <el-icon><ArrowRight /></el-icon>
                    </RouterLink>
                </div>
                <p v-if="!recentGroups.length" class="panel-empty">{{ loading ? '正在加载群聊…' : '暂无群聊记录' }}</p>
                <ul v-else class="recent-list">
                    <li v-for="group in recentGroups" :key="group.id">
                        <span class="record-avatar group-avatar"><el-icon><ChatDotRound /></el-icon></span>
                        <span class="record-meta">
                            <strong>{{ group.title || '未命名群聊' }}</strong>
                            <small>{{ formatNumber(group.memberCount) }} 位成员</small>
                        </span>
                        <span class="recent-date">{{ formatDate(group.createdAt) }}</span>
                    </li>
                </ul>
            </section>
        </div>
    </section>
</template>
