<script setup lang="ts">
import { reactive, ref } from 'vue';
import { App } from 'ant-design-vue';
import { Search, RotateCw, UserRoundPen } from '@vben/icons';
import { administration } from '../api';
import type { Feedback, Query } from '../api';
import { usePage } from '../composables/use-page';
import { errorMessage, formatDate, initial } from '../format';
import ListPagination from '../components/ListPagination.vue';
const keyword = ref(''), status = ref<number | undefined>(), filters = ref<Query>({});
const { rows, total, page, pageSize, loading, error, load, search, paginate } = usePage(administration.feedback, () => filters.value);
const statusNames = ['待处理','处理中','已解决'];
const statusOptions = statusNames.map((label,value) => ({ label, value }));
const columns = [
  { title: '提交人', key: 'user', width: 180 }, { title: '反馈内容', dataIndex: 'content', width: 350, ellipsis: true },
  { title: '客户端版本', dataIndex: 'clientVersion', width: 120 }, { title: '状态', key: 'status', width: 105 },
  { title: '提交时间', key: 'date', width: 175 }, { title: '操作', key: 'actions', width: 120, fixed: 'right' as const },
];
const selected = ref<Feedback | null>(null), form = reactive({ status: 0, note: '' }), saving = ref(false), formError = ref('');
const { message } = App.useApp();
function query() { filters.value = { keyword: keyword.value.trim(), ...(status.value === undefined ? {} : { status: status.value }) }; search(); }
function reset() { keyword.value = ''; status.value = undefined; query(); }
function edit(row: Feedback) { selected.value = row; form.status = row.status; form.note = row.adminNote; formError.value = ''; }
async function save() {
  if (!selected.value || saving.value) return;
  saving.value = true; formError.value = '';
  try { await administration.handleFeedback(selected.value.id, { status: form.status, adminNote: form.note, revision: selected.value.revision }); selected.value = null; message.success('处理结果已保存'); await load(); }
  catch (failure) { formError.value = errorMessage(failure); } finally { saving.value = false; }
}
</script>
<template>
  <section class="admin-page">
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <div class="surface"><form class="search-toolbar" @submit.prevent="query"><div class="search-field"><label for="feedback-keyword">提交人</label><a-input id="feedback-keyword" v-model:value="keyword" class="search-keyword" placeholder="用户名或昵称" allow-clear :maxlength="100" /></div><div class="search-field"><label for="feedback-status">处理状态</label><a-select id="feedback-status" v-model:value="status" :options="statusOptions" placeholder="全部状态" allow-clear style="min-width:160px" /></div><a-button type="primary" html-type="submit"><template #icon><Search :size="15" /></template>查询</a-button><a-button @click="reset"><template #icon><RotateCw :size="15" /></template>重置</a-button>
      <div class="toolbar-actions"><a-button :loading="loading" @click="load()"><template #icon><RotateCw :size="15" /></template>刷新</a-button></div>
    </form>
    <div class="table-wrap"><a-table :data-source="rows" :columns="columns" :loading="loading" :pagination="false" row-key="id" :scroll="{ x: 1050 }" :locale="{ emptyText: error ? '加载失败，请点击刷新重试' : '暂无反馈' }"><template #bodyCell="{ column, record }"><template v-if="column.key === 'user'"><div class="record"><span class="record-avatar">{{ initial(record.nickname || record.username) }}</span><span class="record-meta"><strong>{{ record.nickname || record.username }}</strong><small>{{ record.username }}</small></span></div></template><template v-else-if="column.key === 'status'"><a-tag :color="record.status === 2 ? 'success' : record.status === 1 ? 'processing' : 'default'">{{ statusNames[record.status] }}</a-tag></template><template v-else-if="column.key === 'date'">{{ formatDate(record.createdAt) }}</template><template v-else-if="column.key === 'actions'"><a-button type="link" @click="edit(record)"><template #icon><UserRoundPen :size="14" /></template>查看处理</a-button></template></template></a-table></div>
    <ListPagination :page="page" :page-size="pageSize" :total="total" :loading="loading" @change="paginate" /></div>
    <a-modal :open="!!selected" title="处理反馈" :footer="null" :width="640" destroy-on-close :mask-closable="!saving" :closable="!saving" :keyboard="!saving" @cancel="selected = null"><template v-if="selected"><div class="dialog-target"><span class="record-meta"><strong>{{ selected.nickname || selected.username }}</strong><small>{{ selected.username }} · {{ formatDate(selected.createdAt) }} · {{ selected.clientVersion || '未提供版本' }}</small></span></div><div class="feedback-content">{{ selected.content }}</div><a-form :model="form" layout="vertical" @finish="save"><a-form-item label="处理状态"><a-select v-model:value="form.status" :options="statusOptions" :disabled="saving" /></a-form-item><a-form-item label="处理说明（管理员内部备注）" name="note" :rules="[{ max: 1000, message: '备注最多 1000 个字符' }]"><a-textarea v-model:value="form.note" :rows="4" :maxlength="1000" show-count :disabled="saving" /></a-form-item><a-alert v-if="formError" :message="formError" type="error" show-icon class="dialog-error" /><a-space><a-button :disabled="saving" @click="selected = null">取消</a-button><a-button type="primary" html-type="submit" :loading="saving">保存处理结果</a-button></a-space></a-form></template></a-modal>
  </section>
</template>
<style scoped>.feedback-content { white-space: pre-wrap; overflow-wrap: anywhere; padding: 2px 0 22px; line-height: 1.8; }</style>
