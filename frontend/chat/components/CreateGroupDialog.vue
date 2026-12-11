<template>
    <view class="create-group-overlay" :class="appThemeClass" @tap="closeDialog">
        <view class="create-group-dialog" :class="{ 'invite-members-dialog': selectMembersOnly }" role="dialog" aria-modal="true" :aria-label="title" @tap.stop>
            <view class="group-dialog-directory">
                <view class="group-dialog-search">
                    <UiIcon name="search" />
                    <input v-model.trim="keyword" :placeholder="$ui('搜索')" :aria-label="$ui('搜索群聊和联系人')" maxlength="100" />
                    <button v-if="keyword" class="group-search-clear" role="button" tabindex="0" :aria-label="$ui('清空搜索')" @tap="keyword = ''"><UiIcon name="close" /></button>
                </view>
                <scroll-view class="group-dialog-list" scroll-y>
                    <button v-if="!selectMembersOnly" class="group-section-toggle" role="button" tabindex="0" :aria-expanded="sectionExpanded('groups')" @tap="expanded.groups = !expanded.groups">
                        <view class="group-section-chevron" :class="{ expanded: sectionExpanded('groups') }" aria-hidden="true"></view><text>{{ $ui('选择一个已有群') }}</text>
                    </button>
                    <view v-if="!selectMembersOnly && sectionExpanded('groups')" class="group-dialog-section">
                        <LoadingSkeleton v-if="loadingGroups && !groups.length" :label="$ui('正在加载群聊')" :rows="3" dense />
                        <button v-else-if="groupsError" class="group-list-retry" role="button" tabindex="0" @tap="loadGroups">{{ $ui('{n0}，点击重试', { n0: (groupsError) }) }}</button>
                        <text v-else-if="!filteredGroups.length" class="group-list-state">{{ keyword ? $ui('没有匹配的群聊') : $ui('暂无已加入的群聊') }}</text>
                        <button v-for="group in filteredGroups" :key="group.id" class="group-person-row" :class="{ selected: selectedGroupId === group.id }" role="radio" tabindex="0" :aria-checked="selectedGroupId === group.id" :disabled="submitting" @tap="selectGroup(group)">
                            <view class="group-person-selector" :class="{ checked: selectedGroupId === group.id }" aria-hidden="true"><text v-if="selectedGroupId === group.id">✓</text></view>
                            <view class="group-person-avatar"><GroupAvatar :members="group.avatarMembers || []" :label="group.title" /></view>
                            <text class="group-person-name">{{ group.title || $ui('群聊') }}</text>
                        </button>
                    </view>
                    <view v-if="!selectMembersOnly" class="group-section-divider"></view>
                    <button class="group-section-toggle" role="button" tabindex="0" :aria-expanded="sectionExpanded('contacts')" @tap="expanded.contacts = !expanded.contacts">
                        <view class="group-section-chevron" :class="{ expanded: sectionExpanded('contacts') }" aria-hidden="true"></view><text>{{ $ui('联系人') }}</text>
                    </button>
                    <view v-if="sectionExpanded('contacts')" class="group-dialog-section">
                        <LoadingSkeleton v-if="(loadingContacts || suppliedContactsLoading) && !contacts.length" :label="$ui('正在加载联系人')" :rows="5" dense />
                        <button v-else-if="contactsError || suppliedContactsError" class="group-list-retry" role="button" tabindex="0" @tap="retryContacts">{{ $ui('{n0}，点击重试', { n0: (contactsError || suppliedContactsError) }) }}</button>
                        <text v-else-if="!contactSections.length" class="group-list-state">{{ keyword ? $ui('没有匹配的联系人') : $ui('暂无可选择的好友') }}</text>
                        <view v-for="section in contactSections" :key="section.letter">
                            <text class="group-contact-letter">{{ section.letter }}</text>
                            <button v-for="person in section.items" :key="person.contactUserId" class="group-person-row" :class="{ selected: selectedMemberIds.includes(person.contactUserId) }" role="checkbox" tabindex="0" :aria-checked="selectedMemberIds.includes(person.contactUserId)" :disabled="submitting || busy || fixedMemberIds.includes(person.contactUserId)" @tap="toggleContact(person)">
                                <view class="group-person-selector" :class="{ checked: selectedMemberIds.includes(person.contactUserId) }" aria-hidden="true"><text v-if="selectedMemberIds.includes(person.contactUserId)">✓</text></view>
                                <view class="group-person-avatar"><image v-if="person.avatar" :src="person.avatar" mode="aspectFill" /><text v-else>{{ avatarText(contactName(person)) }}</text></view>
                                <text class="group-person-name">{{ contactName(person) }}</text>
                            </button>
                        </view>
                    </view>
                </scroll-view>
            </view>
            <view class="group-dialog-selection">
                <text class="group-dialog-title">{{ title }}</text>
                <scroll-view class="group-selection-scroll" scroll-y>
                    <view v-if="selectedGroup" class="group-existing-selection">
                        <text class="group-selection-caption">{{ $ui('进入已有群聊') }}</text>
                        <view class="group-existing-card">
                            <view class="group-person-avatar"><GroupAvatar :members="selectedGroup.avatarMembers || []" :label="selectedGroup.title" /></view>
                            <text class="group-person-name">{{ selectedGroup.title || $ui('群聊') }}</text>
                            <button class="group-selection-remove" role="button" tabindex="0" :aria-label="$ui('取消选择群聊')" :disabled="submitting" @tap="selectedGroupId = ''"><UiIcon name="close" /></button>
                        </view>
                    </view>
                    <template v-else-if="selectedContacts.length">
                        <text class="group-selection-caption">{{ $ui('已选择 {n0} 位联系人', { n0: (selectedContacts.length) }) }}</text>
                        <view class="group-selected-people">
                            <view v-for="person in selectedContacts" :key="person.contactUserId" class="group-selected-person">
                                <view class="group-person-avatar"><image v-if="person.avatar" :src="person.avatar" mode="aspectFill" /><text v-else>{{ avatarText(contactName(person)) }}</text></view>
                                <text class="group-selected-name">{{ contactName(person) }}</text>
                                <button v-if="!fixedMemberIds.includes(person.contactUserId)" class="group-selected-remove" role="button" tabindex="0" :aria-label="$ui('移除 {n0}', { n0: (contactName(person)) })" :disabled="submitting || busy" @tap="toggleContact(person)"><UiIcon name="close" /></button>
                            </view>
                        </view>
                    </template>
                </scroll-view>
                <text v-if="error" class="group-dialog-error" role="alert">{{ $ui(error) }}</text>
                <view class="group-dialog-footer">
                    <button class="group-dialog-confirm" role="button" tabindex="0" :disabled="!canConfirm" :aria-disabled="!canConfirm" @tap="confirmSelection">{{ busy ? $ui('添加中...') : submitting ? (selectedGroupId ? $ui('正在打开...') : $ui('正在创建...')) : selectMembersOnly ? $ui('添加') : $ui('完成') }}</button>
                    <button class="group-dialog-cancel" role="button" tabindex="0" :disabled="submitting || busy" @tap="closeDialog">{{ $ui('取消') }}</button>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import UiIcon from '@/components/UiIcon.vue';
