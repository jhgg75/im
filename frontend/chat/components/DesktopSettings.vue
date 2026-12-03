<template>
    <view class="desktop-settings" @keydown="handleKey">
        <view class="settings-navigation" role="tablist" aria-label="设置分类" aria-orientation="vertical">
            <button v-for="tab in tabs" :id="`settings-tab-${tab.id}`" :key="tab.id" class="settings-tab" :class="{ selected: activeTab === tab.id }" role="tab" tabindex="0" :aria-selected="activeTab === tab.id" :aria-controls="`settings-page-${tab.id}`" @tap="selectTab(tab.id)">
                <UiIcon :name="tab.icon" /><text>{{ tab.label }}</text>
            </button>
        </view>
        <view :id="`settings-page-${activeTab}`" class="settings-page" role="tabpanel" :aria-labelledby="`settings-tab-${activeTab}`">
            <view v-if="activeTab === 'account'" class="settings-page-inner">
                <text class="settings-section-title">账号</text>
                <LoadingSkeleton v-if="profileLoading && !profile.username" variant="profile" :rows="1" label="正在加载账号资料" />
                <view v-else class="settings-account-row">
                    <button class="settings-avatar-button" role="button" tabindex="0" aria-label="点击头像更换" title="更换头像" :disabled="busy || profileLoading" @tap="chooseAvatar">
                        <image v-if="profile.avatar" class="settings-avatar" :src="profile.avatar" mode="aspectFill" />
                        <text v-else class="settings-avatar-placeholder">{{ (profile.nickname || profile.username || '?').slice(0, 1) }}</text>
                    </button>
                    <view class="settings-account-name"><text>{{ profile.nickname || profile.username }}</text><CopyableAccount :account="profile.username || ''" label="" /></view>
                    <button class="settings-small-button rail-logout" role="button" tabindex="0" :disabled="busy || loggingOut" @tap="$emit('logout')">{{ loggingOut ? '退出中…' : '退出登录' }}</button>
                </view>
                <view v-if="profileError" class="settings-error" role="alert">{{ profileError }}<button class="settings-text-button" role="button" tabindex="0" @tap="loadCurrentProfile">重新加载</button></view>
                <view class="settings-row"><text>个人资料</text><button class="settings-small-button" role="button" tabindex="0" :disabled="busy || profileLoading" @tap="editingProfile ? cancelEdit() : beginEdit()">{{ editingProfile ? '取消编辑' : '编辑资料' }}</button></view>
                <view v-if="editingProfile" class="settings-profile-form">
                    <view class="settings-field settings-avatar-field"><text>头像</text><image v-if="profile.avatar" class="settings-edit-avatar" :src="profile.avatar" mode="aspectFill" /><text v-else class="settings-edit-avatar settings-avatar-placeholder">{{ (profile.nickname || profile.username || '?').slice(0, 1) }}</text><button class="settings-small-button settings-change-avatar" role="button" tabindex="0" :disabled="busy" @tap="chooseAvatar"><UiIcon name="image" /><text>{{ avatarUploading ? '上传中…' : '更换头像' }}</text></button></view>
                    <label class="settings-field"><text>昵称</text><input v-model="form.nickname" aria-label="昵称" maxlength="64" :disabled="busy" /></label>
                    <label class="settings-field"><text>邮箱</text><input v-model="form.email" aria-label="邮箱" maxlength="100" :disabled="busy" /></label>
                    <label class="settings-field settings-location-field"><text>国家或地区</text><input v-model="form.country" aria-label="国家或地区" placeholder="例如：中国" maxlength="64" :disabled="busy" /></label>
                    <label class="settings-field settings-location-field"><text>所在地区</text><input v-model="form.region" aria-label="所在地区" placeholder="例如：浙江 杭州" maxlength="100" :disabled="busy" /></label>
                    <text v-if="formError" class="settings-error" role="alert">{{ formError }}</text>
                    <button class="settings-small-button settings-save" role="button" tabindex="0" :disabled="busy" @tap="saveProfile"><UiIcon name="check" /><text>{{ profileSaving ? '保存中…' : '保存' }}</text></button>
                </view>
                <template v-else>
                    <view class="settings-row"><text>邮箱</text><text class="settings-value">{{ profile.email || '未设置' }}</text></view>
                    <view v-if="profile.phoneNumber" class="settings-row"><text>手机号</text><text class="settings-value">{{ profile.phoneNumber }}</text></view>
                    <view class="settings-row"><text>国家或地区</text><text class="settings-value">{{ profile.country || '未设置' }}</text></view>
                    <view class="settings-row"><text>所在地区</text><text class="settings-value">{{ profile.region || '未设置' }}</text></view>
                </template>
                <text v-if="avatarUploading" class="settings-status" role="status">头像上传中…</text>
                <text v-else-if="savedMessage" class="settings-status" role="status">{{ savedMessage }}</text>
                <text class="settings-section-title settings-section-gap">登录与聊天记录</text>
                <view class="settings-row"><text>当前登录设备</text><text class="settings-value">电脑端</text></view>
                <view class="settings-row"><text>聊天记录</text><text class="settings-value">随账号同步</text></view>
            </view>
            <view v-else-if="activeTab === 'general'" class="settings-page-inner">
                <text class="settings-section-title">界面与显示</text>
                <view class="settings-row"><text>外观</text><select class="settings-select" aria-label="外观" :value="themePreference" @change="changeAppearance($event.target.value)"><option value="light">浅色模式</option><option value="dark">深色模式</option><option value="system">跟随系统</option></select></view>
                <view class="settings-row settings-font-row"><text>聊天字体大小</text><view class="settings-font-control"><slider class="settings-font-slider" aria-label="聊天字体大小" :value="fontSize" :min="12" :max="20" :step="1" active-color="#15ac70" background-color="#dfe1e3" :block-size="16" @changing="changeFontSize" @change="changeFontSize" /><view class="settings-slider-labels"><text>小</text><text>{{ fontSize }} px</text><text>大</text></view></view></view>
                <text class="settings-font-preview" :style="{ fontSize: fontSize + 'px' }">你好，欢迎使用 IM。</text>
                <text class="settings-section-title settings-section-gap">聊天</text>
                <view class="settings-row"><text>发送消息</text><select class="settings-select" aria-label="发送消息快捷键" :value="sendShortcut" @change="changeSendShortcut($event.target.value)"><option value="enter">Enter 发送</option><option value="modifier-enter">Ctrl / ⌘ + Enter 发送</option></select></view>
                <text class="settings-description settings-shortcut-hint">{{ sendShortcut === 'enter' ? 'Shift + Enter 换行' : 'Enter 换行' }}</text>
                <template v-if="cacheSupported"><view class="settings-row"><view><text>本地聊天缓存</text><text class="settings-description">按账号和日期加密保存，最多300 MB，90天未使用自动清理。</text></view><button class="settings-small-button" :disabled="clearingCache" @tap="clearCache">{{ clearingCache ? '清理中...' : '清理缓存' }}</button></view><text v-if="cacheMessage" class="settings-description" role="status">{{ cacheMessage }}</text></template>
            </view>
            <view v-else class="settings-page-inner settings-about">
                <view class="settings-row"><view><text>版本信息</text><text class="settings-description rail-update-version">{{ updateState.version ? 'IM ' + updateState.version : 'IM Web' }}</text></view><button v-if="updateSupported" class="settings-small-button rail-check-update" role="button" tabindex="0" :disabled="updateChecking || ['checking', 'downloading', 'installing'].includes(updateState.status)" @tap="$emit('check-updates')"><UiIcon name="refresh" /><text>{{ updateState.status === 'downloaded' ? '重启并更新' : '检查更新' }}</text></button></view>
                <text v-if="updateState.status === 'checking'" class="settings-description rail-update-status" role="status">正在检查更新…</text>
                <text v-else-if="updateState.status === 'downloading'" class="settings-description rail-update-status" role="status">正在下载 {{ updateState.percent || 0 }}%</text>
                <text v-else-if="updateState.status === 'current'" class="settings-description rail-update-status" role="status">当前已是最新可用版本</text>
                <text v-else-if="updateState.status === 'error'" class="settings-error" role="alert">{{ updateState.error }}</text>
                <text v-if="updateSupported && !integratedUpdatesSupported" class="settings-description rail-legacy-update-hint">当前客户端使用旧版更新窗口，完成本次升级后将使用 IM 内置更新提示。</text>
                <view class="settings-row"><text>使用帮助</text><button class="settings-small-button" role="button" tabindex="0" :aria-expanded="showHelp" @tap="showHelp = !showHelp">{{ showHelp ? '收起帮助' : '查看帮助' }}</button></view>
                <view v-if="showHelp" class="settings-help"><text>在通讯录中搜索并添加好友，也可发起群聊。</text><text>文件可拖入聊天区，确认后发送；粘贴图片后点击发送。</text><text>电脑端和移动端可同时登录，同类设备的新登录会替换旧登录。</text><text>关闭电脑客户端会收起到托盘，在托盘菜单中可退出程序。</text></view>
                <view class="settings-about-footer"><button class="settings-text-button" role="button" tabindex="0" @tap="$emit('feedback')">意见反馈</button><text>IM 即时通讯</text></view>
            </view>
        </view>
    </view>
