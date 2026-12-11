<template>
    <view class="publish-options">
        <button class="publish-option" role="button" tabindex="0" :disabled="disabled || Number(modelValue.visibility) === 1" :aria-disabled="disabled || Number(modelValue.visibility) === 1" :aria-expanded="picker === 'mentions'" @tap.stop="openPicker('mentions')" @keydown.enter.prevent="openPicker('mentions')" @keydown.space.prevent="openPicker('mentions')">
            <UiIcon name="at-sign" /><text class="publish-option-label">{{ $ui('提醒谁看') }}</text>
            <text class="publish-option-value">{{ Number(modelValue.visibility) === 1 ? $ui('仅自己可见时不可提醒') : modelValue.mentionUsers.length ? $ui('{n0} 位好友', { n0: (modelValue.mentionUsers.length) }) : $ui('选择好友') }}</text><UiIcon name="chevron-left" class="publish-option-chevron" />
        </button>
        <button class="publish-option" role="button" tabindex="0" :disabled="disabled" :aria-disabled="disabled" :aria-expanded="picker === 'audience'" @tap.stop="openPicker('audience')" @keydown.enter.prevent="openPicker('audience')" @keydown.space.prevent="openPicker('audience')">
            <UiIcon name="person" /><text class="publish-option-label">{{ $ui('谁可以看') }}</text><text class="publish-option-value">{{ audienceSummary }}</text><UiIcon name="chevron-left" class="publish-option-chevron" />
        </button>
        <text v-if="notice" class="audience-notice" role="status">{{ $ui(notice) }}</text>
        <!-- #ifdef H5 -->
        <Teleport to="body">
        <!-- #endif -->
        <view v-if="picker" class="audience-overlay" :class="appThemeClass" @tap.self="closePicker">
            <view ref="pickerDialog" class="audience-dialog" role="dialog" aria-modal="true" tabindex="-1" :aria-label="picker === 'audience' ? $ui('谁可以看') : $ui('提醒谁看')" @tap.stop>
                <view class="audience-heading"><text>{{ picker === 'audience' ? $ui('谁可以看') : $ui('提醒谁看') }}</text><button tabindex="0" :aria-label="$ui('关闭选择')" @tap="closePicker"><UiIcon name="close" /></button></view>
                <view v-if="picker === 'audience'" class="audience-modes" role="radiogroup" :aria-label="$ui('可见范围')">
                    <button tabindex="0" v-for="mode in modes" :key="mode.value" class="audience-mode" role="radio" :aria-checked="draftVisibility === mode.value" @tap="draftVisibility = mode.value">
                        <view class="audience-radio" :class="{ checked: draftVisibility === mode.value }"></view><view><text>{{ $ui(mode.title) }}</text><text class="audience-description">{{ $ui(mode.description) }}</text></view>
                    </button>
                </view>
                <template v-if="needsPeople">
                    <view class="audience-search"><UiIcon name="search" /><input v-model="keyword" maxlength="64" :aria-label="$ui('搜索好友')" :placeholder="$ui('搜索好友')" /></view>
                    <view class="audience-selection-head"><text>{{ $ui('已选 {n0} / {n1} 人', { n0: (chosen.length), n1: (limit) }) }}</text><button tabindex="0" v-if="chosen.length" @tap="chosen = []">{{ $ui('清空') }}</button></view>
                    <view v-if="chosen.length" class="audience-selected">
                        <button tabindex="0" v-for="person in chosen" :key="person.userId" :aria-label="$ui('移除 {n0}', { n0: (personName(person)) })" @tap="togglePerson(person)"><text>{{ personName(person) }}</text><UiIcon name="close" /></button>
                    </view>
                    <scroll-view class="audience-contacts" scroll-y>
                        <LoadingSkeleton v-if="loading && !people.length" :rows="4" dense :label="$ui('正在加载好友')" />
                        <view v-else-if="loadError && !people.length" class="audience-state" role="alert"><text>{{ $ui(loadError) }}</text><button tabindex="0" @tap="loadPeople(true)">{{ $ui('重新加载') }}</button></view>
                        <text v-else-if="!visiblePeople.length" class="audience-state">{{ keyword ? $ui('没有匹配的好友') : $ui('暂无可选择的好友') }}</text>
                        <button tabindex="0" v-for="person in visiblePeople" :key="person.userId" class="audience-person" role="checkbox" :aria-checked="isChosen(person.userId)" :disabled="!isChosen(person.userId) && chosen.length >= limit" @tap="togglePerson(person)">
                            <view class="audience-checkbox" :class="{ checked: isChosen(person.userId) }"><text v-if="isChosen(person.userId)">✓</text></view>
                            <view class="audience-avatar"><image v-if="person.avatar" :src="person.avatar" mode="aspectFill" /><text v-else>{{ avatarInitial(personName(person)) }}</text></view><text class="audience-person-name">{{ personName(person) }}</text>
                        </button>
                        <view v-if="people.length" class="audience-pagination"><LoadingSkeleton v-if="loading" variant="inline" :rows="1" :label="$ui('正在加载更多好友')" /><button tabindex="0" v-else-if="loadError || hasMore" @tap="loadPeople(false)">{{ loadError ? $ui('加载失败，点击重试') : $ui('加载更多') }}</button></view>
                    </scroll-view>
                    <text class="audience-description audience-help">{{ picker === 'mentions' ? $ui('只显示有权查看这条动态的好友，最多提醒20人。') : $ui('只对本条动态生效，不会修改好友关系。') }}</text>
                </template>
                <text v-if="draftVisibility === 1 && modelValue.mentionUsers.length && picker === 'audience'" class="audience-help">{{ $ui('设为仅自己后，会清空提醒对象。') }}</text>
                <text v-if="error" class="audience-error" role="alert">{{ $ui(error) }}</text>
                <view class="audience-actions"><button tabindex="0" class="audience-confirm" :disabled="needsPeople && (loading && !people.length || !!loadError && !people.length || picker === 'audience' && !chosen.length)" @tap="confirm">{{ $ui('完成') }}</button><button tabindex="0" class="audience-cancel" @tap="closePicker">{{ $ui('取消') }}</button></view>
            </view>
        </view>
        <!-- #ifdef H5 -->
        </Teleport>
        <!-- #endif -->
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import UiIcon from '@/components/UiIcon.vue';
import { momentApi } from '@/utils/api.js';
import { momentAudienceModes, momentAudienceLabel, canViewMomentDraft } from '@/utils/momentAudience.js';

