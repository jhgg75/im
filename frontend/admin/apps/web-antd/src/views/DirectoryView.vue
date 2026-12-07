<script setup lang="ts">
import { computed, onMounted, onScopeDispose, reactive, ref, watch } from 'vue';
import { App } from 'ant-design-vue';
import { Search, RotateCw, UserRoundPen, LockKeyhole, MessageSquareCode } from '@vben/icons';
import type { Group, User, UserFilters } from '../api';
import { administration } from '../api';
import { errorMessage, formatDate, initial, parseDate } from '../format';
import { usePage } from '../composables/use-page';
import ListPagination from '../components/ListPagination.vue';
import PasswordFields from '../components/PasswordFields.vue';
type Row = Group | User;
const props = defineProps<{ kind: 'groups' | 'users' }>();
const isUsers = computed(() => props.kind === 'users');
const input = ref(''), keyword = ref('');
const draftFilters = reactive<{ online?: 'online' | 'offline'; accountStatus?: UserFilters['accountStatus']; registrationSource?: UserFilters['registrationSource'] }>({});
const appliedFilters = ref<UserFilters>({});
const onlineOptions = [{ label: '全部', value: '' }, { label: '在线', value: 'online' }, { label: '未在线', value: 'offline' }];
const accountStatusOptions = [{ label: '全部', value: '' }, { label: '正常', value: 'normal' }, { label: '临时封禁', value: 'temporary' }, { label: '永久封禁', value: 'permanent' }];
const registrationSourceOptions = [{ label: '全部', value: '' }, { label: '账号密码', value: 'password' }, { label: 'GitHub', value: 'github' }, { label: 'Gitee', value: 'gitee' }];
const hasFilters = computed(() => !!keyword.value || (isUsers.value && Object.keys(appliedFilters.value).length > 0));
const { rows, total, page, pageSize, loading, error, load, search, paginate } = usePage<Row>(
  (query, signal) => props.kind === 'users' ? administration.users(query, signal) : administration.groups(query, signal), () => ({ keyword: keyword.value, ...(isUsers.value ? appliedFilters.value : {}) }),
);
const { message } = App.useApp();
const displayName = (row: Row) => 'username' in row ? row.nickname || row.username : row.title || '未命名群聊';
const userOf = (row: Row): User | undefined => 'username' in row ? row : undefined;
const registrationSourceLabel = (row: Row) => { const source = userOf(row)?.registrationSource; return source ? { github: 'GitHub', gitee: 'Gitee', password: '账号密码' }[source] : '未知'; };
const suspension = (row: Row) => { const u = userOf(row); return u?.permanentlySuspended ? 'permanent' : u?.suspendedUntil && parseDate(u.suspendedUntil).getTime() > Date.now() ? 'temporary' : 'none'; };
const restrictionNow = ref(Date.now());
const groupRestriction = (row: Row) => {
  if ('username' in row || !row.isAdministrativelyRestricted) return 'none';
  if (row.isPermanentlyRestricted) return 'permanent';
  return row.administrativeRestrictionUntil && parseDate(row.administrativeRestrictionUntil).getTime() > restrictionNow.value ? 'temporary' : 'none';
};
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleExpiry() {
  clearTimeout(expiryTimer);
  restrictionNow.value = Date.now();
  const nextExpiry = Math.min(...rows.value.flatMap(row => groupRestriction(row) === 'temporary' && 'administrativeRestrictionUntil' in row ? [parseDate(row.administrativeRestrictionUntil!).getTime()] : []));
  if (Number.isFinite(nextExpiry)) expiryTimer = setTimeout(scheduleExpiry, Math.min(86_400_000, Math.max(50, nextExpiry - restrictionNow.value)));
}
watch(rows, scheduleExpiry);
onScopeDispose(() => clearTimeout(expiryTimer));
const columns = computed(() => [
  { title: isUsers.value ? '用户' : '群聊', key: 'identity', width: 200 },
  ...(isUsers.value ? [
    { title: '注册来源', key: 'registrationSource', width: 105 },
    { title: '账号状态', key: 'status', width: 135 },
    { title: '在线状态', key: 'online', width: 100 },
    { title: '注册时间', dataIndex: 'createdAt', key: 'date', width: 145 },
    { title: '最近登录', dataIndex: 'lastSeenAt', key: 'date', width: 145 },
  ] : [
    { title: '群状态', key: 'groupStatus', width: 145 },
    { title: '群主', dataIndex: 'creator', width: 125 }, { title: '成员数', dataIndex: 'memberCount', width: 75 },
    { title: '创建时间', dataIndex: 'createdAt', key: 'date', width: 145 },
  ]),
  { title: isUsers.value ? '用户 ID' : '群 ID', dataIndex: 'id', key: 'id', width: 150, ellipsis: true },
  { title: '操作', key: 'actions', width: isUsers.value ? 235 : 275, fixed: 'right' as const },
]);
const editing = ref<Row | null>(null), edit = reactive({ name: '' }), editError = ref(''), saving = ref(false);
const resetTarget = ref<User | null>(null), password = reactive({ password: '', confirmation: '' }), passwordError = ref(''), resetting = ref(false);
const suspendedTarget = ref<User | null>(null), state = reactive({ mode: 'temporary', hours: 24, reason: '' }), suspensionError = ref(''), moderating = ref(false);
const groupAction = ref<{ target: Group; operation: 'dissolve' | 'restrict' | 'release' } | null>(null), groupBusy = ref(false), groupError = ref('');
const groupForm = reactive<{ mode: 'temporary' | 'permanent'; hours: number | null; reason: string }>({ mode: 'temporary', hours: 24, reason: '' });
const groupActionTitle = computed(() => groupAction.value?.operation === 'dissolve' ? '解散群聊' : groupAction.value?.operation === 'restrict' ? '封控群聊' : '解封群聊');
const groupConfirmText = computed(() => groupAction.value?.operation === 'dissolve' ? '确认解散' : groupAction.value?.operation === 'restrict' ? '确认封控' : '确认解封');
function openGroupAction(row: Row, operation: 'dissolve' | 'restrict' | 'release') {
  if ('username' in row || groupBusy.value) return;
  const current = groupRestriction(row);
  groupForm.mode = current === 'permanent' ? 'permanent' : 'temporary';
  groupForm.hours = current === 'temporary' && row.administrativeRestrictionUntil
    ? Math.max(1, Math.ceil((parseDate(row.administrativeRestrictionUntil).getTime() - Date.now()) / 3_600_000)) : 24;
  groupForm.reason = current === 'none' ? '' : row.administrativeRestrictionReason || '';
  groupAction.value = { target: row, operation };
  groupError.value = '';
}
async function confirmGroupAction() {
  if (!groupAction.value || groupBusy.value) return;
  const { target, operation } = groupAction.value; groupBusy.value = true; groupError.value = '';
  try {
    const result = operation === 'dissolve' ? await administration.dissolveGroup(target.id) : await administration.restrictGroup(target.id, {
      mode: operation === 'release' ? 'none' : groupForm.mode,
      hours: operation === 'restrict' && groupForm.mode === 'temporary' ? groupForm.hours : null,
      reason: operation === 'restrict' ? groupForm.reason.trim() : null,
    });
    if (!result.success) throw new Error(result.message);
    groupAction.value = null; message.success(result.message); await load();
  } catch (failure) { groupError.value = errorMessage(failure); } finally { groupBusy.value = false; }
}
function query() {
  keyword.value = input.value.trim();
  appliedFilters.value = {
    ...(draftFilters.online ? { isOnline: draftFilters.online === 'online' } : {}),
    ...(draftFilters.accountStatus ? { accountStatus: draftFilters.accountStatus } : {}),
    ...(draftFilters.registrationSource ? { registrationSource: draftFilters.registrationSource } : {}),
  };
  search();
}
function clear() {
  input.value = ''; keyword.value = ''; draftFilters.online = undefined; draftFilters.accountStatus = undefined;
  draftFilters.registrationSource = undefined; appliedFilters.value = {}; search();
}
function openEdit(row: Row) { editing.value = row; edit.name = displayName(row); editError.value = ''; }
function openPassword(row: Row) { const u = userOf(row); if (!u || u.isAdministrator || u.isExternalAccount) return; resetTarget.value = u; password.password = ''; password.confirmation = ''; passwordError.value = ''; }
function closePassword() { if (!resetting.value) { resetTarget.value = null; password.password = ''; password.confirmation = ''; } }
function openSuspension(row: Row) { const u = userOf(row); if (!u || u.isAdministrator) return; suspendedTarget.value = u; state.mode = suspension(row) === 'none' ? 'temporary' : 'none'; state.hours = 24; state.reason = ''; suspensionError.value = ''; }
async function saveName() {
  if (!editing.value || saving.value) return;
  saving.value = true; editError.value = '';
  try { const result = await administration.rename(props.kind, editing.value.id, edit.name.trim()); if (!result.success) throw new Error(result.message); editing.value = null; message.success('名称已更新'); await load(); }
  catch (failure) { editError.value = errorMessage(failure); } finally { saving.value = false; }
}
async function resetPassword() {
  if (!resetTarget.value || resetting.value) return;
  resetting.value = true; passwordError.value = '';
  try {
    const result = await administration.resetPassword(resetTarget.value.id, password.password, password.confirmation);
    if (!result.success) throw new Error(result.message);
    resetTarget.value = null; password.password = ''; password.confirmation = ''; message.success(result.message);
  } catch (failure) { passwordError.value = errorMessage(failure); } finally { resetting.value = false; }
}
async function saveSuspension() {
  if (!suspendedTarget.value || moderating.value) return;
  moderating.value = true; suspensionError.value = '';
  try {
    const result = await administration.suspend(suspendedTarget.value.id, { mode: state.mode, hours: state.mode === 'temporary' ? state.hours : null, reason: state.mode === 'none' ? null : state.reason.trim() });
    if (!result.success) throw new Error(result.message);
    suspendedTarget.value = null; message.success(result.message); await load();
  } catch (failure) { suspensionError.value = errorMessage(failure); } finally { moderating.value = false; }
}
watch(() => props.kind, () => { editing.value = null; closePassword(); suspendedTarget.value = null; groupAction.value = null; clear(); });
let presenceTimer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  presenceTimer = setInterval(() => {
    if (isUsers.value && !document.hidden && !loading.value && !editing.value && !resetTarget.value && !suspendedTarget.value) void load(true);
  }, 15_000);
});
onScopeDispose(() => clearInterval(presenceTimer));
</script>
<template>
  <section class="admin-page">
    <a-alert v-if="error" :message="error" type="error" show-icon class="view-alert" />
    <div class="surface">
      <form class="search-toolbar" @submit.prevent="query">
        <div class="search-field"><label for="directory-keyword">{{ isUsers ? '用户名 / 昵称' : '群聊名称' }}</label><a-input id="directory-keyword" v-model:value="input" class="search-keyword" :placeholder="isUsers ? '搜索用户名或昵称' : '搜索群聊名称'" :maxlength="100" allow-clear /></div>
        <template v-if="isUsers">
          <div class="search-field"><label for="directory-online">在线状态</label><a-select id="directory-online" v-model:value="draftFilters.online" :options="onlineOptions" placeholder="全部" allow-clear /></div>
          <div class="search-field"><label for="directory-account-status">账号状态</label><a-select id="directory-account-status" v-model:value="draftFilters.accountStatus" :options="accountStatusOptions" placeholder="全部" allow-clear /></div>
          <div class="search-field"><label for="directory-registration-source">注册来源</label><a-select id="directory-registration-source" v-model:value="draftFilters.registrationSource" :options="registrationSourceOptions" placeholder="全部" allow-clear /></div>
        </template>
        <a-button type="primary" html-type="submit"><template #icon><Search :size="15" /></template>查询</a-button><a-button @click="clear"><template #icon><RotateCw :size="15" /></template>重置</a-button>
        <div class="toolbar-actions"><a-button :loading="loading" @click="load()"><template #icon><RotateCw :size="15" /></template>刷新</a-button></div>
      </form>
      <div class="table-wrap"><a-table :data-source="rows" :columns="columns" :loading="loading" :pagination="false" row-key="id" :scroll="{ x: isUsers ? 1215 : 1115 }" :locale="{ emptyText: error ? '加载失败，请点击刷新重试' : hasFilters ? '没有匹配的记录' : isUsers ? '暂无用户' : '暂无群聊' }">
        <template #bodyCell="{ column, record, text }">
          <template v-if="column.key === 'identity'"><div class="record"><span class="record-avatar"><template v-if="isUsers">{{ initial(displayName(record)) }}</template><MessageSquareCode v-else :size="18" /></span><span class="record-meta"><strong>{{ displayName(record) }}</strong><small v-if="isUsers">{{ userOf(record)?.username }}</small></span></div></template>
          <template v-else-if="column.key === 'status'"><a-tag :color="suspension(record) === 'none' ? 'success' : 'error'">{{ { none: '正常', temporary: '临时封禁', permanent: '永久封禁' }[suspension(record)] }}</a-tag><a-tag v-if="userOf(record)?.isAdministrator" color="blue">管理员</a-tag><p v-if="suspension(record) === 'temporary'" class="secondary">至 {{ formatDate(userOf(record)?.suspendedUntil) }}</p></template>
          <template v-else-if="column.key === 'online'"><a-tag :color="userOf(record)?.isOnline ? 'success' : 'default'">{{ userOf(record)?.isOnline ? '在线' : '未在线' }}</a-tag></template>
          <template v-else-if="column.key === 'date'">{{ formatDate(text) }}</template>
          <template v-else-if="column.key === 'groupStatus'">
            <a-tag :color="groupRestriction(record) === 'none' ? 'success' : 'error'" :title="groupRestriction(record) === 'none' ? '' : record.administrativeRestrictionReason">{{ { none: '正常', temporary: '临时封控', permanent: '永久封控' }[groupRestriction(record)] }}</a-tag>
            <p v-if="groupRestriction(record) === 'temporary'" class="secondary">至 {{ formatDate(record.administrativeRestrictionUntil) }}</p>
          </template>
          <template v-else-if="column.key === 'registrationSource'"><a-tag>{{ registrationSourceLabel(record) }}</a-tag></template>
          <template v-else-if="column.key === 'id'"><a-typography-text :copyable="{ text: record.id, tooltips: ['复制 ID', '已复制'] }" :ellipsis="true" :content="record.id" /></template>
          <template v-else-if="column.key === 'actions'"><div class="row-actions"><a-button type="link" @click="openEdit(record)"><template #icon><UserRoundPen :size="14" /></template>修改{{ isUsers ? '昵称' : '群名' }}</a-button><template v-if="isUsers && !userOf(record)?.isAdministrator"><a-button v-if="!userOf(record)?.isExternalAccount" type="link" @click="openPassword(record)"><template #icon><LockKeyhole :size="14" /></template>重置密码</a-button><a-button type="link" :danger="suspension(record) === 'none'" @click="openSuspension(record)">{{ suspension(record) === 'none' ? '封禁' : '管理封禁' }}</a-button></template>
            <template v-if="!isUsers">
              <a-button type="link" :danger="groupRestriction(record) === 'none'" :disabled="groupBusy" @click="openGroupAction(record, 'restrict')">{{ groupRestriction(record) === 'none' ? '封控' : '调整封控' }}</a-button>
              <a-button v-if="groupRestriction(record) !== 'none'" type="link" :disabled="groupBusy" @click="openGroupAction(record, 'release')">解封</a-button>
              <a-button type="link" danger :disabled="groupBusy" @click="openGroupAction(record, 'dissolve')">解散群聊</a-button>
            </template>
          </div></template>
        </template>
      </a-table></div>
      <ListPagination :page="page" :page-size="pageSize" :total="total" :loading="loading" @change="paginate" />
    </div>
    <a-modal :open="!!groupAction" :title="groupActionTitle" :footer="null" :mask-closable="!groupBusy" :closable="!groupBusy" :keyboard="!groupBusy" destroy-on-close @cancel="groupAction = null">
      <template v-if="groupAction"><div class="dialog-target"><span class="record-meta"><strong>{{ groupAction.target.title || '未命名群聊' }}</strong><small>{{ groupAction.target.id }} · {{ groupAction.target.memberCount }} 位成员</small></span></div>
        <a-alert :type="groupAction.operation === 'release' ? 'info' : 'warning'" show-icon class="view-alert" :message="groupAction.operation === 'dissolve' ? '解散后群成员无法继续使用该群，所有成员（包括群主）会收到“该群已被系统管理员解散”的通知。' : groupAction.operation === 'restrict' ? '封控后所有成员（包括群主）暂停发送消息，群聊和历史记录保留。' : '解封后恢复发送消息，群主原先设置的禁言规则继续生效。'" />
        <a-form :model="groupForm" layout="vertical" @finish="confirmGroupAction">
          <template v-if="groupAction.operation === 'restrict'">
            <a-form-item label="封控等级">
              <a-select v-model:value="groupForm.mode" aria-label="封控等级" :disabled="groupBusy" :options="[{ label: '临时封控', value: 'temporary' }, { label: '永久封控', value: 'permanent' }]" />
            </a-form-item>
            <a-form-item v-if="groupForm.mode === 'temporary'" label="封控时长（小时）" name="hours" :rules="[{ required: true, type: 'integer', min: 1, max: 8760, message: '请输入 1 至 8760 的整数' }]">
              <a-input-number v-model:value="groupForm.hours" aria-label="封控时长（小时）" :min="1" :max="8760" :precision="0" :disabled="groupBusy" style="width:100%" />
              <template #extra>从保存时开始计时，到期自动解封。</template>
            </a-form-item>
            <a-form-item label="封控原因（选填）"><a-textarea v-model:value="groupForm.reason" :maxlength="200" :rows="3" :disabled="groupBusy" /></a-form-item>
          </template>
          <a-alert v-if="groupError" :message="groupError" type="error" show-icon class="dialog-error" />
          <a-space><a-button :disabled="groupBusy" @click="groupAction = null">取消</a-button><a-button type="primary" :danger="groupAction.operation !== 'release'" :loading="groupBusy" html-type="submit">{{ groupConfirmText }}</a-button></a-space>
        </a-form>
      </template>
    </a-modal>
    <a-modal :open="!!editing" :title="isUsers ? '修改昵称' : '修改群名'" :footer="null" :mask-closable="!saving" :closable="!saving" :keyboard="!saving" destroy-on-close @cancel="editing = null">
      <a-form v-if="editing" :model="edit" layout="vertical" @finish="saveName"><a-form-item :label="isUsers ? '昵称' : '群名称'" name="name" :rules="[{ required: true, whitespace: true, message: '请输入名称' }, { max: isUsers ? 100 : 200, message: '名称过长' }]"><a-input v-model:value="edit.name" :maxlength="isUsers ? 100 : 200" :disabled="saving" /></a-form-item><a-alert v-if="editError" :message="editError" type="error" class="dialog-error" /><a-space><a-button :disabled="saving" @click="editing = null">取消</a-button><a-button type="primary" html-type="submit" :loading="saving">保存</a-button></a-space></a-form>
    </a-modal>
    <a-modal :open="!!resetTarget" title="重置用户密码" :footer="null" :mask-closable="!resetting" :closable="!resetting" :keyboard="!resetting" destroy-on-close @cancel="closePassword">
      <template v-if="resetTarget"><div class="dialog-target"><span class="record-avatar">{{ initial(displayName(resetTarget)) }}</span><span class="record-meta"><strong>{{ displayName(resetTarget) }}</strong><small>{{ resetTarget.username }}</small></span></div>
      <a-alert message="重置后，用户的 PC 和移动设备会立即退出登录。请通过可信渠道告知用户新密码。" type="warning" show-icon class="view-alert" />
      <a-form :model="password" layout="vertical" @finish="resetPassword"><PasswordFields v-model:password="password.password" v-model:confirmation="password.confirmation" :disabled="resetting" /><a-alert v-if="passwordError" :message="passwordError" type="error" show-icon class="dialog-error" /><a-space><a-button :disabled="resetting" @click="closePassword">取消</a-button><a-button type="primary" html-type="submit" :loading="resetting">确认重置密码</a-button></a-space></a-form></template>
    </a-modal>
    <a-modal :open="!!suspendedTarget" title="管理账号状态" :footer="null" :mask-closable="!moderating" :closable="!moderating" :keyboard="!moderating" destroy-on-close @cancel="suspendedTarget = null">
      <template v-if="suspendedTarget"><div class="dialog-target"><span class="record-meta"><strong>{{ displayName(suspendedTarget) }}</strong><small>{{ suspendedTarget.username }}</small></span></div><a-form :model="state" layout="vertical" @finish="saveSuspension">
        <a-form-item label="账号状态"><a-select v-model:value="state.mode" :disabled="moderating" :options="[{ label: '临时封禁', value: 'temporary' }, { label: '永久封禁', value: 'permanent' }, { label: '解除封禁', value: 'none' }]" /></a-form-item>
        <a-form-item v-if="state.mode === 'temporary'" label="封禁时长（小时）" name="hours" :rules="[{ required: true, type: 'integer', min: 1, max: 8760, message: '请输入 1 至 8760 的整数' }]"><a-input-number v-model:value="state.hours" :min="1" :max="8760" :precision="0" :disabled="moderating" style="width:100%" /></a-form-item>
        <a-form-item v-if="state.mode !== 'none'" label="封禁原因（选填）"><a-textarea v-model:value="state.reason" :maxlength="200" :rows="3" :disabled="moderating" /></a-form-item>
        <p class="dialog-note">封禁生效后，该账号的所有聊天设备会立即退出，并暂停登录。</p><a-alert v-if="suspensionError" :message="suspensionError" type="error" class="dialog-error" /><a-space><a-button :disabled="moderating" @click="suspendedTarget = null">取消</a-button><a-button type="primary" :danger="state.mode !== 'none'" html-type="submit" :loading="moderating">{{ state.mode === 'none' ? '确认解封' : '确认封禁' }}</a-button></a-space>
      </a-form></template>
    </a-modal>
  </section>
</template>
