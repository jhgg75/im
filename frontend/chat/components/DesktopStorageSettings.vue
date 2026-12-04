<template>
    <view class="storage-settings">
        <text class="storage-heading">{{ $ui('存储') }}</text>
        <view class="storage-row"><view><text>{{ $ui('存储空间') }}</text><text v-if="settings" class="storage-description">{{ formatBytes(settings.bytes) }} / {{ formatBytes(settings.maxBytes) }}</text></view><button class="storage-button" role="button" tabindex="0" :disabled="busy" @tap="openManager">{{ $ui('管理') }}</button></view>
        <view class="storage-row"><view class="storage-location"><text>{{ $ui('存储位置') }}</text><button v-if="settings" class="storage-path" role="button" tabindex="0" :title="settings.directory" :disabled="busy" @tap="openDirectory">{{ settings.directory }}</button><LoadingSkeleton v-else-if="loading" variant="inline" :rows="1" :label="$ui('正在读取存储设置')" /></view><button class="storage-button" role="button" tabindex="0" :disabled="busy || !settings" @tap="changeDirectory">{{ moving ? $ui('迁移中…') : $ui('更改') }}</button></view>
        <view class="storage-row storage-auto-row"><view class="storage-auto-label"><text>{{ $ui('自动下载小于') }}</text><input v-model="limitDraft" class="storage-limit" type="number" :aria-label="$ui('自动下载文件大小上限（MB）')" :disabled="busy || !settings" @blur="saveLimit" @confirm="saveLimit" /><text>{{ $ui('MB 的文件') }}</text></view><button class="storage-switch" role="switch" tabindex="0" :aria-label="$ui('自动下载文件')" :aria-checked="!!settings?.autoDownload" :class="{ enabled: settings?.autoDownload }" :disabled="busy || !settings" @tap="saveAutoDownload"><view></view></button></view>
        <text v-if="moving" class="storage-description" role="status">{{ $ui('正在迁移缓存，请稍候…') }}</text>
        <text v-if="error || settings?.notice" class="storage-error" role="alert">{{ $ui(error || settings.notice) }}</text>
        <button v-if="error && !settings && !busy" class="storage-retry" @tap="load">{{ $ui('重新加载') }}</button>
        <!-- #ifdef H5 -->
        <Teleport to="body">
        <!-- #endif -->
        <view v-if="managerOpen" class="storage-overlay" :class="appThemeClass" @tap.self="closeManager">
            <view class="storage-dialog" role="dialog" aria-modal="true" :aria-label="$ui('存储空间管理')" tabindex="-1" @tap.stop>
                <view class="storage-dialog-heading"><text>{{ $ui('存储空间管理') }}</text><button class="storage-close" role="button" tabindex="0" :disabled="busy" :aria-label="$ui('关闭存储管理')" @tap="closeManager"><UiIcon name="close" /></button></view>
                <LoadingSkeleton v-if="loading" variant="profile" :rows="1" :label="$ui('正在计算存储空间')" />
                <template v-else-if="settings">
                    <text class="storage-total">{{ formatBytes(settings.bytes) }}</text><text class="storage-description">{{ $ui('当前账号的本地缓存') }}</text>
                    <view class="storage-meter" aria-hidden="true"><view :style="{ width: Math.min(100, settings.bytes / settings.maxBytes * 100) + '%' }"></view></view>
                    <view v-for="category in categories" :key="category.key" class="storage-category"><text>{{ $ui(category.label) }}</text><text>{{ formatBytes(settings.categories?.[category.key]?.bytes || 0) }}</text></view>
                    <text class="storage-description storage-retention">{{ $ui('缓存按账号和日期保存，90天未使用或达到容量上限时自动清理。') }}</text>
                </template>
                <text v-if="error" class="storage-error" role="alert">{{ $ui(error) }}</text>
                <view class="storage-actions"><button class="storage-button" role="button" tabindex="0" :disabled="busy" @tap="openDirectory">{{ $ui('打开目录') }}</button><button class="storage-button storage-clear" role="button" tabindex="0" :disabled="busy || !settings?.bytes" @tap="clearCache">{{ clearing ? $ui('清理中...') : $ui('清理缓存') }}</button></view>
            </view>
        </view>
        <!-- #ifdef H5 -->
        </Teleport>
        <!-- #endif -->
    </view>