</template>

<script>
import UiIcon from '@/components/UiIcon.vue';
import CopyableAccount from '@/components/CopyableAccount.vue';
import { userApi } from '@/utils/api.js';
import { setUserInfo } from '@/utils/request.js';
import { emailValidationError } from '@/utils/registrationValidation.js';
import { appearancePreference, setAppearanceMode } from '@/utils/theme.js';
import { desktopFontSize, desktopSendShortcut, setDesktopFontSize, setDesktopSendShortcut } from '@/utils/desktopPreferences.js';
import { clearLocalChatCache } from '@/utils/desktopCache.js';
import { chooseImage } from '@/utils/mediaPicker.js';

export default {
    components: { UiIcon, CopyableAccount },
    props: {
        profile: { type: Object, required: true },
        updateState: { type: Object, required: true },
        updateSupported: Boolean,
        updateChecking: Boolean,
        loggingOut: Boolean
    },
    emits: ['logout', 'check-updates', 'feedback', 'busy-change'],
    data() {
        return {
            tabs: [{ id: 'account', label: '账号设置', icon: 'person' }, { id: 'general', label: '通用', icon: 'settings' }, { id: 'about', label: '关于 IM', icon: 'info' }],
            activeTab: 'account', editingProfile: false, form: { nickname: '', email: '', country: '', region: '' }, formError: '', clearingCache: false, cacheMessage: '',
            profileLoading: false, profileSaving: false, avatarUploading: false, profileError: '', savedMessage: '', showHelp: false
        };
    },
    computed: {
        busy() { return this.profileSaving || this.avatarUploading; },
        themePreference() { return appearancePreference.value; },
        fontSize() { return desktopFontSize.value; },
        sendShortcut() { return desktopSendShortcut.value; },
        integratedUpdatesSupported() { return typeof window !== 'undefined' && typeof window.imDesktop?.updateUI?.ready === 'function'; },
        cacheSupported() { return typeof window !== 'undefined' && !!window.imDesktop?.chatCache; }
    },
    watch: { busy(value) { this.$emit('busy-change', value); } },
    mounted() { this.loadCurrentProfile(); },
    beforeUnmount() { this.disposed = true; this.avatarPicker?.cancel?.(); this.$emit('busy-change', false); },
    methods: {
        clearCache() {
            if (this.clearingCache) return;
            uni.showModal({ title: '清理本地缓存', content: '只清理此设备上的缓存，服务器聊天记录和收藏会保留。', success: async ({ confirm }) => {
                if (!confirm) return;
                this.clearingCache = true; this.cacheMessage = '';
                try { await clearLocalChatCache(); this.cacheMessage = '本地缓存已清理'; }
                catch (error) { this.cacheMessage = error.message || '清理失败，请重试'; }
                finally { this.clearingCache = false; }
            } });
        },
        changeAppearance: setAppearanceMode,
        changeSendShortcut: setDesktopSendShortcut,
        changeFontSize(event) { setDesktopFontSize(event.detail.value); },
        selectTab(id) { if (!this.busy && !this.loggingOut) this.activeTab = id; },
        async loadCurrentProfile() {
            if (this.profileLoading) return;
            this.profileLoading = true;
            this.profileError = '';
            try {
                const profile = await userApi.getCurrent();
                if (!this.disposed) setUserInfo(profile);
            } catch (error) {
                if (!this.disposed) this.profileError = error.message || '账号资料加载失败';
            } finally { this.profileLoading = false; }
        },
        beginEdit() {
            this.form = { nickname: this.profile.nickname || this.profile.username, email: this.profile.email || '', country: this.profile.country || '', region: this.profile.region || '' };
            this.formError = '';
            this.savedMessage = '';
            this.editingProfile = true;
        },
        cancelEdit() { if (!this.busy) this.editingProfile = false; },
        validateEmail() {
            this.formError = emailValidationError(this.form.email);
            if (this.profile.email && !this.form.email.trim()) this.formError = '请填写邮箱地址';
            return !this.formError;
        },
        async saveProfile() {
            if (this.busy || !this.validateEmail()) return;
            const nickname = this.form.nickname.trim();
            if (!nickname) { this.formError = '请输入昵称'; return; }
            this.profileSaving = true;
            try {
                const profile = await userApi.updateProfile({ nickname, email: this.form.email.trim(), country: this.form.country.trim(), region: this.form.region.trim() });
                if (this.disposed) return;
                setUserInfo(profile);
                this.editingProfile = false;
                this.savedMessage = '资料已保存';
            } catch (error) { if (!this.disposed) this.formError = error.message || '资料保存失败'; }
            finally { this.profileSaving = false; }
        },
        chooseAvatar() {
            if (this.busy) return;
            this.avatarPicker = chooseImage({ count: 1, sizeType: ['compressed'], sourceType: ['album'], success: async result => {
                try {
                    const file = result.tempFilePaths?.[0];
                    if (file && !this.disposed) await this.uploadAvatar(file);
                } finally { result.release?.(); }
            }, fail: error => { if (!this.disposed && !error.errMsg?.includes('cancel')) this.profileError = error.errMsg || '选择头像失败'; } });
        },
        async uploadAvatar(file) {
            if (this.busy) return;
            this.avatarUploading = true;
            this.profileError = '';
            try {
                const profile = await userApi.uploadAvatar(file);
                if (!this.disposed) { setUserInfo(profile); this.savedMessage = '头像已更新'; }
            } catch (error) { if (!this.disposed) this.profileError = error.message || '头像上传失败'; }
            finally { this.avatarUploading = false; }
        },
        handleKey(event) {
            const button = event.target?.closest?.('[role="button"], [role="tab"]');
            if (button && ['Enter', ' '].includes(event.key) && !button.hasAttribute('disabled')) {
                event.preventDefault();
                event.stopPropagation();
                button.click();
            }
        }
    }
};
</script>

