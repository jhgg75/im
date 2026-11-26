<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { ChatDotRound, EditPen, Lock, Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { PureTable } from '@pureadmin/table';
import { administration } from '../api.js';
import { formatDate, formatNumber, initial, parseDate } from '../format.js';

const props = defineProps({ kind: { type: String, required: true } });
const isUsers = props.kind === 'users';
const config = isUsers
    ? { title: '用户管理', name: '昵称', search: '搜索用户名或昵称', limit: 100, empty: '暂无用户' }
    : { title: '群聊管理', name: '群名称', search: '搜索群名称', limit: 200, empty: '暂无群聊' };

const columns = [
    { label: isUsers ? '用户' : '群聊', slot: 'identity', minWidth: 215 },
    ...(isUsers ? [
        { label: '账号状态', slot: 'status', minWidth: 160 },
        { label: '注册时间', prop: 'createdAt', formatter: (row) => formatDate(row.createdAt), minWidth: 167 },
        { label: '最近登录', prop: 'lastSeenAt', formatter: (row) => formatDate(row.lastSeenAt), minWidth: 167 }
    ] : [
        { label: '群主', prop: 'creator', formatter: (row) => row.creator || '—', minWidth: 130 },
        { label: '成员数', prop: 'memberCount', formatter: (row) => formatNumber(row.memberCount), width: 95 },
        { label: '创建时间', prop: 'createdAt', formatter: (row) => formatDate(row.createdAt), minWidth: 167 }
    ]),
    { label: isUsers ? '用户 ID' : '群 ID', prop: 'id', minWidth: 190, showOverflowTooltip: true },
    { label: '操作', slot: 'actions', fixed: 'right', width: isUsers ? 176 : 120 }
];

const rows = ref([]);
const input = ref('');
const keyword = ref('');
const page = ref(1);
const pageSize = ref(20);
const total = ref(0);
const loading = ref(true);
const error = ref('');
let pending;
let active = true;

async function load() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    loading.value = true;
    error.value = '';
    try {
        const result = await administration.directory(props.kind, {
            pageNumber: page.value,
            pageSize: pageSize.value,
            keyword: keyword.value
        }, request.signal);
        if (request.signal.aborted) return;
        rows.value = result.items;
        total.value = result.totalCount;
        if (result.totalPages > 0 && page.value > result.totalPages) {
            page.value = result.totalPages;
            await load();
        }
    } catch (failure) {
        if (!request.signal.aborted) {
            rows.value = [];
            total.value = 0;
            error.value = failure.message;
        }
    } finally {
        if (pending === request) loading.value = false;
    }
}

function search() {
    keyword.value = input.value.trim();
    page.value = 1;
    load();
}

function setPage(value) {
    page.value = value;
    load();
}

const editorOpen = ref(false);
const name = ref('');
const editing = ref(null);
const saving = ref(false);
const editError = ref('');
const suspensionOpen = ref(false);
const suspensionTarget = ref(null);
const mode = ref('temporary');
const hours = ref(24);
const reason = ref('');
const moderating = ref(false);
const suspensionError = ref('');
const now = ref(Date.now());
let clock;
const emptyText = computed(() => error.value ? '加载失败' : keyword.value ? '没有匹配的记录' : config.empty);
const displayName = (row) => isUsers ? row.nickname || row.username : row.title || '未命名群聊';
const suspensionMode = (row) => row.permanentlySuspended
    ? 'permanent'
    : parseDate(row.suspendedUntil).getTime() > now.value ? 'temporary' : 'none';

function openSuspension(row) {
    suspensionTarget.value = row;
    mode.value = suspensionMode(row) === 'none' ? 'temporary' : 'none';
    hours.value = 24;
    reason.value = '';
    suspensionError.value = '';
    suspensionOpen.value = true;
}

async function saveSuspension() {
    if (moderating.value) return;
    const duration = Number(hours.value);
    if (mode.value === 'temporary' && (!Number.isInteger(duration) || duration < 1 || duration > 8760)) {
        suspensionError.value = '请输入 1 至 8760 小时';
        return;
    }
    moderating.value = true;
    suspensionError.value = '';
    try {
        const result = await administration.suspend(suspensionTarget.value.id, {
            mode: mode.value,
            hours: mode.value === 'temporary' ? duration : null,
            reason: mode.value === 'none' ? null : reason.value.trim()
        });
        if (!active) return;
        suspensionOpen.value = false;
        ElMessage.success(result.message);
        await load();
    } catch (failure) {
        suspensionError.value = failure.message;
    } finally {
        moderating.value = false;
    }
}

function openEditor(row) {
    editing.value = row;
    name.value = isUsers ? row.nickname || '' : row.title || '';
    editError.value = '';
    editorOpen.value = true;
}

async function save() {
    if (saving.value) return;
    const value = name.value.trim();
    if (!value || value.length > config.limit) {
        editError.value = '请输入有效的' + config.name;
        return;
    }
    saving.value = true;
    editError.value = '';
    try {
        const result = await administration.rename(props.kind, editing.value.id, value);
        if (!active) return;
        editorOpen.value = false;
        ElMessage.success(result.message || '已保存');
        await load();
    } catch (failure) {
        editError.value = failure.message;
    } finally {
        saving.value = false;
    }
}

onMounted(() => {
    load();
    if (isUsers) clock = setInterval(() => { now.value = Date.now(); }, 1000);
});
onUnmounted(() => {
    active = false;
    pending?.abort();
    clearInterval(clock);
});
</script>