import GroupAvatar from '@/components/GroupAvatar.vue';
import { contactApi, conversationApi } from '@/utils/api.js';
import { getUserInfo } from '@/utils/request.js';

export default {
    components: { UiIcon, GroupAvatar },
    props: {
        title: { type: String, default: '发起群聊' },
        selectMembersOnly: { type: Boolean, default: false },
        excludedUserIds: { type: Array, default: () => [] },
        fixedMemberIds: { type: Array, default: () => [] },
        minimumMembers: { type: Number, default: 1 },
        busy: { type: Boolean, default: false },
        suppliedContacts: { type: Array, default: null },
        suppliedContactsLoading: Boolean,
        suppliedContactsError: { type: String, default: '' }
    },
    emits: ['close', 'open-chat', 'confirm-members', 'retry-contacts'],
    data() {
        const user = getUserInfo() || {};
        return { currentUserId: user.id || user.userId || '', contacts: [], groups: [], keyword: '', expanded: { groups: false, contacts: true }, selectedMemberIds: [], selectedGroupId: '', loadingContacts: false, loadingGroups: false, contactsError: '', groupsError: '', error: '', submitting: false, disposed: false, contactsRequest: 0, groupsRequest: 0 };
    },
    computed: {
        filteredGroups() {
            return this.groups.filter(group => this.matches(group.title));
        },
        availableContacts() {
            return this.contacts.filter(person => person.contactUserId && person.contactUserId !== this.currentUserId && !person.isBlocked && !(this.excludedUserIds || []).includes(person.contactUserId));
        },
        contactSections() {
            const grouped = new Map();
            const people = this.availableContacts.filter(person => this.matches(person.alias, person.nickname, person.username))
                .sort((left, right) => this.contactName(left).localeCompare(this.contactName(right), 'zh-Hans-u-co-pinyin', { sensitivity: 'base' }));
            people.forEach(person => {
                const letter = this.initialLetter(this.contactName(person));
                if (!grouped.has(letter)) grouped.set(letter, []);
                grouped.get(letter).push(person);
            });
            return [...grouped.keys()].sort((left, right) => left === '#' ? 1 : right === '#' ? -1 : left.localeCompare(right))
                .map(letter => ({ letter, items: grouped.get(letter) }));
        },
        selectedContacts() {
            return this.selectedMemberIds.map(id => this.availableContacts.find(person => person.contactUserId === id)).filter(Boolean);
        },
        selectedGroup() {
            return this.groups.find(group => group.id === this.selectedGroupId);
        },
        canConfirm() {
            return !this.submitting && !this.busy && !this.suppliedContactsLoading && !this.suppliedContactsError && (!!this.selectedGroup || this.selectedContacts.length >= (this.minimumMembers || 1));
        }
    },
    watch: {
        suppliedContacts(value) { if (value) this.contacts = value; }
    },
    mounted() {
        if (this.suppliedContacts) this.contacts = this.suppliedContacts;
        else this.loadContacts();
        this.selectedMemberIds = [...this.fixedMemberIds];
        if (!this.selectMembersOnly) this.loadGroups();
        window.addEventListener('keydown', this.handleKey);
        this.$nextTick(() => this.$el.querySelector('.group-dialog-search input')?.focus({ preventScroll: true }));
    },
    beforeUnmount() {
        this.disposed = true;
        this.contactsRequest += 1;
        this.groupsRequest += 1;
        window.removeEventListener('keydown', this.handleKey);
    },
    methods: {
        retryContacts() {
            if (this.suppliedContacts !== null) this.$emit('retry-contacts');
            else this.loadContacts();
        },
        contactName(person) { return person.alias || person.nickname || person.username || translateUi('好友'); },
        avatarText(name) { return avatarInitial(name).toUpperCase(); },
        matches(...values) {
            const keyword = this.keyword.trim().toLocaleLowerCase();
            return !keyword || values.some(value => String(value || '').toLocaleLowerCase().includes(keyword));
        },
        sectionExpanded(section) { return !!this.keyword || this.expanded[section]; },
        async loadContacts() {
            const request = ++this.contactsRequest;
            this.loadingContacts = true;
            this.contactsError = '';
            try {
                const contacts = await contactApi.getMine();
                if (this.disposed || request !== this.contactsRequest) return;
                this.contacts = contacts;
                this.selectedMemberIds = this.selectedMemberIds.filter(id => this.availableContacts.some(person => person.contactUserId === id));
            } catch (error) {
                if (!this.disposed && request === this.contactsRequest) this.contactsError = error.message || '加载联系人失败';
            } finally {
                if (request === this.contactsRequest) this.loadingContacts = false;
            }
        },
        async loadGroups() {
            const request = ++this.groupsRequest;
            this.loadingGroups = true;
            this.groupsError = '';
            try {
                const conversations = await conversationApi.getMine();
                if (this.disposed || request !== this.groupsRequest) return;
                this.groups = conversations.filter(group => Number(group.type) === 2);
                if (!this.groups.some(group => group.id === this.selectedGroupId)) this.selectedGroupId = '';
            } catch (error) {
                if (!this.disposed && request === this.groupsRequest) this.groupsError = error.message || '加载群聊失败';
            } finally {
                if (request === this.groupsRequest) this.loadingGroups = false;
            }
        },
        selectGroup(group) {
            if (this.submitting) return;
            this.error = '';
            this.selectedMemberIds = [];
            this.selectedGroupId = this.selectedGroupId === group.id ? '' : group.id;
        },
        toggleContact(person) {
            if (this.submitting || this.busy || (this.fixedMemberIds || []).includes(person.contactUserId)) return;
            const userId = person.contactUserId;
            if (!this.availableContacts.some(contact => contact.contactUserId === userId)) return;
            this.selectedGroupId = '';
            this.error = '';
            if (this.selectedMemberIds.includes(userId)) this.selectedMemberIds = this.selectedMemberIds.filter(id => id !== userId);
            else if (this.selectedMemberIds.length < 499) this.selectedMemberIds = [...this.selectedMemberIds, userId];
            else this.error = '群聊最多支持 500 位成员';
        },
        async confirmSelection() {
            if (!this.canConfirm) return;
            const existingGroup = this.selectedGroup;
            const memberIds = this.selectedContacts.map(person => person.contactUserId);
            if (this.selectMembersOnly) { this.$emit('confirm-members', memberIds); return; }
            this.submitting = true;
            this.error = '';
            try {
                let conversation;
                if (existingGroup) {
                    const detail = await conversationApi.getDetail(existingGroup.id);
                    conversation = { ...existingGroup, ...detail };
                } else {
                    const title = `${this.selectedContacts.slice(0, 3).map(this.contactName).join('、')}的群聊`.slice(0, 200);
                    conversation = await conversationApi.createGroup({ title, initialMembers: memberIds });
                    uni.$emit('conversation-refresh');
                    uni.$emit('contacts-refresh');
                }
                if (!this.disposed) this.$emit('open-chat', conversation);
            } catch (error) {
                if (!this.disposed) this.error = error.message || (existingGroup ? '打开群聊失败，请重试' : '创建群聊失败，请重试');
            } finally {
                if (!this.disposed) this.submitting = false;
            }
        },
        closeDialog() { if (!this.submitting && !this.busy) this.$emit('close'); },
        handleKey(event) {
            if (!this.$el?.contains?.(event.target)) return;
            if (event.key === 'Escape') { event.preventDefault(); this.closeDialog(); }
            if ((event.key === 'Enter' || event.key === ' ') && !event.defaultPrevented) {
                const control = event.target.closest('uni-button');
                if (control && !control.hasAttribute('disabled')) { event.preventDefault(); control.click(); }
            }
            if (event.key === 'Tab') {
                const controls = [...this.$el.querySelectorAll('[tabindex="0"]:not([disabled]), input')];
                const first = controls[0];
                const last = controls[controls.length - 1];
                if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
            }
        },
        initialLetter(value) {
            const first = (value || '').trim().charAt(0);
            if (/^[a-z]$/i.test(first)) return first.toUpperCase();
            if (!/[\u4e00-\u9fa5]/.test(first)) return '#';
            const boundaries = [['A', '阿'], ['B', '芭'], ['C', '嚓'], ['D', '咑'], ['E', '妸'], ['F', '发'], ['G', '旮'], ['H', '铪'], ['J', '丌'], ['K', '咔'], ['L', '垃'], ['M', '妈'], ['N', '拏'], ['O', '噢'], ['P', '妑'], ['Q', '七'], ['R', '呥'], ['S', '仨'], ['T', '他'], ['W', '屲'], ['X', '夕'], ['Y', '丫'], ['Z', '帀']];
            for (let index = boundaries.length - 1; index >= 0; index -= 1) {
                if (first.localeCompare(boundaries[index][1], 'zh-Hans-u-co-pinyin') >= 0) return boundaries[index][0];
            }
            return '#';
        }
    }
};
</script>

