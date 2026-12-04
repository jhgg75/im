<script setup lang="ts">
import { onScopeDispose, reactive, ref } from 'vue';
import { App } from 'ant-design-vue';
import { Plus, ArrowUpToLine, ArrowUpToLine as Upload, CircleX } from '@vben/icons';
import { administration } from '../api';
import type { Release } from '../api';
import { usePage } from '../composables/use-page';
import { errorMessage, formatDate } from '../format';
import PageHeading from '../components/PageHeading.vue';
import ListPagination from '../components/ListPagination.vue';
const { rows, total, page, pageSize, loading, error, load, search, paginate } = usePage(administration.releases);
const { message, modal } = App.useApp();
const creating = ref(false), form = reactive({ version: '', notes: '' }), saving = ref(false), formError = ref('');
const selected = ref<Release | null>(null), busy = ref(''), uploadError = ref('');
const installerInput = ref<HTMLInputElement>(), blockmapInput = ref<HTMLInputElement>();
let uploadController: AbortController | undefined;
const columns = [
  { title: '版本', dataIndex: 'version', key: 'version', width: 120 }, { title: '平台', key: 'platform', width: 125 },
  { title: '状态', key: 'status', width: 100 }, { title: '更新说明', dataIndex: 'notes', ellipsis: true, width: 350 },
  { title: '发布时间', key: 'date', width: 175 }, { title: '操作', key: 'actions', width: 230, fixed: 'right' as const },
];
const status = (row: Release) => row.isPublished ? '已发布' : row.wasPublished ? '已撤回' : '草稿';
function openCreate() { form.version = ''; form.notes = ''; formError.value = ''; creating.value = true; }
async function create() {
  if (saving.value) return;
  saving.value = true; formError.value = '';
  try { selected.value = await administration.createRelease({ version: form.version.trim(), notes: form.notes.trim() }); creating.value = false; uploadError.value = ''; search(); }
  catch (failure) { formError.value = errorMessage(failure); } finally { saving.value = false; }
}
async function upload(kind: 'blockmap' | 'installer', event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0]; input.value = '';
  if (!file || !selected.value || busy.value) return;
  const expected = selected.value.installerName + (kind === 'blockmap' ? '.blockmap' : '');
  const maximum = kind === 'installer' ? 300 : 8;
  if (file.name !== expected || !file.size || file.size > maximum * 1024 * 1024) { uploadError.value = `请选择 ${expected}，文件大小需为 1 B 至 ${maximum} MB`; return; }
  busy.value = kind; uploadError.value = ''; uploadController = new AbortController();
  try { selected.value = await administration.uploadRelease(selected.value.id, kind, file, uploadController.signal); message.success('上传完成'); await load(); }
  catch (failure) { if (!uploadController.signal.aborted) uploadError.value = errorMessage(failure); }
  finally { busy.value = ''; }
}
function changePublication(row: Release, withdraw = false) {
  if (busy.value) return;
  modal.confirm({
    title: `${withdraw ? '撤回' : '发布'}版本 ${row.version}？`,
    content: withdraw ? '撤回后停止提供此版本的更新文件，已更新的客户端不会自动降级。' : '发布后 Windows 客户端可检查、下载并重启更新，请确认安装包和分块文件来自同一次构建。',
    okText: withdraw ? '确认撤回' : '发布版本', cancelText: '取消', okButtonProps: { danger: withdraw },
    onOk: async () => {
      if (busy.value) return;
      busy.value = row.id;
      try { if (withdraw) await administration.withdrawRelease(row.id); else await administration.publishRelease(row.id); selected.value = null; message.success(withdraw ? '版本已撤回' : '版本已发布'); await load(); }
      catch (failure) { message.error(errorMessage(failure)); throw failure; }
      finally { busy.value = ''; }
    },
  });
}
function closeUpload() { if (!busy.value) { selected.value = null; uploadError.value = ''; } }
onScopeDispose(() => uploadController?.abort());
</script>
<template>
  <section class="admin-page">
    <PageHeading title="客户端版本" description="维护 Windows 安装包、更新说明和发布状态" :loading="loading" @refresh="load"><a-button type="primary" @click="openCreate"><template #icon><Plus :size="16" /></template>新建版本</a-button></PageHeading>
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <div class="surface"><div class="release-summary"><span>版本列表 <span class="secondary">共 {{ total }} 个</span></span><span class="secondary">Windows x64 · 稳定版</span></div><div class="table-wrap"><a-table :data-source="rows" :columns="columns" :loading="loading" :pagination="false" row-key="id" :scroll="{ x: 1100 }" :locale="{ emptyText: error ? '加载失败，请点击刷新重试' : '暂无版本，新建后上传安装包并发布' }"><template #bodyCell="{ column, record }"><template v-if="column.key === 'version'"><strong>{{ record.version }}</strong></template><template v-else-if="column.key === 'platform'">Windows x64</template><template v-else-if="column.key === 'status'"><a-tag :color="record.isPublished ? 'success' : record.wasPublished ? 'default' : 'warning'">{{ status(record) }}</a-tag></template><template v-else-if="column.key === 'date'">{{ formatDate(record.publishedAt) }}</template><template v-else-if="column.key === 'actions'"><div class="row-actions"><template v-if="!record.wasPublished"><a-button type="link" :disabled="!!busy" @click="uploadError = ''; selected = record"><template #icon><Upload :size="14" /></template>上传文件</a-button><a-button type="link" :disabled="!!busy || !record.installerSize || !record.blockmapSize" @click="changePublication(record)"><template #icon><ArrowUpToLine :size="14" /></template>发布</a-button></template><a-button v-if="record.isPublished" type="link" danger :disabled="!!busy" @click="changePublication(record, true)"><template #icon><CircleX :size="14" /></template>撤回</a-button><span v-if="record.wasPublished && !record.isPublished" class="secondary">已撤回</span></div></template></template></a-table></div><ListPagination :page="page" :page-size="pageSize" :total="total" :loading="loading" @change="paginate" /></div>
    <a-modal v-model:open="creating" title="新建客户端版本" :width="560" :footer="null" :mask-closable="!saving" :closable="!saving" :keyboard="!saving" destroy-on-close><a-form :model="form" layout="vertical" @finish="create"><a-form-item label="版本号" name="version" :rules="[{ required: true, message: '请输入版本号' }, { pattern: /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, message: '请输入三段数字版本号，例如 1.0.38' }]"><a-input v-model:value="form.version" :maxlength="32" placeholder="例如 1.0.38" :disabled="saving" /></a-form-item><a-form-item label="更新说明" name="notes" :rules="[{ required: true, whitespace: true, message: '请输入更新说明' }, { max: 8000, message: '更新说明最多 8000 个字符' }]"><a-textarea v-model:value="form.notes" :rows="6" :maxlength="8000" show-count :disabled="saving" placeholder="填写此版本的功能和修复内容" /></a-form-item><a-alert v-if="formError" :message="formError" type="error" show-icon class="dialog-error" /><a-space><a-button :disabled="saving" @click="creating = false">取消</a-button><a-button type="primary" html-type="submit" :loading="saving">创建并上传</a-button></a-space></a-form></a-modal>
    <a-modal :open="!!selected" :title="`上传 ${selected?.version || ''} 更新文件`" :width="600" :mask-closable="!busy" :closable="!busy" :keyboard="!busy" @cancel="closeUpload"><template v-if="selected"><p class="dialog-note">上传同次构建生成的两个文件，完成后即可发布。</p><div class="release-file"><div><strong>安装包</strong><span>{{ selected.installerName }}</span><small>{{ selected.installerSize ? `${(selected.installerSize / 1048576).toFixed(1)} MB · 已上传` : '未上传 · 最大 300 MB' }}</small></div><a-button :loading="busy === 'installer'" :disabled="!!busy" @click="installerInput?.click()"><template #icon><Upload :size="15" /></template>{{ selected.installerSize ? '重新上传' : '上传安装包' }}</a-button></div><div class="release-file"><div><strong>分块文件</strong><span>{{ selected.installerName }}.blockmap</span><small>{{ selected.blockmapSize ? '已上传' : '未上传 · 最大 8 MB' }}</small></div><a-button :loading="busy === 'blockmap'" :disabled="!!busy" @click="blockmapInput?.click()"><template #icon><Upload :size="15" /></template>{{ selected.blockmapSize ? '重新上传' : '上传分块文件' }}</a-button></div><a-alert v-if="uploadError" :message="uploadError" type="error" class="view-alert" show-icon /><input ref="installerInput" type="file" accept=".exe" hidden @change="upload('installer', $event)" /><input ref="blockmapInput" type="file" accept=".blockmap" hidden @change="upload('blockmap', $event)" /></template><template #footer><a-button :disabled="!!busy" @click="closeUpload">稍后发布</a-button><a-button type="primary" :disabled="!!busy || !selected?.installerSize || !selected?.blockmapSize" @click="selected && changePublication(selected)">发布版本</a-button></template></a-modal>
  </section>
</template>
<style scoped>
.release-summary { display: flex; justify-content: space-between; gap: 12px; padding: 20px; font-weight: 600; }.release-summary .secondary { font-weight: 400; margin-left: 8px; }
.release-file { display: flex; justify-content: space-between; gap: 16px; align-items: center; padding: 20px 0; border-top: 1px solid hsl(var(--border)); }.release-file > div { display: flex; flex-direction: column; gap: 6px; min-width: 0; }.release-file strong { font-size: 14px; }.release-file span, .release-file small { overflow-wrap: anywhere; font-size: 12px; color: hsl(var(--muted-foreground)); }.release-file .ant-btn { flex-shrink: 0; }
@media (max-width:500px) { .release-summary { padding: 16px 12px; }.release-file { flex-wrap: wrap; } }
</style>
