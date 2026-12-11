<template>
    <view class="add-friend-overlay" :class="appThemeClass" @tap="closeDialog">
        <view class="add-friend-dialog" role="dialog" :aria-label="$ui('添加朋友')" @tap.stop>
            <view class="dialog-heading">
                <button v-if="selectedUser" class="dialog-icon" :aria-label="$ui('返回搜索')" @tap="selectedUser = null"><UiIcon name="chevron-left" /></button>
                <text>{{ $ui('添加朋友') }}</text>
                <button class="dialog-icon dialog-close" :aria-label="$ui('关闭添加朋友')" @tap="closeDialog"><UiIcon name="close" /></button>
            </view>
            <template v-if="!selectedUser">
                <view class="dialog-search">
                    <view class="dialog-search-input"><UiIcon name="search" /><input v-model.trim="keyword" :placeholder="$ui('用户名或昵称')" :aria-label="$ui('用户名或昵称')" maxlength="64" confirm-type="search" @input="invalidateSearch" @confirm="searchUsers" /></view>
                    <button class="dialog-search-button" :disabled="!keyword || searching" @tap="searchUsers">{{ searching ? $ui('搜索中') : $ui('搜索') }}</button>
                </view>
                <scroll-view class="dialog-results" scroll-y>
                    <text v-if="error" class="dialog-notice" role="alert">{{ $ui(error) }}</text>
                    <LoadingSkeleton v-else-if="searching && !searchResults.length" :label="$ui('正在搜索用户')" :rows="4" />
                    <text v-else-if="searched && !searchResults.length" class="dialog-notice">{{ $ui('没有找到相关用户') }}</text>
                    <text v-else-if="!searched" class="dialog-notice">{{ $ui('搜索朋友的账号或昵称') }}</text>
                    <view v-for="person in searchResults" :key="person.id" class="dialog-person">
                        <view class="dialog-avatar"><image v-if="person.avatar" :src="person.avatar" mode="aspectFill" /><text v-else>{{ avatarText(person) }}</text></view>
                        <view class="dialog-person-main"><text class="dialog-person-name">{{ person.nickname || person.username }}</text><text class="dialog-person-account">@{{ person.username }}</text></view>
                        <button v-if="person.isFriend" class="dialog-person-action" :disabled="openingChat" @tap="startPrivateChat(person)">{{ $ui('发消息') }}</button>
                        <button v-else-if="hasPendingRequest(person.id)" class="dialog-person-action" disabled>{{ $ui('已申请') }}</button>
                        <button v-else class="dialog-person-action" @tap="selectPerson(person)">{{ $ui('添加') }}</button>
                    </view>
                </scroll-view>
            </template>
            <view v-else class="dialog-application">
                <view class="dialog-selected-person"><view class="dialog-avatar"><image v-if="selectedUser.avatar" :src="selectedUser.avatar" mode="aspectFill" /><text v-else>{{ avatarText(selectedUser) }}</text></view><view class="dialog-person-main"><text class="dialog-person-name">{{ selectedUser.nickname || selectedUser.username }}</text><text class="dialog-person-account">@{{ selectedUser.username }}</text></view></view>
                <text class="dialog-field-label">{{ $ui('发送验证消息') }}</text>
                <textarea v-model.trim="friendMessage" maxlength="100" class="dialog-message" :placeholder="$ui('介绍一下自己')" :aria-label="$ui('验证消息')" />
                <text v-if="error" class="dialog-application-error" role="alert">{{ $ui(error) }}</text>
                <button class="dialog-submit" :disabled="submitting" @tap="submitRequest"><UiIcon name="user-plus" /><text>{{ submitting ? $ui('发送中...') : $ui('发送申请') }}</text></button>
            </view>
        </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import UiIcon from '@/components/UiIcon.vue';
