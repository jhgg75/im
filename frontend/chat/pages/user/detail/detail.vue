<template>
    <view class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <view class="top-bar">
            <button class="back-btn" :aria-label="$ui('返回')" @tap="goBack"></button>
            <text class="headline title">{{ $ui('详细资料') }}</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="detail-content">
            <LoadingSkeleton v-if="!profileReady && !profileError && !user.username" variant="profile" :rows="1" :label="$ui('正在加载用户资料')" />
            <view v-else class="profile-card">
                <view class="avatar">
                    <image v-if="user.avatar" class="avatar-image" :src="user.avatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(displayName) }}</text>
                </view>
                <view class="profile-main">
                    <text class="headline name">{{ displayName }}</text>
                    <CopyableAccount :account="user.username || ''" />
                    <AccountProviderBadge :providers="user.externalProviders || []" />
                </view>
            </view>

            <view class="info-list">
                <view v-if="profileRegion" class="info-row"><text class="label">{{ $ui('地区') }}</text><text class="value">{{ profileRegion }}</text></view>
                <view class="info-row">
                    <text class="label">{{ $ui('昵称') }}</text>
                    <text class="value">{{ user.nickname || user.username || '-' }}</text>
                </view>
                <view v-if="user.alias" class="info-row">
                    <text class="label">{{ $ui('备注') }}</text>
                    <text class="value">{{ user.alias }}</text>
                </view>
            </view>

            <view v-if="profileError" class="loading-tip" role="alert">{{ $ui(profileError) }}<button @tap="syncContactProfile">{{ $ui('重新加载') }}</button></view>

            <LoadingSkeleton v-if="!profileReady && targetUserId && !isSelf && !profileError" variant="form" :rows="2" :label="$ui('正在加载用户关系')" />
            <view v-else-if="isSelf" class="self-tip">{{ $ui('个人资料') }}</view>
            <button v-else-if="isFriend" class="primary-btn" :loading="startingChat" @tap="startPrivateChat">{{ $ui('发消息') }}</button>
            <button v-else-if="hasPendingRequest" class="disabled-btn" disabled>{{ $ui('已发送申请') }}</button>
            <button v-else-if="targetUserId" class="primary-btn" @tap="goAddFriendPage">{{ $ui('添加到通讯录') }}</button>

            <view v-if="isSelf" class="info-list self-list">
                <view class="info-row">
                    <text class="label">{{ $ui('账号') }}</text>
                    <CopyableAccount :account="user.username || ''" label="" />
                </view>
                <view class="info-row">
                    <text class="label">{{ $ui('头像') }}</text>
                    <text class="value">{{ $ui('已同步') }}</text>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { translateUi } from '@/utils/i18n.js';

import { userApi, conversationApi, friendRequestApi } from '@/utils/api.js';
import CopyableAccount from '@/components/CopyableAccount.vue';
import AccountProviderBadge from '@/components/AccountProviderBadge.vue';
import { avatarInitial, formatProfileRegion } from '@/utils/userProfile.js';
import { getUserInfo, showToast } from '@/utils/request.js';