<style scoped>
.desktop-settings { display: grid; grid-template-columns: 160px minmax(0, 1fr); height: 100%; min-height: 0; }
.settings-navigation { background: var(--settings-sidebar); padding-top: 4px; }
.settings-tab { display: flex; align-items: center; width: 100%; height: 40px; gap: 10px; padding: 0 18px; border-radius: 0; font-size: 14px; color: var(--wx-text); line-height: 1.4; text-align: left; --ui-icon-size: 18px; }
.settings-tab.selected { background: var(--wx-conversation-selected); color: #fff; }
.settings-tab.selected :deep(.ui-icon) { filter: brightness(0) invert(1); }
.settings-tab:hover:not(.selected) { background: var(--wx-pressed); }
.settings-page { min-width: 0; min-height: 0; overflow-y: auto; background: var(--settings-surface); }
.settings-page-inner { min-height: 100%; padding: 14px 40px 24px; box-sizing: border-box; font-size: 14px; }
.settings-section-title { display: block; padding-bottom: 12px; border-bottom: 1px solid var(--wx-line-soft); }
.settings-section-gap { margin-top: 40px; }
.settings-account-row { display: flex; align-items: center; gap: 10px; padding: 14px 0; border-bottom: 1px solid var(--wx-line-soft); }
.settings-avatar-button { display: block; flex: 0 0 36px; width: 36px; height: 36px; overflow: hidden; padding: 0; border-radius: 6px; line-height: 0; }
.settings-avatar { display: block; width: 100%; height: 100%; }
.settings-avatar-placeholder { width: 100%; height: 100%; display: grid; place-items: center; background: var(--wx-accent-muted); color: var(--wx-brand-deep); }
.settings-account-name { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 3px; }
.settings-description { display: block; margin-top: 3px; color: var(--wx-text-3); font-size: 12px; line-height: 1.5; }
.settings-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; min-height: 60px; padding: 12px 0; border-bottom: 1px solid var(--wx-line-soft); box-sizing: border-box; }
.settings-value { color: var(--wx-text-2); font-size: 13px; overflow-wrap: anywhere; text-align: right; }
.settings-small-button { display: flex; align-items: center; justify-content: center; flex: 0 0 auto; gap: 5px; min-width: 72px; min-height: 26px; padding: 4px 12px; border-radius: 6px; background: var(--wx-dim-button); color: var(--wx-text); font-size: 12px; line-height: 1.5; --ui-icon-size: 13px; }
.settings-small-button:hover { background: var(--wx-pressed); }
.settings-small-button.rail-logout { background: var(--wx-badge); color: #fff; }
.settings-small-button.rail-logout:hover { background: #d92d28; }
button[disabled] { opacity: .5; cursor: default; }
button:focus-visible, select:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 2px; }
.settings-text-button { display: inline; padding: 0; color: var(--wx-link); font-size: 12px; line-height: 1.5; }
.settings-profile-form { padding: 14px 0; border-bottom: 1px solid var(--wx-line-soft); }
.settings-field { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; font-size: 13px; }
.settings-field > text { flex: 0 0 30px; }
.settings-location-field > text { flex-basis: 70px; }
.settings-field > input { flex: 1; min-width: 0; height: 32px; padding: 0 9px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); }
.settings-avatar-field { align-items: center; }
.settings-edit-avatar { flex: 0 0 48px; width: 48px; height: 48px; border-radius: 6px; overflow: hidden; }
.settings-change-avatar { margin: 0 0 0 auto; }
.settings-save { margin-left: auto; background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
.settings-save:hover { background: var(--wx-conversation-selected); }
.settings-error { display: block; margin: 9px 0; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
.settings-error button { margin-left: 10px; }
.settings-status { display: block; margin-top: 10px; color: var(--wx-brand-deep); font-size: 12px; }
.settings-select { max-width: 65%; padding: 3px 7px; border: 1px solid var(--wx-line); border-radius: 6px; background: var(--settings-surface); color: var(--wx-text); font: inherit; font-size: 12px; }
.settings-font-control { width: 190px; max-width: 60%; }
.settings-font-slider { margin: 3px 6px 0; }
.settings-slider-labels { display: flex; justify-content: space-between; color: var(--wx-text-3); font-size: 11px; }
.settings-font-preview { display: block; margin: 15px 0; line-height: 1.6; }
.settings-shortcut-hint { margin-top: 10px; }
.settings-about { display: flex; flex-direction: column; }
.settings-about > .settings-row:first-child { padding-top: 0; }
.settings-about-footer { display: flex; flex-direction: column; align-items: center; gap: 12px; margin-top: auto; padding-top: 35px; color: var(--wx-text-3); font-size: 11px; }
.settings-help { display: flex; flex-direction: column; gap: 12px; margin-top: 18px; color: var(--wx-text-2); font-size: 13px; line-height: 1.7; }
@media (max-width: 1000px) { .settings-page-inner { padding-right: 24px; padding-left: 24px; } }
</style>
