<script setup lang="ts">
import { computed, onMounted, onScopeDispose, reactive, ref } from 'vue';
import { App } from 'ant-design-vue';
import { Check, RotateCw } from '@vben/icons';
import { administration } from '../api';
import type { ChatRetentionConfiguration, ChatRetentionSettings } from '../api';
import { errorMessage, formatDate } from '../format';

const { message, modal } = App.useApp();
const record = ref<ChatRetentionSettings>();
const form = reactive<ChatRetentionConfiguration>({ enabled: true, retentionDays: 3, batchSize: 200, batchDelayMilliseconds: 500, revision: '' });
const loading = ref(false), saving = ref(false), error = ref('');
let pending: AbortController | undefined;
const status = computed(() => record.value?.isRunning ? '运行中' : !record.value?.enabled ? '已停用' : record.value?.lastError ? '等待重试' : '等待执行');
function apply(value: ChatRetentionSettings) {
  record.value = value;
  Object.assign(form, { enabled: value.enabled, retentionDays: value.retentionDays, batchSize: value.batchSize, batchDelayMilliseconds: value.batchDelayMilliseconds, revision: value.revision });
}
async function load() {
  if (saving.value) return;
  pending?.abort(); const current = new AbortController(); pending = current; loading.value = true; error.value = '';
  try { const value = await administration.chatRetention(current.signal); if (!current.signal.aborted) apply(value); }
  catch (failure) { if (!current.signal.aborted) error.value = errorMessage(failure); }
  finally { if (pending === current) loading.value = false; }
}
async function save() {
  if (saving.value || loading.value) return;
  saving.value = true; error.value = '';
  try { apply(await administration.configureChatRetention({ ...form })); message.success('任务配置已保存'); }
  catch (failure) { error.value = errorMessage(failure); }
  finally { saving.value = false; }
}
function submit() {
  if (saving.value) return;
  if (form.enabled && (!record.value?.enabled || form.retentionDays < (record.value?.retentionDays ?? 3))) {
    modal.confirm({ title: '确认调整聊天记录保留规则？', content: `私聊和群聊中超过 ${form.retentionDays} 天的消息将在清理时永久删除，已删除的消息不会因延长保留天数而恢复。`, okText: '确认保存', cancelText: '取消', onOk: save });
  } else void save();
}
onMounted(load);
onScopeDispose(() => pending?.abort());
</script>

<template>
  <section class="admin-page">
    <div class="task-toolbar"><a-button :loading="loading" @click="load"><template #icon><RotateCw :size="15" /></template>刷新</a-button></div>
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <a-skeleton v-if="loading && !record" active :paragraph="{ rows: 8 }" />
    <div v-else-if="record" class="surface retention-card">
      <header class="retention-heading"><div><h2>聊天记录自动清理</h2><p class="secondary">北京时间每天 00:00 开始，覆盖私聊和群聊</p></div><a-tag :color="record.isRunning ? 'processing' : record.enabled ? 'success' : 'default'">{{ status }}</a-tag></header>
      <div class="retention-columns">
        <a-form :model="form" layout="vertical" class="retention-form" @finish="submit">
          <a-form-item label="启用任务"><a-switch v-model:checked="form.enabled" :disabled="saving" checked-children="开" un-checked-children="关" /></a-form-item>
          <a-form-item label="消息保留天数" name="retentionDays" :rules="[{ required: true, type: 'integer', min: 1, max: 3650, message: '请输入 1–3650 的整数' }]" extra="保留最近指定天数的消息；调整后无需重启服务。">
            <a-input-number v-model:value="form.retentionDays" :min="1" :max="3650" :precision="0" :disabled="saving" aria-label="消息保留天数" addon-after="天" />
          </a-form-item>
          <a-form-item label="每批清理条数" name="batchSize" :rules="[{ required: true, type: 'integer', min: 10, max: 1000, message: '请输入 10–1000 的整数' }]" extra="每批独立提交，避免长时间占用数据库。">
            <a-input-number v-model:value="form.batchSize" :min="10" :max="1000" :precision="0" :disabled="saving" aria-label="每批清理条数" addon-after="条" />
          </a-form-item>
          <a-form-item label="批次间隔" name="batchDelayMilliseconds" :rules="[{ required: true, type: 'integer', min: 100, max: 10000, message: '请输入 100–10000 的整数' }]">
            <a-input-number v-model:value="form.batchDelayMilliseconds" :min="100" :max="10000" :precision="0" :step="100" :disabled="saving" aria-label="批次间隔" addon-after="毫秒" />
          </a-form-item>
          <p class="dialog-note">停用后会在当前批次完成后停止。好友关系、群成员与最近消息继续保留。</p>
          <a-button type="primary" html-type="submit" :loading="saving" :disabled="loading"><template #icon><Check :size="15" /></template>保存配置</a-button>
        </a-form>
        <div class="retention-results">
          <h3>执行情况</h3>
          <a-descriptions :column="1" size="small">
            <a-descriptions-item label="下次执行">{{ record.enabled ? formatDate(record.nextRunAtUtc) : '任务已停用' }}</a-descriptions-item>
            <a-descriptions-item label="上次开始">{{ formatDate(record.lastStartedAtUtc) }}</a-descriptions-item>
            <a-descriptions-item label="上次完成">{{ formatDate(record.lastFinishedAtUtc) }}</a-descriptions-item>
            <a-descriptions-item label="已清理消息">{{ record.deletedMessageCount }} 条</a-descriptions-item>
            <a-descriptions-item label="已完成批次">{{ record.completedBatchCount }} 批</a-descriptions-item>
            <a-descriptions-item label="已清理至">{{ formatDate(record.purgedBeforeUtc) }}</a-descriptions-item>
          </a-descriptions>
          <a-alert v-if="record.lastError" :message="record.lastError" type="error" show-icon />
          <p class="dialog-note">清理后，在线设备同步移除过期记录及缓存；离线设备恢复连接时先校验清理边界。</p>
        </div>
      </div>
    </div>
    <a-empty v-else description="任务配置尚未加载，请点击刷新重试" />
  </section>
</template>

<style scoped>
.retention-card { padding: 24px; }
.task-toolbar { display: flex; justify-content: flex-end; margin-bottom: 12px; }
.retention-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 24px; }
.retention-heading h2 { font-size: 16px; font-weight: 600; margin: 0 0 6px; }
.retention-columns { display: grid; grid-template-columns: minmax(260px, 1fr) minmax(240px, 1fr); gap: 36px; }
.retention-form .ant-input-number-group-wrapper { width: 100%; max-width: 340px; }
.retention-results { border-left: 1px solid hsl(var(--border)); padding-left: 32px; }
.retention-results h3 { margin: 0 0 20px; font-size: 14px; font-weight: 600; }
@media (max-width: 900px) {
  .retention-card { padding: 18px; }
  .retention-columns { grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .retention-results { border-left: 0; border-top: 1px solid hsl(var(--border)); padding: 24px 0 0; }
}
</style>