<template>
    <section>
        <div class="page-heading">
            <h1>{{ config.title }}</h1>
            <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
        </div>
        <el-alert v-if="error" class="view-alert" :title="error" type="error" show-icon :closable="false" />
        <div class="panel directory-panel">
            <div class="directory-toolbar">
                <form class="directory-search" @submit.prevent="search">
                    <el-input v-model="input" :prefix-icon="Search" :placeholder="config.search"
                        :aria-label="config.search" clearable maxlength="100" @clear="search" />
                    <el-button native-type="submit" type="primary">搜索</el-button>
                </form>
                <span class="directory-total">共 {{ formatNumber(total) }} 条</span>
            </div>
            <PureTable
                :data="rows"
                :columns="columns"
                :loading="loading"
                :empty-text="emptyText"
                row-key="id"
                locale="zhCn"
                class="directory-table"
            >
                <template #identity="{ row }">
                    <div class="table-record">
                        <span v-if="isUsers" class="record-avatar">{{ initial(displayName(row)) }}</span>
                        <span v-else class="record-avatar group-avatar"><el-icon><ChatDotRound /></el-icon></span>
                        <span class="record-meta">
                            <strong>{{ displayName(row) }}</strong>
                            <small v-if="isUsers">@{{ row.username }}</small>
                        </span>
                    </div>
                </template>
                <template #status="{ row }">
                    <div class="account-state">
                        <span class="account-state-label" :class="suspensionMode(row)">
                            {{ { none: '正常', temporary: '临时封禁', permanent: '永久封禁' }[suspensionMode(row)] }}
                        </span>
                        <small v-if="suspensionMode(row) === 'temporary'">至 {{ formatDate(row.suspendedUntil) }}</small>
                        <small v-if="suspensionMode(row) !== 'none' && row.suspensionReason" :title="row.suspensionReason">
                            {{ row.suspensionReason }}
                        </small>
                    </div>
                </template>
                <template #actions="{ row }">
                    <el-button link type="primary" :icon="EditPen" @click="openEditor(row)">
                        修改{{ config.name }}
                    </el-button>
                    <el-button v-if="isUsers" link :icon="Lock" @click="openSuspension(row)">
                        {{ suspensionMode(row) === 'none' ? '封禁' : '管理封禁' }}
                    </el-button>
                </template>
            </PureTable>
            <div class="directory-pagination">
                <el-pagination
                    layout="prev, pager, next"
                    :pager-count="5"
                    :current-page="page"
                    :page-size="pageSize"
                    :total="total"
                    :disabled="loading"
                    background
                    @current-change="setPage"
                />
            </div>
        </div>
        <el-dialog
            v-model="editorOpen"
            :title="'修改' + config.name"
            width="min(440px, calc(100vw - 32px))"
            :close-on-click-modal="!saving"
            :close-on-press-escape="!saving"
            :show-close="!saving"
            destroy-on-close
        >
            <form id="edit-record-form" class="edit-form" @submit.prevent="save">
                <label for="edit-record-name">{{ config.name }}</label>
                <el-input id="edit-record-name" v-model="name" :maxlength="config.limit" :disabled="saving" required />
                <el-alert v-if="editError" :title="editError" type="error" :closable="false" show-icon />
            </form>
            <template #footer>
                <el-button :disabled="saving" @click="editorOpen = false">取消</el-button>
                <el-button type="primary" native-type="submit" form="edit-record-form" :loading="saving">保存</el-button>
            </template>
        </el-dialog>
        <el-dialog
            v-if="isUsers"
            v-model="suspensionOpen"
            title="管理账号状态"
            width="min(460px, calc(100vw - 32px))"
            :close-on-click-modal="!moderating"
            :close-on-press-escape="!moderating"
            :show-close="!moderating"
            destroy-on-close
        >
            <form id="suspension-form" class="edit-form suspension-form" @submit.prevent="saveSuspension">
                <div v-if="suspensionTarget" class="suspension-target">
                    <span class="record-avatar">{{ initial(displayName(suspensionTarget)) }}</span>
                    <div class="record-meta">
                        <strong>{{ displayName(suspensionTarget) }}</strong>
                        <small>@{{ suspensionTarget.username }}</small>
                    </div>
                </div>
                <label for="suspension-mode">账号状态</label>
                <select id="suspension-mode" v-model="mode" :disabled="moderating">
                    <option value="temporary">临时封禁</option>
                    <option value="permanent">永久封禁</option>
                    <option v-if="suspensionTarget && suspensionMode(suspensionTarget) !== 'none'" value="none">解除封禁</option>
                </select>
                <template v-if="mode === 'temporary'">
                    <label for="suspension-hours">封禁时长（小时）</label>
                    <input id="suspension-hours" v-model.number="hours" type="number" min="1" max="8760" step="1" required :disabled="moderating" />
                </template>
                <template v-if="mode !== 'none'">
                    <label for="suspension-reason">封禁原因（选填）</label>
                    <el-input id="suspension-reason" v-model="reason" maxlength="200" :disabled="moderating" />
                    <p class="suspension-note">封禁生效后，该账号会立即退出聊天，并暂停登录。</p>
                </template>
                <el-alert v-if="suspensionError" :title="suspensionError" type="error" :closable="false" show-icon />
            </form>
            <template #footer>
                <el-button :disabled="moderating" @click="suspensionOpen = false">取消</el-button>
                <el-button :type="mode === 'none' ? 'primary' : 'danger'" native-type="submit" form="suspension-form" :loading="moderating">
                    {{ mode === 'none' ? '确认解封' : '确认封禁' }}
                </el-button>
            </template>
        </el-dialog>
    </section>
</template>
