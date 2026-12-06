<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { App } from 'ant-design-vue';
import { Plus, RotateCw, Search } from '@vben/icons';
import { administration, type Announcement } from '../api';
import { usePage } from '../composables/use-page';
import { errorMessage, formatDate } from '../format';
import ListPagination from '../components/ListPagination.vue';

const keyword = ref('');
const filter = ref('');
const { rows, total, page, pageSize, loading, error, load, search, paginate } = usePage(administration.announcements, () => ({ keyword: filter.value }));
const { message } = App.useApp();
const columns = [
  { title: '公告', key: 'notice', width: 365 },
  { title: '状态', key: 'status', width: 100 },
  { title: '发布时间', key: 'publishedAt', width: 145 },
  { title: '更新时间', key: 'updatedAt', width: 145 },
  { title: '操作', key: 'actions', width: 200, fixed: 'right' as const },
];
const editor = ref<{ row?: Announcement } | null>(null);
const form = reactive({ title: '', content: '' });
const action = ref<{ row: Announcement; type: 'publish' | 'withdraw' | 'delete' } | null>(null);
const actionLabel = computed(() => action.value ? { publish: '发布', withdraw: '下线', delete: '删除' }[action.value.type] : '');
const pending = ref(false);
const dialogError = ref('');

function query() {
  filter.value = keyword.value.trim();
  search();
}

function openEditor(row?: Announcement) {
  editor.value = { row };
  form.title = row?.title || '';
  form.content = row?.content || '';
  dialogError.value = '';
}

function openAction(row: Announcement, type: 'publish' | 'withdraw' | 'delete') {
  action.value = { row, type };
  dialogError.value = '';
}

async function save() {
  if (!editor.value || pending.value) return;
  const row = editor.value.row;
  const body = { title: form.title.trim(), content: form.content.trim() };
  pending.value = true;
  dialogError.value = '';
  try {
    if (row) await administration.editAnnouncement(row.id, { ...body, revision: row.revision });
    else await administration.createAnnouncement(body);
    editor.value = null;
    message.success(row ? '公告已更新' : '公告草稿已保存');
    if (row) await load();
    else { keyword.value = ''; query(); }
  } catch (failure) {
    dialogError.value = errorMessage(failure);
  } finally {
    pending.value = false;
  }
}

