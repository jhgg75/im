<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Plus, Upload, Promotion, Refresh, CircleClose } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { PureTable } from '@pureadmin/table';
import { administration } from '../api.js';
import { formatDate } from '../format.js';

const rows = ref([]), total = ref(0), page = ref(1), pageSize = ref(10), loading = ref(false), error = ref('');
const creating = ref(false), saving = ref(false), version = ref(''), notes = ref(''), formError = ref('');
const selected = ref(null), busy = ref(''), uploadError = ref(''), installerInput = ref(), blockmapInput = ref();
let listing, uploadController;
const status = row => row.isPublished ? '已发布' : row.wasPublished ? '已撤回' : '草稿';
const canCreate = computed(() => /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version.value) && notes.value.trim().length > 0 && notes.value.trim().length <= 8000);
const columns = [
    { label: '版本', prop: 'version', minWidth: 110 }, { label: '平台', slot: 'platform', width: 130 },
    { label: '状态', slot: 'status', width: 100 }, { label: '更新说明', prop: 'notes', minWidth: 220, showOverflowTooltip: true },
    { label: '发布时间', prop: 'publishedAt', formatter: row => row.publishedAt ? formatDate(row.publishedAt) : '—', minWidth: 170 },
    { label: '操作', slot: 'actions', width: 200, fixed: 'right' }
];
async function load() {
    listing?.abort(); const controller = new AbortController(); listing = controller;
    loading.value = true; error.value = '';
    try { const data = await administration.releases(page.value, pageSize.value, controller.signal); if (!controller.signal.aborted) { rows.value = data.items; total.value = data.totalCount; } }
    catch (failure) { if (!controller.signal.aborted) error.value = failure.message; }
    finally { if (listing === controller) loading.value = false; }
}
async function create() {
    if (saving.value) return;
    if (!canCreate.value) { formError.value = '请填写三段数字版本号和更新说明'; return; }
    saving.value = true; formError.value = '';
    try { selected.value = await administration.createRelease({ version: version.value, notes: notes.value }); creating.value = false; page.value = 1; await load(); }
    catch (failure) { formError.value = failure.message; }
    finally { saving.value = false; }
}
async function upload(kind, event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || !selected.value || busy.value) return;
    const expected = selected.value.installerName + (kind === 'blockmap' ? '.blockmap' : '');
    const limit = (kind === 'installer' ? 300 : 8) * 1024 * 1024;
    if (file.name !== expected || !file.size || file.size > limit) { uploadError.value = `请选择 ${expected}，大小需为 1 B 至 ${kind === 'installer' ? '300' : '8'} MB`; return; }
    busy.value = kind; uploadError.value = ''; const id = selected.value.id; uploadController = new AbortController();
    try { const data = await administration.uploadRelease(id, kind, file, uploadController.signal); if (selected.value?.id === id) selected.value = data; ElMessage.success('上传完成'); await load(); }
    catch (failure) { if (!uploadController.signal.aborted) uploadError.value = failure.message; }
    finally { busy.value = ''; }
}
async function publish(row) {
    if (busy.value) return;
    try { await ElMessageBox.confirm(`发布 ${row.version} 后，Windows 客户端可检查并选择更新。确认发布？`, '发布版本', { confirmButtonText: '发布', cancelButtonText: '取消', type: 'info' }); }
    catch { return; }
    busy.value = row.id;
    try { await administration.publishRelease(row.id); selected.value = null; ElMessage.success('版本已发布'); await load(); }
    catch (failure) { ElMessage.error(failure.message); }
    finally { busy.value = ''; }
}
async function withdraw(row) {
    if (busy.value) return;
    try { await ElMessageBox.confirm(`撤回 ${row.version} 后停止提供此版本的更新文件，已更新的客户端不会自动降级。`, '撤回版本', { confirmButtonText: '撤回', cancelButtonText: '取消', type: 'warning' }); }
    catch { return; }
    busy.value = row.id;
    try { await administration.withdrawRelease(row.id); ElMessage.success('版本已撤回'); await load(); }
    catch (failure) { ElMessage.error(failure.message); }
    finally { busy.value = ''; }
}
function closeUpload(done) { if (!busy.value) { selected.value = null; uploadError.value = ''; done?.(); } }
onMounted(load);
onUnmounted(() => { listing?.abort(); uploadController?.abort(); });
</script>

