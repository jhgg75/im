<template>
    <view class="announcement-area" :class="{ 'desktop-announcements': desktop }">
        <slot :showIcon="announcements.length > 0 && !banner" :unread="unreadCount" :open="openList" />
        <view v-if="banner" class="announcement-banner" @mouseenter="hovering = true" @mouseleave="hovering = false"
            @focusin="focused = true" @focusout="focused = false">
            <button class="announcement-preview" role="button" tabindex="0" :aria-label="$ui('查看公告') + ' ' + banner.title" @click="openNotice(banner)">
                <UiIcon name="bell" /><text class="announcement-label">{{ $ui('公告') }}</text>
                <text :key="banner.revision" class="announcement-title">{{ banner.title }}</text>
            </button>
            <button class="announcement-icon-button" role="button" tabindex="0" :aria-label="$ui('收起公告')" @click="collapseBanner"><UiIcon name="close" /></button>
        </view>

        <view v-if="panelOpen" class="announcement-overlay" @click.self="closePanel" @keydown.esc.stop.prevent="closePanel">
            <view class="announcement-panel" role="dialog" aria-modal="true" :aria-label="$ui('系统公告')">
                <view class="announcement-panel-header">
                    <button v-if="selected" class="announcement-icon-button" role="button" tabindex="0" :aria-label="$ui('返回')" @click="selectedKey = ''"><UiIcon name="chevron-left" /></button>
                    <text class="announcement-panel-heading">{{ $ui('系统公告') }}</text>
                    <button ref="closeButton" class="announcement-icon-button" role="button" tabindex="0" :aria-label="$ui('关闭')" @click="closePanel"><UiIcon name="close" /></button>
                </view>
                <view class="announcement-panel-scroll" :key="selectedKey || 'list'">
                    <view v-if="selected" class="announcement-detail">
                        <text class="announcement-detail-title">{{ selected.title }}</text>
                        <text class="announcement-time">{{ formatDate(selected.publishedAt) }}</text>
                        <text class="announcement-body" selectable>{{ selected.content }}</text>
                    </view>
                    <button v-for="notice in selected ? [] : announcements" :key="notice.id" class="announcement-row" role="button" tabindex="0" @click="openNotice(notice)">
                        <view class="announcement-row-copy">
                            <text class="announcement-row-title">{{ notice.title }}</text>
                            <text class="announcement-time">{{ formatDate(notice.publishedAt) }}</text>
                        </view>
                        <view v-if="!isRead(notice)" class="announcement-dot" :aria-label="$ui('未读')" />
                    </button>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import UiIcon from '@/components/UiIcon.vue';
import { systemAnnouncementApi } from '@/utils/api.js';
import { getBaseUrl, getToken } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
import { parseAppDate } from '@/utils/time.js';

const noticeKey = notice => `${notice.id}:${notice.revision}`;
const DISPLAY_MS = 5000;
const ROUNDS = 3;

