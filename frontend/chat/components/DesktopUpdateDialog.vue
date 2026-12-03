<template>
    <div v-if="visible" class="desktop-update-overlay" @click.self="dismiss" @keydown="handleKey">
        <section ref="dialog" class="desktop-update-dialog" role="dialog" aria-modal="true" aria-labelledby="desktop-update-title" aria-describedby="desktop-update-description" tabindex="-1">
            <button class="desktop-update-close" role="button" tabindex="0" :aria-label="$ui('关闭更新提示')" :disabled="installing" @click="dismiss"><UiIcon name="close" /></button>
            <div class="desktop-update-mark" aria-hidden="true">IM</div>
            <h2 id="desktop-update-title">{{ heading }}</h2>
            <p id="desktop-update-description" class="desktop-update-description" role="status">{{ description }}</p>
            <div v-if="state.status === 'available' && state.notes" class="desktop-update-notes" :aria-label="$ui('更新说明')">{{ state.notes }}</div>
            <div v-if="state.status === 'downloading'" class="desktop-update-progress">
                <div class="desktop-update-track" role="progressbar" :aria-label="$ui('更新下载进度')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent"><div class="desktop-update-fill" :style="{ width: percent + '%' }"></div></div>
                <span>{{ percent }}%</span>
            </div>
            <p v-if="error" class="desktop-update-error" role="alert">{{ $ui(error) }}</p>
            <footer class="desktop-update-actions">
                <button v-if="state.status === 'downloading'" class="desktop-update-secondary" role="button" tabindex="0" :disabled="busy" @click="act('cancel')">{{ $ui('取消下载') }}</button>
                <button v-if="!installing" class="desktop-update-secondary" role="button" tabindex="0" @click="dismiss">{{ state.status === 'downloading' ? $ui('后台下载') : ['available', 'downloaded'].includes(state.status) ? $ui('稍后') : $ui('关闭') }}</button>
                <button v-if="primary" class="desktop-update-primary" role="button" tabindex="0" :disabled="busy || installing" @click="act(primary.action)">{{ primary.label }}</button>
            </footer>
        </section>
    </div>
</template>

<script>
import { translateUi } from '@/utils/i18n.js';

import UiIcon from '@/components/UiIcon.vue';

export default {
    components: { UiIcon },
    data() { return { visible: false, state: { status: 'idle', version: '' }, busy: false, localError: '' }; },
    computed: {
        installing() { return this.state.status === 'installing'; },
        percent() { return Math.max(0, Math.min(100, Math.floor(Number(this.state.percent) || 0))); },
        error() { return this.localError || this.state.error || ''; },
        heading() {
            return { checking: translateUi('正在检查更新'), available: translateUi('发现新版本'), downloading: translateUi('正在下载更新'), downloaded: translateUi('更新已准备好'), installing: translateUi('正在重启更新'), current: translateUi('当前已是最新版本'), error: translateUi('更新未完成') }[this.state.status] || translateUi('软件更新');
        },
        description() {
            const version = this.state.availableVersion;
            return { checking: translateUi('当前版本 IM {n0}', { n0: (this.state.version) }), available: translateUi('IM {n0} · 当前版本 {n1}', { n0: (version), n1: (this.state.version) }), downloading: translateUi('下载期间可以继续聊天'), downloaded: translateUi('IM {n0}，重启后生效', { n0: (version) }), installing: translateUi('正在准备安装，请稍候'), current: `IM ${this.state.version}`, error: translateUi('请稍后重试') }[this.state.status] || '';
        },
        primary() {
            return { available: { action: 'download', label: '下载更新' }, downloaded: { action: 'install', label: '重启并更新' }, error: { action: 'check', label: '重新检查' } }[this.state.status];
        }
    },
    mounted() {
        const bridge = window.imDesktop;
        this.stopState = bridge.onUpdateState(state => { this.state = state; this.localError = ''; });
        this.stopShow = bridge.updateUI.onShow(async request => {
            if (!this.visible) this.previousFocus = document.activeElement;
            this.state = request.state; this.localError = ''; this.visible = true;
            await this.$nextTick();
            this.$refs.dialog.focus({ preventScroll: true });
            bridge.updateUI.acknowledge(request.ticket);
        });
        bridge.updateUI.ready().then(state => { this.state = state; }).catch(() => {});
    },
    beforeUnmount() { this.stopState?.(); this.stopShow?.(); },
    methods: {
        dismiss() {
            if (this.installing) return;
            this.visible = false;
            if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
        },
        async act(action) {
            if (this.busy) return;
            this.busy = true; this.localError = '';
            try { await window.imDesktop.updateUI.action(action); }
            catch (error) { this.localError = error.message || '操作未完成，请重试'; }
            finally { this.busy = false; }
        },
        handleKey(event) {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.dismiss(); }
            if (event.key !== 'Tab') return;
            const controls = [...this.$refs.dialog.querySelectorAll('[role="button"]:not([disabled]):not([aria-disabled="true"])')];
            if (!controls.length) { event.preventDefault(); return; }
            const first = controls[0], last = controls.at(-1), current = document.activeElement;
            if (event.shiftKey && (current === first || current === this.$refs.dialog)) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && (current === last || current === this.$refs.dialog)) { event.preventDefault(); first.focus(); }
        }
    }
};
</script>

<style scoped>
.desktop-update-overlay { position: fixed; inset: 30px 0 0; z-index: 1100; display: grid; place-items: center; padding: 24px; background: var(--wx-overlay); -webkit-app-region: no-drag; }
.desktop-update-dialog { position: relative; width: 420px; max-width: 100%; max-height: 100%; overflow-y: auto; padding: 32px; border: 1px solid var(--wx-line); border-radius: 7px; background: var(--wx-card); color: var(--wx-text); box-shadow: 0 8px 36px rgba(0, 0, 0, .18); outline: none; font-family: 'Microsoft YaHei', sans-serif; }
.desktop-update-close { position: absolute; top: 10px; right: 10px; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 4px; color: var(--wx-text-2); --ui-icon-size: 18px; }
.desktop-update-close:hover { background: var(--wx-pressed); }
.desktop-update-mark { display: grid; place-items: center; width: 48px; height: 48px; margin-bottom: 20px; border-radius: 10px; background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); font-size: 21px; font-weight: 600; }
h2 { margin: 0; font-size: 20px; line-height: 1.5; font-weight: 500; }
.desktop-update-description { margin: 8px 0 0; font-size: 13px; line-height: 1.7; color: var(--wx-text-2); }
.desktop-update-notes { margin-top: 20px; max-height: 176px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.85; color: var(--wx-text-2); scrollbar-width: thin; }
.desktop-update-progress { display: flex; align-items: center; gap: 14px; margin-top: 24px; font-size: 12px; color: var(--wx-text-2); }
.desktop-update-track { flex: 1; min-width: 0; height: 5px; overflow: hidden; border-radius: 3px; background: var(--wx-pressed); }
.desktop-update-fill { height: 100%; background: var(--wx-conversation-selected); }
.desktop-update-error { margin-top: 18px; font-size: 12px; line-height: 1.7; color: var(--wx-danger); overflow-wrap: anywhere; }
.desktop-update-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 28px; }
.desktop-update-actions button { height: 34px; min-width: 76px; padding: 0 16px; border-radius: 4px; font-size: 13px; line-height: 34px; }
.desktop-update-secondary { background: var(--wx-input); color: var(--wx-text-2); }
.desktop-update-secondary:hover { background: var(--wx-pressed); }
.desktop-update-primary { background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: 2px; }
</style>