import { conversationApi, friendRequestApi, userApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';

export default {
    components: { UiIcon },
    props: { initialTarget: { type: Object, default: null } },
    emits: ['close', 'request-sent', 'open-chat'],
    data() {
        return { keyword: '', searchResults: [], sentRequests: [], searched: false, searching: false, error: '', selectedUser: null, friendMessage: '你好，我想添加你为好友', submitting: false, openingChat: false, searchRequest: 0, disposed: false };
    },
    async mounted() {
        await this.loadRequests();
        if (!this.disposed && this.initialTarget) {
            const person = { ...this.initialTarget, id: this.initialTarget.userId || this.initialTarget.contactUserId || this.initialTarget.id };
            this.keyword = person.username || person.nickname || '';
            this.searchResults = [person];
            this.searched = true;
            if (!person.isFriend && !this.hasPendingRequest(person.id)) this.selectPerson(person);
        }
    },
    beforeUnmount() {
        this.disposed = true;
        this.searchRequest += 1;
    },
    methods: {
        avatarText(person) { return avatarInitial(person.nickname || person.username).toUpperCase(); },
        closeDialog() { if (!this.submitting) this.$emit('close'); },
        invalidateSearch() {
            this.searchRequest += 1;
            this.searching = false;
            this.error = '';
            this.searchResults = [];
            this.searched = false;
        },
        async loadRequests() {
            try {
                const data = await friendRequestApi.getMine();
                if (!this.disposed) this.sentRequests = data.sentRequests || [];
            } catch (error) {
                if (!this.disposed) this.error = error.message || '加载好友申请失败';
            }
        },
        async searchUsers() {
            const keyword = this.keyword.trim();
            if (!keyword) return;
            const request = ++this.searchRequest;
            this.searching = true;
            this.searched = true;
            this.error = '';
            try {
                const people = await userApi.search(keyword, 20);
                if (this.disposed || request !== this.searchRequest) return;
                this.searchResults = people;
                await this.loadRequests();
            } catch (error) {
                if (!this.disposed && request === this.searchRequest) this.error = error.message || '搜索失败，请重试';
            } finally {
                if (request === this.searchRequest) this.searching = false;
            }
        },
        hasPendingRequest(userId) { return this.sentRequests.some(item => item.receiverId === userId && item.status === 0); },
        selectPerson(person) { this.selectedUser = person; this.error = ''; this.friendMessage = '你好，我想添加你为好友'; },
        async submitRequest() {
            const person = this.selectedUser;
            if (!person || this.submitting) return;
            this.submitting = true;
            this.error = '';
            try {
                const request = await friendRequestApi.send({ receiverId: person.id, message: this.friendMessage });
                if (this.disposed) return;
                this.sentRequests = [request, ...this.sentRequests.filter(item => item.id !== request.id)];
                await this.loadRequests();
                this.selectedUser = null;
                this.$emit('request-sent');
                uni.$emit('contacts-refresh');
                showToast('好友申请已发送', 'success');
            } catch (error) {
                if (!this.disposed) this.error = error.message || '发送失败，请重试';
            } finally {
                this.submitting = false;
            }
        },
        async startPrivateChat(person) {
            if (this.openingChat) return;
            this.openingChat = true;
            try {
                const conversation = await conversationApi.createPrivate(person.id);
                if (!this.disposed) this.$emit('open-chat', { ...conversation, title: person.nickname || person.username || '聊天' });
            } catch (error) {
                if (!this.disposed) this.error = error.message || '打开聊天失败';
            } finally {
                this.openingChat = false;
            }
        }
    }
};
</script>

<style lang="scss" scoped>
.add-friend-overlay { position: fixed; z-index: 55; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px; background: transparent; }
.add-friend-dialog { display: flex; width: 360px; max-width: 100%; height: 560px; max-height: calc(100dvh - 40px); min-height: 0; flex-direction: column; overflow: hidden; border: 1px solid var(--wx-line); border-radius: 7px; background: var(--wx-card); box-shadow: 0 3px 20px rgba(0,0,0,.18); color: var(--wx-text); }
.dialog-heading { position: relative; display: flex; align-items: center; justify-content: center; height: 52px; flex: 0 0 52px; border-bottom: 1px solid var(--wx-line-soft); font-size: 15px; }
.dialog-icon { position: absolute; left: 10px; display: grid; place-items: center; width: 30px; height: 30px; margin: 0; border-radius: 4px; --ui-icon-size: 17px; }
.dialog-close { left: auto; right: 10px; }
.dialog-icon:hover { background: var(--wx-pressed); }
.dialog-search { display: flex; gap: 9px; padding: 20px 18px; }
.dialog-search-input { display: flex; align-items: center; flex: 1; min-width: 0; gap: 6px; height: 34px; padding: 0 9px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); --ui-icon-size: 15px; }
.dialog-search-input input { flex: 1; min-width: 0; height: 32px; font-size: 13px; color: var(--wx-text); }
.dialog-search-button { min-width: 62px; height: 34px; margin: 0; padding: 0 13px; border-radius: 4px; background: var(--wx-brand); color: var(--wx-on-brand); font-size: 13px; line-height: 34px; }
.dialog-search-button[disabled] { opacity: .55; }
.dialog-results { flex: 1; min-height: 0; height: 0; }
.dialog-notice { display: block; padding: 48px 20px; color: var(--wx-text-3); font-size: 13px; line-height: 1.7; text-align: center; }
.dialog-person { display: flex; align-items: center; gap: 11px; min-height: 74px; padding: 12px 18px; border-bottom: 1px solid var(--wx-line-soft); }
.dialog-avatar { display: grid; flex: 0 0 40px; place-items: center; width: 40px; height: 40px; overflow: hidden; border-radius: 5px; background: var(--wx-accent-muted); color: var(--wx-brand-deep); font-size: 18px; }
.dialog-avatar image { width: 100%; height: 100%; }
.dialog-person-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 5px; }
.dialog-person-name { overflow: hidden; font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
.dialog-person-account { overflow: hidden; color: var(--wx-text-3); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.dialog-person-action { flex: 0 0 auto; min-width: 52px; height: 28px; margin: 0; padding: 0 8px; border-radius: 4px; background: var(--wx-input); color: var(--wx-brand-deep); font-size: 12px; line-height: 28px; }
.dialog-person-action[disabled] { color: var(--wx-text-3); }
.dialog-application { padding: 24px; }
.dialog-selected-person { display: flex; align-items: center; gap: 12px; padding-bottom: 28px; }
.dialog-field-label { display: block; margin-bottom: 10px; color: var(--wx-text-3); font-size: 12px; }
.dialog-message { width: 100%; height: 108px; padding: 12px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); color: var(--wx-text); font-size: 13px; line-height: 1.7; }
.dialog-application-error { display: block; margin-top: 12px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
.dialog-submit { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 36px; margin-top: 24px; border-radius: 4px; background: var(--wx-brand); color: var(--wx-on-brand); font-size: 13px; --ui-icon-size: 16px; }
.dialog-submit :deep(.ui-icon) { filter: brightness(0) invert(1); }
.dialog-submit[disabled] { opacity: .6; }
</style>