export default {
    components: { UiIcon },
    props: {
        owner: { type: String, default: '' },
        active: { type: Boolean, default: false },
        desktop: { type: Boolean, default: false }
    },
    data() {
        return {
            announcements: [], read: [], dismissed: [], storageKey: '',
            panelOpen: false, selectedKey: '', bannerStep: 0, timer: null,
            hovering: false, focused: false, foreground: true,
            requestEpoch: 0, loading: false, needsRefresh: false, loadedAt: 0
        };
    },
    computed: {
        unreadCount() { return this.announcements.filter(notice => !this.isRead(notice)).length; },
        bannerNotices() {
            return this.announcements.filter(notice => !this.isRead(notice) && !this.dismissed.includes(noticeKey(notice)));
        },
        bannerSignature() { return this.bannerNotices.map(noticeKey).join('|'); },
        banner() {
            return this.bannerNotices.length ? this.bannerNotices[this.bannerStep % this.bannerNotices.length] : null;
        },
        selected() { return this.announcements.find(notice => noticeKey(notice) === this.selectedKey); },
        running() { return this.active && this.foreground && !this.panelOpen && !this.hovering && !this.focused; }
    },
    watch: {
        owner: { immediate: true, handler() { this.reset(); this.refresh(); } },
        active(value) {
            if (value) this.refresh();
            else this.closePanel(false);
        },
        bannerSignature() {
            this.bannerStep = 0;
            this.schedule();
        },
        running() { this.schedule(); }
    },
    mounted() {
        signalr.on('SystemAnnouncementsChanged', this.invalidate);
        signalr.on('Reconnected', this.invalidate);
        uni.$on('chat-session-invalidated', this.reset);
        // #ifdef H5
        document.addEventListener('visibilitychange', this.syncForeground);
        this.syncForeground();
        // #endif
    },
    beforeUnmount() {
        this.requestEpoch += 1;
        clearTimeout(this.timer);
        signalr.off('SystemAnnouncementsChanged', this.invalidate);
        signalr.off('Reconnected', this.invalidate);
        uni.$off('chat-session-invalidated', this.reset);
        // #ifdef H5
        document.removeEventListener('visibilitychange', this.syncForeground);
        // #endif
    },
    methods: {
        reset() {
            this.requestEpoch += 1;
            this.loading = false;
            this.needsRefresh = false;
            this.loadedAt = 0;
            this.announcements = [];
            this.closePanel(false);
            const accountId = this.owner.split(':')[0];
            this.storageKey = accountId && getToken() ? `im-announcements:${getBaseUrl()}:${accountId}` : '';
            const saved = this.storageKey ? uni.getStorageSync(this.storageKey) : null;
            this.read = Array.isArray(saved?.read) ? saved.read : [];
            this.dismissed = Array.isArray(saved?.dismissed) ? saved.dismissed : [];
        },
        invalidate() {
            this.needsRefresh = true;
            this.refresh();
        },
        async refresh() {
            if (!this.active || !this.foreground || !this.storageKey || !getToken() || this.loading) return;
            if (!this.needsRefresh && Date.now() - this.loadedAt < 15_000) return;
            const epoch = this.requestEpoch;
            this.needsRefresh = false;
            this.loading = true;
            try {
                const notices = await systemAnnouncementApi.list();
                if (epoch !== this.requestEpoch || !getToken()) return;
                this.announcements = Array.isArray(notices) ? notices : [];
                this.loadedAt = Date.now();
                const keys = new Set(this.announcements.map(noticeKey));
                this.read = this.read.filter(key => keys.has(key));
                this.dismissed = this.dismissed.filter(key => keys.has(key));
                if (!this.selected) this.selectedKey = '';
                if (!this.announcements.length) this.closePanel(false);
            } catch {
                // Keep the last successful list while the connection is unavailable.
            } finally {
                if (epoch === this.requestEpoch) {
                    this.loading = false;
                    if (this.needsRefresh) this.refresh();
                }
            }
        },
        syncForeground() {
            // #ifdef H5
            this.foreground = !document.hidden;
            if (this.foreground) this.refresh();
            // #endif
        },
        schedule() {
            clearTimeout(this.timer);
            if (!this.running || !this.banner) return;
            this.timer = setTimeout(() => {
                this.bannerStep += 1;
                if (this.bannerStep >= this.bannerNotices.length * ROUNDS) this.collapseBanner();
                else this.schedule();
            }, DISPLAY_MS);
        },
        isRead(notice) { return this.read.includes(noticeKey(notice)); },
        persist() {
            if (this.storageKey) uni.setStorageSync(this.storageKey, { read: this.read, dismissed: this.dismissed });
        },
        collapseBanner() {
            this.dismissed = [...new Set([...this.dismissed, ...this.bannerNotices.map(noticeKey)])];
            this.hovering = false;
            this.focused = false;
            this.persist();
        },
        openList() {
            this.selectedKey = '';
            this.showPanel();
        },
        openNotice(notice) {
            if (!this.panelOpen) this.collapseBanner();
            this.selectedKey = noticeKey(notice);
            if (!this.isRead(notice)) {
                this.read = [...this.read, this.selectedKey];
                this.persist();
            }
            this.showPanel();
        },
        showPanel() {
            if (this.panelOpen) return;
            this.panelOpen = true;
            // #ifdef H5
            this.returnFocus = document.activeElement;
            this.$nextTick(() => (this.$refs.closeButton?.$el || this.$refs.closeButton)?.focus?.());
            // #endif
        },
        closePanel(restoreFocus = true) {
            this.panelOpen = false;
            this.selectedKey = '';
            // #ifdef H5
            if (restoreFocus) {
                const target = this.returnFocus?.isConnected ? this.returnFocus : this.$el?.querySelector('.announcement-toolbar-button');
                target?.focus?.();
            }
            // #endif
            this.returnFocus = null;
        },
        formatDate(value) { return parseAppDate(value)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) || ''; }
    }
};
</script>