export default {
    components: { UiIcon },
    props: { modelValue: { type: Object, required: true }, disabled: Boolean },
    emits: ['update:modelValue'],
    data() { return { modes: momentAudienceModes, picker: '', draftVisibility: 0, chosen: [], keyword: '', people: [], loading: false, loadError: '', error: '', notice: '', page: 0, hasMore: false, revision: 0, searchTimer: null, disposed: false }; },
    computed: {
        audienceSummary() { const label = translateUi(momentAudienceLabel(this.modelValue.visibility)); return [2, 3].includes(Number(this.modelValue.visibility)) ? `${label} (${this.modelValue.audienceUsers.length})` : label; },
        needsPeople() { return this.picker === 'mentions' || [2, 3].includes(this.draftVisibility); },
        limit() { return this.picker === 'mentions' ? 20 : 500; },
        visiblePeople() { return this.picker === 'mentions' ? this.people.filter(person => canViewMomentDraft(this.modelValue, person.userId)) : this.people; }
    },
    watch: {
        keyword() { clearTimeout(this.searchTimer); this.revision++; this.people = []; this.loading = true; this.searchTimer = setTimeout(() => this.loadPeople(true), 220); },
        needsPeople(value) { if (value && this.picker && !this.people.length && !this.loading) this.loadPeople(true); }
    },
    mounted() {
        // #ifdef H5
        this.modalKeyListener = event => this.handleModalKey(event);
        document.addEventListener('keydown', this.modalKeyListener, true);
        // #endif
    },
    beforeUnmount() {
        this.disposed = true; this.closePicker();
        // #ifdef H5
        document.removeEventListener('keydown', this.modalKeyListener, true);
        // #endif
    },
    methods: {
        avatarInitial,
        personName(person) { return person.alias || person.nickname || person.username || translateUi('好友'); },
        isChosen(id) { return this.chosen.some(person => person.userId === id); },
        openPicker(kind) {
            if (this.disabled || kind === 'mentions' && Number(this.modelValue.visibility) === 1) return;
            this.closePicker(); this.notice = ''; this.error = ''; this.keyword = ''; this.people = []; this.page = 0; this.hasMore = false; this.loadError = '';
            // #ifdef H5
            this.returnFocus = document.activeElement;
            // #endif
            this.draftVisibility = Number(this.modelValue.visibility);
            this.chosen = [...(kind === 'audience' ? this.modelValue.audienceUsers : this.modelValue.mentionUsers)];
            this.picker = kind;
            if (this.needsPeople) this.loadPeople(true);
            // #ifdef H5
            this.$nextTick(() => document.querySelector('.audience-overlay .audience-dialog')?.focus({ preventScroll: true }));
            // #endif
        },
        closePicker() {
            const wasOpen = !!this.picker;
            this.revision++; clearTimeout(this.searchTimer); this.searchTimer = null; this.picker = ''; this.loading = false;
            // #ifdef H5
            if (wasOpen && !this.disposed) this.$nextTick(() => { if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true }); });
            // #endif
        },
        async loadPeople(reset) {
            const revision = ++this.revision, page = reset ? 1 : this.page + 1;
            this.loading = true; this.loadError = '';
            if (reset) this.people = [];
            try {
                const result = await momentApi.getPublishContacts(this.keyword.trim(), page, 50);
                if (this.disposed || revision !== this.revision || !this.picker) return;
                this.people = [...new Map([...this.people, ...result.items].map(person => [person.userId, person])).values()];
                this.page = page; this.hasMore = result.hasMore;
            } catch (error) { if (!this.disposed && revision === this.revision && this.picker) this.loadError = error.message || '好友加载失败'; }
            finally { if (revision === this.revision) this.loading = false; }
        },
        togglePerson(person) {
            this.error = '';
            if (this.isChosen(person.userId)) this.chosen = this.chosen.filter(item => item.userId !== person.userId);
            else if (this.chosen.length < this.limit) this.chosen = [...this.chosen, person];
        },
        confirm() {
            if (!this.picker) return;
            if (this.needsPeople && (this.loading && !this.people.length || this.loadError && !this.people.length)) return;
            if (this.picker === 'audience') {
                if ([2, 3].includes(this.draftVisibility) && !this.chosen.length) { this.error = '请至少选择一位好友'; return; }
                const next = { ...this.modelValue, visibility: this.draftVisibility, audienceUsers: [2, 3].includes(this.draftVisibility) ? [...this.chosen] : [] };
                next.mentionUsers = next.mentionUsers.filter(person => canViewMomentDraft(next, person.userId));
                if (next.mentionUsers.length < this.modelValue.mentionUsers.length) this.notice = '已移除不可见的提醒对象';
                this.$emit('update:modelValue', next);
            } else this.$emit('update:modelValue', { ...this.modelValue, mentionUsers: [...this.chosen] });
            this.closePicker();
        },
        trapTab(event) {
            // #ifdef H5
            const root = document.querySelector('.audience-overlay .audience-dialog');
            const controls = [...(root?.querySelectorAll('button:not([disabled]), uni-button:not([disabled]), input') || [])];
            const first = controls[0], last = controls.at(-1);
            if (!root?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
            else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            // #endif
        },
        activateButton(event) {
            // #ifdef H5
            const button = event.target.closest?.('button, uni-button');
            if (button && ['Enter', ' '].includes(event.key)) {
                event.preventDefault();
                if (!button.hasAttribute('disabled') && button.getAttribute('aria-disabled') !== 'true') button.click();
            }
            // #endif
        },
        handleModalKey(event) {
            if (!this.picker) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closePicker(); }
            else if (event.key === 'Tab') this.trapTab(event);
            else this.activateButton(event);
        }
    }
};
</script>

