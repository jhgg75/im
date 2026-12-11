<template>
    <view class="profile-card-layer" :class="appThemeClass" @tap="$emit('close')">
        <view ref="card" class="user-profile-popover" :style="cardStyle" role="dialog" :aria-label="$ui('用户资料')" @tap.stop>
            <button class="profile-close" role="button" tabindex="0" :aria-label="$ui('关闭用户资料')" @tap="$emit('close')"><UiIcon name="close" /></button>
            <LoadingSkeleton v-if="loading" variant="profile" :rows="1" :label="$ui('正在加载用户资料')" />
            <view v-else-if="error" class="profile-card-state"><text role="alert">{{ $ui(error) }}</text><button class="profile-retry" @tap="loadProfile">{{ $ui('重新加载') }}</button></view>
            <template v-else>
                <view class="profile-card-heading">
                    <view class="profile-card-avatar"><image v-if="profile.avatar" :src="profile.avatar" mode="aspectFill" /><text v-else>{{ initial }}</text></view>
                    <view class="profile-card-identity"><text class="profile-card-name">{{ displayName }}</text><CopyableAccount :account="profile.username || ''" /><AccountProviderBadge :providers="profile.externalProviders || []" /><text v-if="profile.alias && profile.nickname" class="profile-card-account">{{ $ui('昵称：{n0}', { n0: (profile.nickname) }) }}</text><text v-if="profileRegion" class="profile-card-account profile-card-region">{{ $ui('地区：{n0}', { n0: (profileRegion) }) }}</text></view>
                </view>
                <view v-if="profile.isFriend" class="profile-card-section">
                    <text class="profile-card-label">{{ $ui('朋友资料') }}</text>
                    <view v-if="editingAlias" class="profile-alias-editor"><input v-model.trim="aliasDraft" maxlength="50" :aria-label="$ui('好友备注')" :placeholder="$ui('添加备注名')" :disabled="savingAlias" confirm-type="done" @confirm="saveAlias" /><button :disabled="savingAlias" @tap="saveAlias">{{ savingAlias ? $ui('保存中') : $ui('保存') }}</button><button :disabled="savingAlias" @tap="editingAlias = false">{{ $ui('取消') }}</button></view>
                    <button v-else class="profile-card-row profile-alias-row" @tap="editAlias"><text class="profile-card-label">{{ $ui('备注') }}</text><text class="profile-card-value" :class="{ muted: !profile.alias }">{{ profile.alias || $ui('添加备注名') }}</text><UiIcon name="chevron-left" class="profile-row-chevron" /></button>
                    <text v-if="aliasError" class="profile-card-error" role="alert">{{ aliasError }}</text>
                </view>
                <button class="profile-card-row profile-moments-row" :aria-label="$ui('查看用户朋友圈')" @tap="openMoments">
                    <text class="profile-card-label">{{ $ui('朋友圈') }}</text>
                    <view v-if="thumbnails.length" class="profile-moment-thumbnails"><image v-for="(image, index) in thumbnails" :key="index" :src="image" mode="aspectFill" /></view>
                    <LoadingSkeleton v-else-if="loadingMoments" variant="inline" :rows="1" :label="$ui('正在加载用户动态')" />
                    <text v-else class="profile-card-value muted">{{ momentPreview }}</text>
                    <UiIcon name="chevron-left" class="profile-row-chevron" />
                </button>
                <view v-if="!profile.isSelf" class="profile-card-section profile-card-information">
                    <text class="profile-card-label">{{ $ui('更多信息') }}</text>
                    <view class="profile-card-row"><text class="profile-card-label">{{ $ui('共同群聊') }}</text><text class="profile-card-value">{{ $ui('{n0} 个', { n0: (profile.commonGroupCount) }) }}</text></view>
                    <view v-if="profile.friendSince" class="profile-card-row"><text class="profile-card-label">{{ $ui('添加时间') }}</text><text class="profile-card-value">{{ friendSince }}</text></view>
                </view>
                <view class="profile-card-actions">
                    <button v-if="profile.isSelf || profile.isFriend" class="profile-message-action" :disabled="startingChat" @tap="startChat"><UiIcon name="group-chat" /><text>{{ startingChat ? $ui('正在打开...') : $ui('发消息') }}</text></button>
                    <button v-else class="profile-message-action" :disabled="pendingFriendRequest" @tap="showAddFriend = true"><UiIcon name="user-plus" /><text>{{ pendingFriendRequest ? $ui('已发送申请') : $ui('添加朋友') }}</text></button>
                </view>
                <text v-if="actionError" class="profile-card-error" role="alert">{{ actionError }}</text>
            </template>
        </view>
        <AddFriendDialog v-if="showAddFriend" :initial-target="profile" @close="showAddFriend = false" @request-sent="handleFriendRequestSent" @open-chat="handleOpenChat" />
    </view>
</template>

<script>
import { translateUi } from '@/utils/i18n.js';

