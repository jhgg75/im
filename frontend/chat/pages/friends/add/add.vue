<template>
    <view>
    <AddFriendDialog v-if="desktop" :initial-target="desktopTarget" @close="goBack" @open-chat="openDialogConversation" />
    <view v-else class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <view class="top-bar">
            <button class="back-btn" :aria-label="$ui('返回')" @tap="goBack"></button>
            <text class="headline title">{{ $ui('添加朋友') }}</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="search-box">
            <view class="search-inner">
                <view class="search-icon" aria-hidden="true"></view>
                <input
                    v-model.trim="keyword"
                    class="search-input"
                    :placeholder="$ui('用户名或昵称')"
                    placeholder-class="field-placeholder"
                    confirm-type="search"
                    focus
                    @input="handleKeywordInput"
                    @confirm="searchUsers"
                />
            </view>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view class="scroll-content">
                <LoadingSkeleton v-if="searching && !searchResults.length" :label="$ui('正在搜索用户')" :rows="5" />
                <view v-else-if="searched && !searchResults.length" class="empty-card">{{ $ui('没有找到相关用户') }}</view>
                <view v-if="searchResults.length" class="result-list">
                    <view
                        v-for="item in searchResults"
                        :key="item.id"
                        class="person-row"
                    >
                        <view class="avatar avatar-green" @tap="openUserDetail(item)">
                            <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(item.nickname || item.username) }}</text>
                        </view>
                        <view class="person-main" @tap="openUserDetail(item)">
                            <text class="headline person-name">{{ item.nickname || item.username }}</text>
                            <text class="person-sub">@{{ item.username }}</text>
                        </view>
                        <button v-if="item.isFriend" class="person-btn person-btn-soft" @tap="startPrivateChat(item)">{{ $ui('发消息') }}</button>
                        <button v-else-if="hasPendingSentRequest(item.id)" class="person-btn person-btn-disabled" disabled>{{ $ui('已申请') }}</button>
                        <button v-else class="person-btn person-btn-brand" @tap="openApplySheet(item)">{{ $ui('添加') }}</button>
                    </view>
                </view>
            </view>
        </scroll-view>

        <view v-if="showApplySheet" class="overlay" @tap="closeApplySheet">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">{{ $ui('发送好友申请') }}</text>
                    <button class="sheet-close" @tap="closeApplySheet">{{ $ui('关闭') }}</button>
                </view>
                <view class="sheet-profile">
                    <view class="avatar avatar-green large-avatar">
                        <image v-if="selectedUser?.avatar" class="avatar-image" :src="selectedUser.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(selectedUserName) }}</text>
                    </view>
                    <view class="sheet-profile-main">
                        <text class="headline sheet-user-name">{{ selectedUserName }}</text>
                        <text class="sheet-user-sub">@{{ selectedUser?.username }}</text>
                    </view>
                </view>
                <textarea v-model.trim="friendMessage" class="sheet-textarea" maxlength="100" auto-height :placeholder="$ui('我是...')" placeholder-class="field-placeholder" />
                <button class="sheet-submit" :disabled="submitting" @tap="submitFriendRequest">
                    {{ submitting ? $ui('发送中...') : $ui('发送申请') }}
                </button>
            </view>
        </view>
    </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import { conversationApi, friendRequestApi, userApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import AddFriendDialog from '@/components/AddFriendDialog.vue';
import { subscribeWebLayout } from '@/utils/webLayout.js';

export default {
    components: { AddFriendDialog },
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            desktopTarget: null,
            keyword: '',
            searchResults: [],
            sentRequests: [],
            searched: false,
            searching: false,
            searchTimer: null,
            showApplySheet: false,
            selectedUser: null,
            friendMessage: '你好，我想添加你为好友',
            submitting: false
        };
    },
    computed: {
        selectedUserName() {
            return this.selectedUser?.nickname || this.selectedUser?.username || translateUi('好友');
        }
    },
    onLoad(options = {}) {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(({ desktop }) => { this.desktop = desktop; });
        if (this.desktop) {
            const raw = uni.getStorageSync('friendAddTargetPayload');
            if (raw) {
                try { this.desktopTarget = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { this.desktopTarget = null; }
                uni.removeStorageSync('friendAddTargetPayload');
            }
            return;
        }
        // #endif
        this.consumeDetailTarget(options.targetUserId);
    },
    onShow() {
        this.loadFriendRequests();
    },
    onUnload() {
        this.stopWebLayout?.();
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
        }
    },
    methods: {
        openDialogConversation(conversation) {
            uni.navigateTo({ url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(conversation.title || '聊天')}` });
        },
        async loadFriendRequests() {
            try {
                const data = await friendRequestApi.getMine();
                this.sentRequests = data?.sentRequests || [];
            } catch (error) {
                console.error('加载好友申请失败', error);
            }
        },
        async consumeDetailTarget(targetUserId) {
            const raw = uni.getStorageSync('friendAddTargetPayload');
            if (!raw && !targetUserId) {
                return;
            }

            let target = {};
            try {
                target = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
            } catch (error) {
                target = {};
            }

            uni.removeStorageSync('friendAddTargetPayload');
            const userId = target.userId || target.contactUserId || target.id || targetUserId || '';
            if (!userId) {
                return;
            }

            this.keyword = target.username || target.nickname || '';
            await this.loadFriendRequests();

            const user = {
                ...target,
                id: userId,
                userId,
                username: target.username || '',
                nickname: target.nickname || target.alias || ''
            };

            if (user.isFriend) {
                this.searchResults = [user];
                this.searched = true;
                return;
            }

            this.searchResults = [user];
            this.searched = true;
            if (!this.hasPendingSentRequest(user.id)) {
                this.openApplySheet(user);
            }
        },
        handleKeywordInput() {
            if (this.searchTimer) {
                clearTimeout(this.searchTimer);
            }
            if (!this.keyword) {
                this.searchResults = [];
                this.searched = false;
                return;
            }
            this.searchTimer = setTimeout(() => this.searchUsers(), 260);
        },
        async searchUsers() {
            if (!this.keyword || this.searching) {
                return;
            }
            this.searching = true;
            this.searched = true;
            try {
                this.searchResults = await userApi.search(this.keyword, 20);
                await this.loadFriendRequests();
            } catch (error) {
                showToast(error.message || '搜索失败');
            } finally {
                this.searching = false;
            }
        },
        hasPendingSentRequest(userId) {
            return this.sentRequests.some((item) => item.receiverId === userId && item.status === 0);
        },
        openApplySheet(user) {
            this.selectedUser = user;
            this.friendMessage = '你好，我想添加你为好友';
            this.showApplySheet = true;
        },
        closeApplySheet() {
            this.showApplySheet = false;
        },
        async submitFriendRequest() {
            if (!this.selectedUser || this.submitting) {
                return;
            }
            this.submitting = true;
            try {
                await friendRequestApi.send({
                    receiverId: this.selectedUser.id,
                    message: this.friendMessage
                });
                await this.loadFriendRequests();
                this.searchResults = this.searchResults.map((item) => item.id === this.selectedUser.id ? { ...item } : item);
                this.closeApplySheet();
                showToast('好友申请已发送');
            } catch (error) {
                showToast(error.message || '发送失败');
            } finally {
                this.submitting = false;
            }
        },
        async startPrivateChat(item) {
            try {
                const conversation = await conversationApi.createPrivate(item.id);
                const conversationId = conversation?.id || conversation?.conversationId || conversation?.data?.id || '';
                if (!conversationId) {
                    throw new Error('创建会话失败');
                }

                uni.navigateTo({ url: `/pages/chat/chat?id=${conversationId}&title=${encodeURIComponent(item.nickname || item.username || '聊天')}` });
            } catch (error) {
                showToast(error.message || '创建会话失败');
            }
        },
        openUserDetail(user) {
            uni.setStorageSync('userDetailPayload', JSON.stringify(user || {}));
            uni.navigateTo({ url: '/pages/user/detail/detail' });
        },
        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        },
        goBack() {
            uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/contacts/contacts' }) });
        }
    }
};
</script>

<style lang="scss" scoped>
@use "../../contacts/directory" as directory;

@include directory.canvas;
@include directory.navigation;
@include directory.scroller;
@include directory.search;

.result-list {
    @include directory.card;
}

.person-row,
.sheet-profile {
    display: flex;
    align-items: center;
    gap: 16rpx;
}

.person-row {
    min-height: 112rpx;
    padding: 12rpx 18rpx;
}

.person-row + .person-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.avatar {
    @include directory.avatar;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.person-main,
.sheet-profile-main {
    flex: 1;
    min-width: 0;
}

.person-name,
.person-sub,
.sheet-user-name,
.sheet-user-sub {
    @include directory.ellipsis;
}

.person-name,
.sheet-user-name {
    font-size: 29rpx;
}

.person-sub,
.sheet-user-sub {
    margin-top: 4rpx;
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.person-btn {
    min-width: 120rpx;
    min-height: 58rpx;
    padding: 0 14rpx;
    flex: 0 0 auto;
    border-radius: 10rpx;
    font-size: 24rpx;
    line-height: 58rpx;
}

.person-btn-brand,
.sheet-submit {
    background: var(--wx-brand);
    color: var(--wx-on-brand);
}

.person-btn-soft {
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
}

.person-btn-disabled {
    background: var(--wx-card-muted);
    color: var(--wx-text-3);
}

.empty-card {
    padding: 56rpx 24rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}

.overlay {
    position: fixed;
    inset: 0;
    z-index: 20;
    padding: 0 22rpx calc(22rpx + env(safe-area-inset-bottom));
    display: flex;
    align-items: flex-end;
    background: var(--wx-overlay);
}

.sheet-card {
    @include directory.card;
    width: 100%;
    max-width: 520px;
    margin: 0 auto;
    padding: 24rpx 26rpx 26rpx;
    border-color: var(--wx-line);
    box-shadow: var(--wx-shadow);
}

.sheet-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14rpx;
}

.sheet-title {
    font-size: 31rpx;
}

.sheet-close {
    min-height: 60rpx;
    padding: 0 8rpx;
    color: var(--wx-link);
    font-size: 25rpx;
    line-height: 60rpx;
}

.sheet-profile {
    margin-bottom: 18rpx;
}

.large-avatar {
    width: 80rpx;
    height: 80rpx;
    flex-basis: 80rpx;
}

.sheet-textarea {
    @include directory.field;
    width: 100%;
    min-height: 110rpx;
    margin-bottom: 22rpx;
    padding: 16rpx 20rpx;
    font-size: 27rpx;
    line-height: 1.5;
}

.sheet-submit {
    width: 100%;
    min-height: 78rpx;
    border-radius: 13rpx;
    font-size: 28rpx;
    font-weight: 600;
    line-height: 78rpx;
}

.sheet-submit[disabled] {
    opacity: 0.6;
}
</style>