async function confirmAction() {
  if (!action.value || pending.value) return;
  const { row, type } = action.value;
  const label = actionLabel.value;
  pending.value = true;
  dialogError.value = '';
  try {
    if (type === 'delete') await administration.deleteAnnouncement(row.id, row.revision);
    else await administration.publishAnnouncement(row.id, { revision: row.revision, isPublished: type === 'publish' });
    action.value = null;
    message.success(`公告已${label}`);
    await load();
  } catch (failure) {
    dialogError.value = errorMessage(failure);
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <section class="admin-page">
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <div class="surface">
      <form class="search-toolbar" @submit.prevent="query">
        <div class="search-field">
          <label for="announcement-keyword">公告标题</label>
          <a-input id="announcement-keyword" v-model:value="keyword" placeholder="搜索公告标题" class="search-keyword" :maxlength="80" allow-clear />
        </div>
        <a-button type="primary" html-type="submit"><template #icon><Search :size="15" /></template>查询</a-button>
        <a-button @click="keyword = ''; query()"><template #icon><RotateCw :size="15" /></template>重置</a-button>
        <div class="toolbar-actions">
          <a-button :loading="loading" @click="load()"><template #icon><RotateCw :size="15" /></template>刷新</a-button>
          <a-button type="primary" @click="openEditor()"><template #icon><Plus :size="15" /></template>新建公告</a-button>
        </div>
      </form>
      <div class="table-wrap">
        <a-table :data-source="rows" :columns="columns" :loading="loading" :pagination="false" row-key="id" :scroll="{ x: 955 }"
          :locale="{ emptyText: error ? '加载失败，请点击刷新重试' : filter ? '没有匹配的公告' : '暂无公告' }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'notice'">
              <div class="record-meta notice-cell"><strong :title="record.title">{{ record.title }}</strong><small>{{ record.content }}</small></div>
            </template>
            <template v-else-if="column.key === 'status'">
              <a-tag :color="record.isPublished ? 'success' : 'default'">{{ record.isPublished ? '已发布' : record.publishedAt ? '已下线' : '草稿' }}</a-tag>
            </template>
            <template v-else-if="column.key === 'publishedAt'">{{ formatDate(record.publishedAt) }}</template>
            <template v-else-if="column.key === 'updatedAt'">{{ formatDate(record.updatedAt) }}</template>
            <template v-else-if="column.key === 'actions'">
              <div class="row-actions">
                <a-button type="link" :disabled="pending" @click="openEditor(record)">编辑</a-button>
                <a-button v-if="record.isPublished" type="link" :disabled="pending" @click="openAction(record, 'withdraw')">下线</a-button>
                <template v-else>
                  <a-button type="link" :disabled="pending" @click="openAction(record, 'publish')">发布</a-button>
                  <a-button type="link" danger :disabled="pending" @click="openAction(record, 'delete')">删除</a-button>
                </template>
              </div>
            </template>
          </template>
        </a-table>
      </div>
      <ListPagination :page="page" :page-size="pageSize" :total="total" :loading="loading" @change="paginate" />
    </div>

    <a-modal :open="!!editor" :title="editor?.row ? '编辑公告' : '新建公告'" :footer="null" :width="560" destroy-on-close
      :closable="!pending" :mask-closable="!pending" :keyboard="!pending" @cancel="editor = null">
      <a-form v-if="editor" :model="form" layout="vertical" @finish="save">
        <a-form-item label="公告标题" name="title" :rules="[{ required: true, whitespace: true, message: '请输入公告标题' }]">
          <a-input v-model:value="form.title" aria-label="公告标题" :maxlength="80" :disabled="pending" show-count />
        </a-form-item>
        <a-form-item label="公告正文" name="content" :rules="[{ required: true, whitespace: true, message: '请输入公告正文' }]">
          <a-textarea v-model:value="form.content" aria-label="公告正文" :rows="6" :maxlength="2000" :disabled="pending" show-count />
        </a-form-item>
        <p v-if="editor.row?.isPublished" class="dialog-note">保存后，更新的公告会再次提醒用户。</p>
        <a-alert v-if="dialogError" :message="dialogError" type="error" show-icon class="dialog-error" />
        <a-space>
          <a-button :disabled="pending" @click="editor = null">取消</a-button>
          <a-button type="primary" html-type="submit" :loading="pending">{{ editor.row ? '保存修改' : '保存草稿' }}</a-button>
        </a-space>
      </a-form>
    </a-modal>

    <a-modal :open="!!action" :title="`${actionLabel}公告`" :ok-text="`确认${actionLabel}`" cancel-text="取消" :confirm-loading="pending"
      :closable="!pending" :mask-closable="!pending" :keyboard="!pending" :ok-button-props="{ danger: action?.type === 'delete' }"
      :cancel-button-props="{ disabled: pending }" destroy-on-close @ok="confirmAction" @cancel="action = null">
      <template v-if="action">
        <div class="dialog-target"><strong>{{ action.row.title }}</strong></div>
        <p class="dialog-note">{{ { publish: '发布后，公告会出现在用户的会话列表顶部。', withdraw: '下线后，客户端会移除这条公告。', delete: '删除后无法恢复这条公告。' }[action.type] }}</p>
        <a-alert v-if="dialogError" :message="dialogError" type="error" show-icon class="dialog-error" />
      </template>
    </a-modal>
  </section>
</template>

<style scoped>
.notice-cell { min-width: 0; }
.notice-cell strong, .notice-cell small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