</template>
<script>
import UiIcon from './UiIcon.vue';
import { readDesktopStorage, configureDesktopStorage, chooseDesktopStorageDirectory, openDesktopStorageDirectory, clearLocalChatCache } from '@/utils/desktopCache.js';
import { showModal } from '@/utils/request.js';
export default {
    components: { UiIcon },
    emits: ['busy-change'],
    data() { return { settings: null, limitDraft: '20', error: '', loading: false, saving: false, moving: false, clearing: false, managerOpen: false,
        categories: [{ key: 'messages', label: '消息记录' }, { key: 'images', label: '图片' }, { key: 'files', label: '文件' }] }; },
    computed: { busy() { return this.saving || this.moving || this.clearing; } },
    watch: { busy(value) { this.$emit('busy-change', value); } },
    mounted() {
        this.load();
        // #ifdef H5
        this.keyHandler = event => {
            if (!this.managerOpen) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeManager(); }
            else if (event.key === 'Tab') {
                const root = document.querySelector('.storage-dialog');
                const controls = [...root.querySelectorAll('button:not([disabled]), uni-button:not([disabled])')];
                const first = controls[0], last = controls.at(-1);
                if (!root.contains(document.activeElement) || document.activeElement === root) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
                else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            } else if (['Enter', ' '].includes(event.key)) {
                const button = event.target.closest?.('button, uni-button');
                if (button) { event.preventDefault(); if (!button.hasAttribute('disabled')) button.click(); }
            }
        };
        document.addEventListener('keydown', this.keyHandler, true);
        // #endif
    },
    beforeUnmount() {
        this.disposed = true; this.$emit('busy-change', false);
        // #ifdef H5
        document.removeEventListener('keydown', this.keyHandler, true);
        // #endif
    },
    methods: {
        formatBytes(bytes = 0) { if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB'; if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB'; if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB'; return bytes + ' B'; },
        async load() {
            this.loading = true; this.error = '';
            try { const settings = await readDesktopStorage(); if (!this.disposed) { this.settings = settings; this.limitDraft = String(settings.autoDownloadMB); } }
            catch (error) { if (!this.disposed) this.error = error.message || '读取存储设置失败'; }
            finally { if (!this.disposed) this.loading = false; }
        },
        async saveAutoDownload() { if (this.busy || !this.settings) return; await this.save({ autoDownload: !this.settings.autoDownload, autoDownloadMB: this.settings.autoDownloadMB }); },
        async saveLimit(event) {
            if (this.busy || !this.settings) return;
            const raw = event?.detail?.value ?? event?.target?.value ?? this.limitDraft;
            this.limitDraft = String(raw);
            const value = Number(raw);
            if (!Number.isInteger(value) || value < 1 || value > 100) { this.error = '自动下载大小须为 1 至 100 MB 的整数'; return; }
            if (value !== this.settings.autoDownloadMB) await this.save({ autoDownload: this.settings.autoDownload, autoDownloadMB: value });
            else this.error = '';
        },
        async save(value) {
            this.saving = true; this.error = '';
            try { const settings = await configureDesktopStorage(value); if (!this.disposed) { this.settings = { ...this.settings, ...settings }; this.limitDraft = String(settings.autoDownloadMB); } }
            catch (error) { if (!this.disposed) { this.error = error.message || '保存存储设置失败'; this.limitDraft = String(this.settings.autoDownloadMB); } }
            finally { if (!this.disposed) this.saving = false; }
        },
        async changeDirectory() {
            if (this.busy) return;
            this.moving = true; this.error = '';
            try { const settings = await chooseDesktopStorageDirectory(); if (!this.disposed && !settings.canceled) { this.settings = settings; this.limitDraft = String(settings.autoDownloadMB); } }
            catch (error) { if (!this.disposed) this.error = error.message || '缓存迁移失败，原目录已保留'; }
            finally { if (!this.disposed) this.moving = false; }
        },
        async openDirectory() { try { await openDesktopStorageDirectory(); } catch (error) { this.error = error.message || '无法打开缓存目录'; } },
        openManager() { this.returnFocus = document.activeElement; this.managerOpen = true; this.load(); this.$nextTick(() => document.querySelector('.storage-dialog')?.focus({ preventScroll: true })); },
        closeManager() { if (!this.busy) { this.managerOpen = false; this.$nextTick(() => this.returnFocus?.isConnected && this.returnFocus.focus({ preventScroll: true })); } },
        clearCache() {
            if (this.busy) return;
            showModal({ title: '清理本地缓存', content: '只清理此设备上的缓存，服务器聊天记录和收藏会保留。', success: async ({ confirm }) => {
                if (!confirm || this.disposed) return;
                this.clearing = true; this.error = '';
                try { await clearLocalChatCache(); await this.load(); }
                catch (error) { if (!this.disposed) this.error = error.message || '清理失败，请重试'; }
                finally { if (!this.disposed) this.clearing = false; }
            } });
        }
    }
};
</script>
<style scoped>
.storage-heading { display: block; margin-top: 32px; padding-bottom: 12px; border-bottom: 1px solid var(--wx-line-soft); }
.storage-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 58px; border-bottom: 1px solid var(--wx-line-soft); font-size: 14px; }
.storage-button { margin: 0; padding: 0 13px; min-height: 28px; border: 0; border-radius: 4px; background: var(--wx-input); color: var(--wx-text); font-size: 13px; line-height: 28px; white-space: nowrap; }
.storage-button:hover { background: var(--wx-pressed); }
.storage-button[disabled], .storage-switch[disabled] { opacity: .5; }
.storage-location { flex: 1; min-width: 0; padding: 8px 0; }
.storage-path { display: block; max-width: 100%; margin: 3px 0 0; padding: 0; overflow: hidden; color: var(--wx-link); text-overflow: ellipsis; white-space: nowrap; text-align: left; line-height: 1.4; font-size: 12px; background: transparent; }
.storage-auto-label { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.storage-limit { width: 36px; min-height: 22px; padding: 0 3px; border: 1px solid var(--wx-line); border-radius: 3px; color: var(--wx-text); font-size: 14px; text-align: center; box-sizing: border-box; }
.storage-switch { display: flex; align-items: center; flex: 0 0 32px; width: 32px; height: 18px; min-height: 0; margin: 0; padding: 2px; border: 0; border-radius: 12px; background: var(--wx-text-3); box-sizing: border-box; }
.storage-switch.enabled { background: var(--wx-brand); }
.storage-switch view { width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .15s ease; }
.storage-switch.enabled view { transform: translateX(14px); }
.storage-description { display: block; margin-top: 5px; color: var(--wx-text-3); font-size: 12px; line-height: 1.6; }
.storage-error { display: block; margin-top: 8px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.storage-retry { margin: 4px 0; padding: 0; color: var(--wx-link); font-size: 12px; background: transparent; }
.storage-overlay { position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 20px; color: var(--wx-text); background: var(--wx-overlay); }
.storage-dialog { width: 410px; max-width: 100%; max-height: calc(100dvh - 70px); overflow-y: auto; padding: 22px; border: 1px solid var(--wx-line); border-radius: 8px; outline: none; box-sizing: border-box; background: var(--wx-card); box-shadow: 0 8px 32px rgba(0,0,0,.2); }
.storage-dialog-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px; font-size: 16px; }
.storage-close { display: grid; place-items: center; width: 26px; height: 26px; margin: 0; padding: 0; --ui-icon-size: 15px; }
.storage-total { display: block; font-size: 30px; line-height: 1.2; }
.storage-meter { height: 6px; margin: 16px 0; overflow: hidden; border-radius: 3px; background: var(--wx-input); }
.storage-meter view { height: 100%; min-width: 0; background: var(--wx-brand); }
.storage-category { display: flex; align-items: center; justify-content: space-between; padding: 10px 0; font-size: 14px; border-bottom: 1px solid var(--wx-line-soft); }
.storage-retention { margin-top: 14px; }
.storage-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }
.storage-clear { background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
@media (prefers-reduced-motion: reduce) { .storage-switch view { transition: none; } }
</style>