<style scoped>
.publish-options { margin-top: 26px; border-top: 1px solid var(--wx-line-soft); }
.publish-option { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 46px; margin: 0; padding: 0; border-radius: 0; border-bottom: 1px solid var(--wx-line-soft); color: var(--wx-text); line-height: 1.4; text-align: left; --ui-icon-size: 18px; }
.publish-option-label { flex: 1; font-size: 13px; }
.publish-option-value { max-width: 170px; color: var(--wx-text-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.publish-options .publish-option[disabled] { background: transparent; color: var(--wx-text-3); opacity: .6; }
.publish-option-chevron { transform: rotate(180deg); opacity: .55; --ui-icon-size: 12px; }
.audience-notice { display: block; margin-top: 8px; color: var(--wx-text-3); font-size: 12px; }
.audience-overlay { position: fixed; z-index: 95; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--wx-overlay); }
.audience-dialog { display: flex; flex-direction: column; width: 390px; max-width: 100%; max-height: min(690px, calc(100dvh - 70px)); padding: 18px 20px; border: 1px solid var(--wx-line); border-radius: 8px; background: var(--wx-card); color: var(--wx-text); box-shadow: 0 8px 32px rgba(0,0,0,.2); box-sizing: border-box; }
.audience-heading { display: flex; align-items: center; justify-content: space-between; padding-bottom: 14px; font-size: 15px; }
.audience-heading button { display: grid; place-items: center; width: 26px; height: 26px; margin: 0; border-radius: 4px; --ui-icon-size: 15px; }
.audience-mode { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 0; margin: 0; font-size: 13px; text-align: left; line-height: 1.5; }
.audience-radio, .audience-checkbox { flex: 0 0 16px; width: 16px; height: 16px; border: 1px solid var(--wx-text-3); border-radius: 50%; box-sizing: border-box; }
.audience-radio.checked { border: 5px solid var(--wx-brand); }
.audience-description { display: block; margin-top: 2px; color: var(--wx-text-3); font-size: 11px; line-height: 1.6; }
.audience-search { display: flex; align-items: center; gap: 7px; margin-top: 12px; padding: 6px 9px; background: var(--wx-input); border-radius: 4px; --ui-icon-size: 14px; }
.audience-search input { flex: 1; min-width: 0; font-size: 13px; }
.audience-selection-head { display: flex; justify-content: space-between; padding: 10px 0 6px; color: var(--wx-text-3); font-size: 12px; }
.audience-selection-head button { margin: 0; font-size: 12px; color: var(--wx-link); line-height: 1.5; }
.audience-selected { display: flex; flex-wrap: wrap; gap: 5px; max-height: 72px; overflow-y: auto; padding: 4px 0; flex-shrink: 0; }
.audience-selected button { display: inline-flex; align-items: center; gap: 5px; max-width: 130px; padding: 3px 5px; margin: 0; background: var(--wx-input); font-size: 11px; line-height: 1.5; border-radius: 3px; --ui-icon-size: 10px; }
.audience-selected button text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.audience-contacts { min-height: 100px; max-height: 250px; flex: 1; }
.audience-person { display: flex; align-items: center; gap: 10px; width: 100%; margin: 0; padding: 7px 4px; text-align: left; font-size: 13px; line-height: 1.5; border-radius: 3px; }
.audience-person:hover, .audience-heading button:hover { background: var(--wx-pressed); }
.audience-person[disabled] { opacity: .45; }
.audience-checkbox { display: grid; place-items: center; border-radius: 3px; font-size: 12px; }
.audience-checkbox.checked { background: var(--wx-brand); color: #fff; border-color: var(--wx-brand); }
.audience-avatar { display: grid; place-items: center; flex: 0 0 30px; width: 30px; height: 30px; overflow: hidden; border-radius: 4px; background: var(--wx-input); color: var(--wx-text-2); }
.audience-avatar image { width: 100%; height: 100%; }
.audience-person-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.audience-state { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 24px 10px; color: var(--wx-text-3); font-size: 12px; }
.audience-state button, .audience-pagination button { margin: 0; color: var(--wx-link); font-size: 12px; line-height: 24px; }
.audience-pagination { display: flex; justify-content: center; padding: 8px; }
.audience-help { display: block; margin: 9px 0 0; color: var(--wx-text-3); font-size: 11px; line-height: 1.6; }
.audience-error { display: block; margin-top: 8px; color: var(--wx-danger); font-size: 12px; }
.audience-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.audience-actions button { min-width: 76px; height: 30px; margin: 0; padding: 0 14px; border-radius: 4px; font-size: 13px; line-height: 30px; }
.audience-confirm { background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
.audience-cancel { background: var(--wx-input); color: var(--wx-text); }
.audience-actions button[disabled] { opacity: .45; }
.audience-dialog button:focus-visible { outline: 1px solid var(--wx-brand); outline-offset: 2px; }
@media (max-width: 600px) { .audience-overlay { padding: 14px; } .audience-dialog { max-height: calc(100dvh - 58px); padding: 16px; } }
</style>