import UiIcon from '@/components/UiIcon.vue';
import CopyableAccount from '@/components/CopyableAccount.vue';
import AccountProviderBadge from '@/components/AccountProviderBadge.vue';
import { avatarInitial, formatProfileRegion } from '@/utils/userProfile.js';
import AddFriendDialog from '@/components/AddFriendDialog.vue';
import { contactApi, conversationApi, momentApi, userApi } from '@/utils/api.js';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';
import { parseAppDate } from '@/utils/time.js';

export default {
    components: { UiIcon, AddFriendDialog, CopyableAccount, AccountProviderBadge },
    props: {
        userId: { type: String, required: true },
        user: { type: Object, default: () => ({}) },
        anchor: { type: Object, default: () => ({}) },
        groupId: { type: String, default: '' }
    },
    emits: ['close', 'open-chat', 'open-moments'],
    data() {
        return { profile: {}, loading: false, error: '', loadingMoments: false, momentsError: false, moments: [], editingAlias: false, aliasDraft: '', savingAlias: false, aliasError: '', startingChat: false, actionError: '', showAddFriend: false, pendingFriendRequest: false, viewport: getWebLayout(), cardHeight: 360, requestVersion: 0 };
    },
    computed: {
        displayName() { return this.profile.alias || this.profile.nickname || this.profile.username || translateUi('用户'); },
        initial() { return avatarInitial(this.displayName).toUpperCase(); },
        profileRegion() { return formatProfileRegion(this.profile); },
        thumbnails() { return this.moments.flatMap(moment => moment.images || []).slice(0, 4); },
        momentPreview() { return this.momentsError ? translateUi('动态暂时无法加载') : this.moments[0]?.content || translateUi('暂无可见动态'); },
        friendSince() {
            const date = parseAppDate(this.profile.friendSince);
            return Number.isNaN(date?.getTime()) || !date ? '' : date.toLocaleDateString('sv-SE');
        },
        cardStyle() {
            const width = Math.min(300, Math.max(0, this.viewport.width - 24));
            let left = (this.anchor.right || 46) + 12;
            if (left + width > this.viewport.width - 12) left = (this.anchor.left || this.viewport.width) - width - 12;
            left = Math.max(12, Math.min(left, this.viewport.width - width - 12));
            const top = Math.max(12, Math.min(this.anchor.top || 28, this.viewport.height - this.cardHeight - 12));
            return { left: `${left}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${this.viewport.height - 24}px` };
        }
    },
    watch: { userId() { this.loadProfile(); } },
    mounted() {
        this.stopWebLayout = subscribeWebLayout(layout => { this.viewport = layout; if (!layout.desktop) this.$emit('close'); });
        window.addEventListener('keydown', this.handleKey);
        this.loadProfile();
        this.$nextTick(() => {
            const element = this.$refs.card?.$el || this.$refs.card;
            if (element && typeof ResizeObserver !== 'undefined') {
                this.cardObserver = new ResizeObserver(() => { this.cardHeight = element.getBoundingClientRect().height; });
                this.cardObserver.observe(element);
            }
        });
    },
    beforeUnmount() {
        this.requestVersion += 1;
        this.stopWebLayout?.();
        this.cardObserver?.disconnect();
        window.removeEventListener('keydown', this.handleKey);
    },
    methods: {
        async loadProfile() {
            const version = ++this.requestVersion;
            this.loading = true;
            this.error = '';
            this.moments = [];
            this.momentsError = false;
            this.editingAlias = false;
            this.actionError = '';
            try {
                const profile = await userApi.getProfileCard(this.userId);
                if (version !== this.requestVersion) return;
                this.profile = profile;
                this.loading = false;
                this.loadingMoments = true;
                try {
                    const moments = await momentApi.getTimeline(1, 4, this.userId);
                    if (version === this.requestVersion) this.moments = moments;
                } catch (error) {
                    if (version === this.requestVersion) this.momentsError = true;
                } finally {
                    if (version === this.requestVersion) this.loadingMoments = false;
                }
            } catch (error) {
                if (version === this.requestVersion) this.error = error.message || '加载资料失败';
            } finally {
                if (version === this.requestVersion) this.loading = false;
            }
        },
        handleKey(event) {
            if (event.key === 'Escape' && !this.showAddFriend) { event.preventDefault(); this.$emit('close'); }
            if ((event.key === 'Enter' || event.key === ' ') && !event.defaultPrevented && this.$el.contains(event.target)) {
                const button = event.target.closest('[role="button"]');
                if (button && !button.hasAttribute('disabled')) { event.preventDefault(); button.click(); }
            }
        },
        editAlias() { this.aliasDraft = this.profile.alias || ''; this.aliasError = ''; this.editingAlias = true; },
        async saveAlias() {
            if (this.savingAlias || !this.profile.contactId) return;
            this.savingAlias = true;
            this.aliasError = '';
            const version = this.requestVersion;
            try {
                const updated = await contactApi.update(this.profile.contactId, { alias: this.aliasDraft, extraInfo: this.profile.extraInfo });
                if (version !== this.requestVersion) return;
                this.profile = { ...this.profile, alias: updated.alias };
                this.editingAlias = false;
                uni.$emit('contacts-refresh');
                uni.$emit('conversation-refresh');
            } catch (error) {
                if (version === this.requestVersion) this.aliasError = error.message || '保存备注失败';
            } finally { this.savingAlias = false; }
        },
        openMoments() { this.$emit('open-moments', this.userId); this.$emit('close'); },
        async startChat() {
            if (this.startingChat) return;
            this.startingChat = true;
            this.actionError = '';
            const version = this.requestVersion;
            try {
                const conversation = await conversationApi.createPrivate(this.userId);
                if (version !== this.requestVersion) return;
                this.handleOpenChat({ ...conversation, title: this.profile.isSelf ? `${this.displayName}（我）` : this.displayName, avatar: this.profile.avatar });
            } catch (error) {
                if (version === this.requestVersion) this.actionError = error.message || '打开聊天失败';
            } finally { this.startingChat = false; }
        },
        handleOpenChat(conversation) { uni.$emit('conversation-refresh'); this.$emit('open-chat', conversation); this.$emit('close'); },
        handleFriendRequestSent() { this.showAddFriend = false; this.pendingFriendRequest = true; }
    }
};
</script>