export default {
    components: { CopyableAccount, AccountProviderBadge },
    data() {
        return {
            statusBarHeight: 0,
            user: {},
            currentUserId: '',
            startingChat: false,
            contacts: [],
            sentRequests: [],
            profileReady: false,
            profileError: ''
        };
    },
    computed: {
        profileRegion() { return formatProfileRegion(this.user); },
        displayName() {
            return this.user.alias || this.user.nickname || this.user.username || translateUi('用户');
        },
        targetUserId() {
            return this.user.contactUserId || this.user.userId || this.user.id || '';
        },
        isSelf() {
            return !!this.targetUserId && this.targetUserId === this.currentUserId;
        },
        canStartPrivateChat() {
            return !!this.targetUserId && this.targetUserId !== this.currentUserId;
        },
        isFriend() {
            return !!this.user.isFriend || this.contacts.some((item) => item.contactUserId === this.targetUserId || item.userId === this.targetUserId);
        },
        hasPendingRequest() {
            return this.sentRequests.some((item) => item.receiverId === this.targetUserId && item.status === 0);
        }
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        const currentUser = getUserInfo() || {};
        this.currentUserId = currentUser.id || currentUser.userId || '';
        const raw = uni.getStorageSync('userDetailPayload');
        try {
            this.user = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
        } catch (error) {
            this.user = {};
        }
        this.syncContactProfile();
        this.loadFriendRequests();
    },
    methods: {
        async syncContactProfile() {
            if (!this.targetUserId) {
                this.profileReady = true;
                return;
            }

            try {
                this.profileError = '';
                const profile = await userApi.getProfileCard(this.targetUserId);
                this.user = { ...this.user, ...profile };
            } catch (error) {
                this.profileError = error.message || '资料加载失败';
            } finally {
                this.profileReady = true;
            }
        },
        async loadFriendRequests() {
            if (!this.targetUserId || this.targetUserId === this.currentUserId) {
                return;
            }

            try {
                const data = await friendRequestApi.getMine();
                this.sentRequests = data?.sentRequests || [];
            } catch (error) {
                console.error('加载好友申请失败', error);
            }
        },
        goAddFriendPage() {
            uni.setStorageSync('friendAddTargetPayload', JSON.stringify({
                ...this.user,
                id: this.targetUserId,
                userId: this.targetUserId
            }));
            uni.navigateTo({
                url: `/pages/friends/add/add?targetUserId=${encodeURIComponent(this.targetUserId)}`
            });
        },
        async startPrivateChat() {
            if (!this.canStartPrivateChat || !this.isFriend || this.startingChat) {
                return;
            }

            this.startingChat = true;
            try {
                const conversation = await conversationApi.createPrivate(this.targetUserId);
                const conversationId = conversation?.id || conversation?.conversationId || conversation?.data?.id || '';
                if (!conversationId) {
                    throw new Error('创建会话失败');
                }

                uni.$emit('conversation-refresh');
                uni.redirectTo({ url: `/pages/chat/chat?id=${conversationId}&title=${encodeURIComponent(this.displayName)}` });
            } catch (error) {
                showToast(error.message || '创建会话失败');
            } finally {
                this.startingChat = false;
            }
        },
        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        },
        goBack() {
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
@use "../../contacts/directory" as directory;

@include directory.canvas;
@include directory.navigation;

.detail-content {
    width: 100%;
    max-width: 620px;
    margin: 0 auto;
    padding: 24rpx 32rpx;
}

.profile-card,
.info-list {
    @include directory.card;
    margin-bottom: 18rpx;
}

.profile-card {
    padding: 24rpx;
    display: flex;
    align-items: center;
    gap: 18rpx;
}

.avatar {
    @include directory.avatar(112rpx);
    border-radius: 18rpx;
    font-size: 43rpx;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.profile-main {
    min-width: 0;
    flex: 1;
}

.name,
.sub,
.value {
    @include directory.ellipsis;
}

.name {
    font-size: 38rpx;
}

.sub {
    margin-top: 8rpx;
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.info-row {
    min-height: 90rpx;
    padding: 0 24rpx;
    display: flex;
    align-items: center;
    gap: 12rpx;
}

.info-row + .info-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.label {
    flex: 0 0 124rpx;
    font-size: 28rpx;
}

.value {
    min-width: 0;
    flex: 1;
    color: var(--wx-text-2);
    font-size: 27rpx;
    text-align: right;
}

.primary-btn,
.disabled-btn {
    min-height: 82rpx;
    margin-top: 22rpx;
    border-radius: 13rpx;
    font-size: 29rpx;
    font-weight: 600;
    line-height: 82rpx;
}

.primary-btn {
    background: var(--wx-brand);
    color: var(--wx-on-brand);
}

.disabled-btn {
    background: var(--wx-card-muted);
    color: var(--wx-text-3);
}

.self-tip,
.loading-tip {
    margin: 24rpx 2rpx 12rpx;
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.loading-tip {
    text-align: center;
}
</style>