<style scoped lang="scss">
.announcement-area { flex: 0 0 auto; min-width: 0; }
.announcement-banner {
    display: flex; align-items: center; min-width: 0; min-height: 36px; margin: 0 16px 8px;
    padding: 0 3px 0 8px; border: 1px solid var(--wx-line-soft); border-radius: 8px;
    background: var(--wx-card-muted); color: var(--wx-text); overflow: hidden;
}
.desktop-announcements .announcement-banner { margin: 0 10px 6px; }
.announcement-preview, .announcement-icon-button, .announcement-row {
    margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; color: inherit;
    line-height: normal; text-align: left;
}
.announcement-preview::after, .announcement-icon-button::after, .announcement-row::after { border: 0; }
.announcement-preview { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; min-height: 34px; font-size: 13px; }
.announcement-preview .ui-icon, .announcement-icon-button { --ui-icon-size: 15px; }
.announcement-label { flex: none; font-size: 12px; color: var(--wx-text-2); }
.announcement-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; animation: announcement-slide .18s ease-out; }
@keyframes announcement-slide { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) { .announcement-title { animation: none; } }
.announcement-icon-button { width: 32px; height: 32px; display: grid; place-items: center; flex: none; border-radius: 6px; }
.announcement-icon-button:hover, .announcement-row:hover { background: var(--wx-pressed); }
.announcement-preview:focus-visible, .announcement-icon-button:focus-visible, .announcement-row:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
.announcement-overlay { position: fixed; inset: 0; z-index: 1100; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, .28); }
.announcement-panel { width: 100%; max-width: 440px; min-width: 0; background: var(--wx-card); color: var(--wx-text); border: 1px solid var(--wx-line); border-radius: 12px; box-shadow: 0 12px 36px rgba(0, 0, 0, .18); overflow: hidden; }
.announcement-panel-header { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 0 12px; border-bottom: 1px solid var(--wx-line-soft); }
.announcement-panel-heading { flex: 1; padding-left: 4px; font-size: 15px; font-weight: 600; }
.announcement-panel-scroll { max-height: min(58vh, 440px); overflow-y: auto; overscroll-behavior: contain; }
.announcement-row { display: flex; align-items: flex-start; gap: 10px; width: 100%; min-height: 58px; padding: 11px 16px; }
.announcement-row + .announcement-row { border-top: 1px solid var(--wx-line-soft); }
.announcement-row-copy { flex: 1; min-width: 0; }
.announcement-row-title, .announcement-detail-title { display: block; color: var(--wx-text); font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.announcement-dot { flex: none; width: 7px; height: 7px; margin-top: 6px; border-radius: 50%; background: var(--wx-unread, #f35a50); }
.announcement-time { display: block; margin-top: 4px; color: var(--wx-text-3); font-size: 11px; }
.announcement-detail { padding: 16px; }
.announcement-body { display: block; margin-top: 12px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.6; }
</style>