<style scoped>
.profile-card-layer { position: fixed; inset: 0; z-index: 72; background: transparent; }
.user-profile-popover { position: fixed; padding: 24px; overflow-y: auto; border: 1px solid var(--wx-line); border-radius: 9px; background: var(--wx-card); color: var(--wx-text); box-shadow: 0 4px 22px rgba(0,0,0,.2); }
.profile-close { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 24px; height: 24px; margin: 0; border-radius: 4px; --ui-icon-size: 14px; }
.profile-close:hover, .profile-card-row:hover { background: var(--wx-pressed); }
.profile-card-state { display: flex; flex-direction: column; gap: 16px; padding: 35px 0; color: var(--wx-text-3); font-size: 13px; line-height: 1.6; text-align: center; }
.profile-retry { color: var(--wx-link); font-size: 13px; }
.profile-card-heading { display: flex; align-items: flex-start; gap: 16px; padding-bottom: 20px; }
.profile-card-avatar { display: grid; place-items: center; flex: 0 0 60px; width: 60px; height: 60px; overflow: hidden; border-radius: 5px; background: var(--wx-accent-muted); font-size: 24px; }
.profile-card-avatar image { width: 100%; height: 100%; }
.profile-card-identity { min-width: 0; padding-top: 1px; }
.profile-card-name { display: block; margin-bottom: 7px; overflow-wrap: anywhere; font-size: 16px; line-height: 1.4; }
.profile-card-account { display: block; overflow-wrap: anywhere; color: var(--wx-text-2); font-size: 12px; line-height: 1.5; }
.profile-card-region { margin-top: 6px; }
.profile-card-section { padding: 17px 0 10px; border-top: 1px solid var(--wx-line-soft); }
.profile-card-label { flex: 0 0 68px; color: var(--wx-text-2); font-size: 13px; line-height: 1.5; text-align: left; }
.profile-card-row { display: flex; align-items: center; gap: 5px; width: 100%; min-height: 30px; margin: 0; padding: 3px 0; line-height: 1.5; }
.profile-card-value { display: block; flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--wx-text); font-size: 13px; text-align: left; }
.muted { color: var(--wx-text-3); }
.profile-row-chevron { flex: 0 0 12px; transform: rotate(180deg); --ui-icon-size: 12px; }
.profile-moments-row { padding: 18px 0; border-top: 1px solid var(--wx-line-soft) !important; border-bottom: 1px solid var(--wx-line-soft) !important; }
.profile-moment-thumbnails { display: flex; flex: 1; min-width: 0; gap: 4px; overflow: hidden; }
.profile-moment-thumbnails image { flex: 0 0 34px; width: 34px; height: 34px; }
.profile-card-information { border-top: 0; padding-top: 17px; }
.profile-card-information > .profile-card-label { display: block; margin-bottom: 8px; }
.profile-card-actions { display: flex; justify-content: center; padding-top: 20px; margin-top: 8px; border-top: 1px solid var(--wx-line-soft); }
.profile-message-action { display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 66px; margin: 0; padding: 3px 6px; color: var(--wx-link) !important; font-size: 13px; line-height: 1.5; --ui-icon-size: 22px; }
.profile-message-action:hover { color: var(--wx-brand) !important; }
.profile-alias-editor { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.profile-alias-editor input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); font-size: 13px; }
.profile-alias-editor button { flex: 0 0 auto; margin: 0; color: var(--wx-link); font-size: 12px; }
.profile-card-error { display: block; margin-top: 10px; color: var(--wx-danger); font-size: 12px; line-height: 1.6; }
</style>