<style scoped>
.create-group-overlay { position: fixed; z-index: 70; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px; background: transparent; }
.create-group-dialog { display: grid; grid-template-columns: 344px minmax(0, 1fr); width: 744px; max-width: 100%; height: 560px; max-height: calc(100dvh - 40px); overflow: hidden; border: 1px solid var(--wx-line); border-radius: 8px; background: var(--wx-card); color: var(--wx-text); box-shadow: 0 3px 20px rgba(0, 0, 0, .2); }
.group-dialog-directory { display: flex; flex-direction: column; min-height: 0; padding: 20px 23px 0; background: var(--wx-nav); border-right: 1px solid var(--wx-line-soft); }
.group-dialog-search { display: flex; align-items: center; flex: 0 0 28px; gap: 6px; padding: 0 7px; margin-bottom: 9px; border: 1px solid var(--wx-line); border-radius: 5px; background: var(--wx-card); --ui-icon-size: 14px; }
.group-dialog-search:focus-within { border-color: var(--wx-brand); }
.group-dialog-search input { width: 0; flex: 1; height: 26px; color: var(--wx-text); font-size: 12px; }
.group-search-clear { display: grid; place-items: center; width: 18px; height: 24px; margin: 0; padding: 0; --ui-icon-size: 12px; }
.group-dialog-list { flex: 1; min-height: 0; height: 0; }
.group-section-toggle { display: flex; align-items: center; gap: 13px; width: 100%; height: 43px; margin: 0; padding: 0 4px; border-radius: 0; color: var(--wx-text); font-size: 13px; text-align: left; }
.group-section-chevron { width: 6px; height: 6px; border-top: 1px solid var(--wx-text-3); border-right: 1px solid var(--wx-text-3); transform: rotate(45deg); }
.group-section-chevron.expanded { transform: rotate(135deg); }
.group-section-divider { height: 1px; margin-left: 23px; background: var(--wx-line); }
.group-contact-letter { display: block; padding: 12px 0 6px 27px; color: var(--wx-text-3); font-size: 12px; }
.group-person-row { display: flex; align-items: center; gap: 11px; width: 100%; height: 50px; margin: 0; padding: 0 2px; border-radius: 3px; color: var(--wx-text); text-align: left; }
.group-person-row:hover, .group-section-toggle:hover { background: var(--wx-pressed); }
.group-person-selector { display: grid; place-items: center; flex: 0 0 16px; width: 16px; height: 16px; border: 1px solid var(--wx-text-3); border-radius: 50%; color: var(--wx-on-brand); font-size: 11px; line-height: 1; }
.group-person-selector.checked { border-color: var(--wx-brand); background: var(--wx-brand); }
.group-person-avatar { display: grid; place-items: center; flex: 0 0 32px; width: 32px; height: 32px; overflow: hidden; border-radius: 4px; background: var(--wx-accent-muted); color: var(--wx-brand-deep); font-size: 15px; }
.group-person-avatar image { display: block; width: 100%; height: 100%; }
.group-person-name { flex: 1; min-width: 0; overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.group-dialog-selection { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 25px 24px 24px; }
.group-dialog-title { display: block; flex: 0 0 auto; font-size: 14px; }
.group-selection-scroll { flex: 1; min-height: 0; height: 0; padding-top: 22px; }
.group-selection-caption { display: block; margin-bottom: 17px; color: var(--wx-text-3); font-size: 12px; }
.group-selected-people { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 18px 10px; padding: 3px 2px; }
.group-selected-person { position: relative; display: flex; flex-direction: column; align-items: center; gap: 7px; min-width: 0; }
.group-selected-person .group-person-avatar { width: 38px; height: 38px; flex-basis: 38px; }
.group-selected-name { display: block; width: 100%; overflow: hidden; font-size: 11px; text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.create-group-dialog .group-selected-remove { position: absolute; top: -6px; right: 0; display: grid; place-items: center; width: 17px; height: 17px; margin: 0; padding: 0; border: 1px solid var(--wx-line); border-radius: 50%; background: var(--wx-card); --ui-icon-size: 10px; }
.group-existing-card { display: flex; align-items: center; gap: 10px; padding: 13px 0; border-bottom: 1px solid var(--wx-line-soft); }
.group-selection-remove { display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 24px; margin: 0; padding: 0; --ui-icon-size: 13px; }
.group-dialog-error { display: block; margin: 10px 0 0; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
.group-dialog-footer { display: flex; justify-content: flex-end; flex: 0 0 auto; gap: 24px; margin-top: 24px; }
.group-dialog-footer button { width: 112px; height: 30px; margin: 0; padding: 0; border-radius: 5px; background: var(--wx-input); color: var(--wx-text); font-size: 13px; line-height: 30px; }
.group-dialog-footer .group-dialog-confirm:not([disabled]) { background: var(--wx-brand); color: var(--wx-on-brand); }
.group-dialog-footer button[disabled] { color: var(--wx-text-3); cursor: default; }
.group-list-state, .group-list-retry { display: block; width: 100%; margin: 0; padding: 18px 10px; color: var(--wx-text-3); font-size: 12px; line-height: 1.6; text-align: center; }
.group-list-retry { color: var(--wx-link); }
.create-group-dialog [tabindex='0']:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
</style>