<template>
    <section class="release-page">
        <div class="release-heading"><div><h1>客户端版本</h1><p>管理 Windows 客户端更新。用户选择下载，并在重启后完成更新。</p></div><el-button type="primary" :icon="Plus" @click="version = ''; notes = ''; formError = ''; creating = true">新建版本</el-button></div>
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
        <div class="release-table">
            <div class="release-toolbar"><span>{{ total }} 个版本</span><el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button></div>
            <PureTable :data="rows" :columns="columns" :loading="loading" border stripe row-key="id" :empty-text="error ? '加载失败，请重试' : '暂无版本，创建后上传安装包并发布'">
                <template #platform>Windows x64</template>
                <template #status="{ row }"><el-tag :type="row.isPublished ? 'success' : row.wasPublished ? 'info' : 'warning'">{{ status(row) }}</el-tag></template>
                <template #actions="{ row }">
                    <el-button v-if="!row.wasPublished" link type="primary" :icon="Upload" :disabled="!!busy" @click="uploadError = ''; selected = row">上传文件</el-button>
                    <el-button v-if="!row.wasPublished" link type="primary" :icon="Promotion" :disabled="!!busy || !row.installerSize || !row.blockmapSize" @click="publish(row)">发布</el-button>
                    <el-button v-if="row.isPublished" link type="danger" :icon="CircleClose" :disabled="!!busy" @click="withdraw(row)">撤回</el-button>
                    <span v-if="row.wasPublished && !row.isPublished">已撤回</span>
                </template>
            </PureTable>
            <el-pagination class="release-pagination" v-model:current-page="page" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50, 100]" layout="total, sizes, prev, pager, next" @current-change="load" @size-change="page = 1; load()" />
        </div>
        <el-dialog v-model="creating" title="新建版本" width="min(520px, calc(100vw - 32px))" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving">
            <el-form label-position="top" @submit.prevent="create">
                <el-form-item label="版本号"><el-input v-model="version" placeholder="例如 1.0.12" maxlength="32" :disabled="saving" /></el-form-item>
                <el-form-item label="更新说明"><el-input v-model="notes" type="textarea" :rows="6" maxlength="8000" show-word-limit :disabled="saving" /></el-form-item>
                <el-alert v-if="formError" :title="formError" type="error" :closable="false" />
            </el-form>
            <template #footer><el-button :disabled="saving" @click="creating = false">取消</el-button><el-button type="primary" :loading="saving" @click="create">创建并上传</el-button></template>
        </el-dialog>
        <el-dialog :model-value="!!selected" :title="'上传 ' + (selected?.version || '') + ' 更新文件'" width="min(560px, calc(100vw - 32px))" :before-close="closeUpload" :close-on-click-modal="false" :show-close="!busy">
            <template v-if="selected">
                <p>请上传同次构建生成的两个文件，上传完成后才能发布。</p>
                <div class="release-file"><span>{{ selected.installerName }}</span><el-button :icon="Upload" :loading="busy === 'installer'" :disabled="!!busy" @click="installerInput.click()">{{ selected.installerSize ? '重新上传' : '上传安装包' }}</el-button></div>
                <div class="release-file"><span>{{ selected.installerName }}.blockmap</span><el-button :icon="Upload" :loading="busy === 'blockmap'" :disabled="!!busy" @click="blockmapInput.click()">{{ selected.blockmapSize ? '重新上传' : '上传分块文件' }}</el-button></div>
                <p class="release-file-state">安装包：{{ selected.installerSize ? (selected.installerSize / 1024 / 1024).toFixed(1) + ' MB' : '未上传' }} · 分块文件：{{ selected.blockmapSize ? '已上传' : '未上传' }}</p>
                <el-alert v-if="uploadError" :title="uploadError" type="error" :closable="false" />
                <input ref="installerInput" type="file" accept=".exe" hidden @change="upload('installer', $event)" />
                <input ref="blockmapInput" type="file" accept=".blockmap" hidden @change="upload('blockmap', $event)" />
            </template>
            <template #footer><el-button :disabled="!!busy" @click="closeUpload()">稍后发布</el-button><el-button type="primary" :disabled="!!busy || !selected?.installerSize || !selected?.blockmapSize" :icon="Promotion" @click="publish(selected)">发布版本</el-button></template>
        </el-dialog>
    </section>
</template>

<style scoped>
.release-page { display: flex; flex-direction: column; gap: 20px; }
.release-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
h1 { margin: 0; font-size: 23px; } p { color: var(--secondary); line-height: 1.6; }
.release-table { padding: 20px; min-width: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.release-toolbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.release-pagination { margin-top: 20px; flex-wrap: wrap; row-gap: 12px; }
.release-file { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--line); }
.release-file span { overflow-wrap: anywhere; min-width: 0; } .release-file .el-button { flex-shrink: 0; }
.release-file-state { font-size: 12px; }
@media (max-width: 600px) { .release-heading { align-items: flex-start; flex-direction: column; } .release-table { padding: 12px; } }
</style>
