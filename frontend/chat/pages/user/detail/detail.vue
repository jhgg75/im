<template>
    <view class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <view class="top-bar">
            <button class="back-btn" aria-label="返回" @tap="goBack"></button>
            <text class="headline title">详细资料</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="detail-content">
            <view class="profile-card">
                <view class="avatar">
                    <image v-if="user.avatar" class="avatar-image" :src="user.avatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(displayName) }}</text>
                </view>
                <view class="profile-main">
                    <text class="headline name">{{ displayName }}</text>
                    <text class="sub">账号：{{ user.username || '-' }}</text>
                </view>
            </view>

            <view class="info-list">
                <view class="info-row">
                    <text class="label">昵称</text>
                    <text class="value">{{ user.nickname || user.username || '-' }}</text>
                </view>
                <view v-if="user.alias" class="info-row">
                    <text class="label">备注</text>
                    <text class="value">{{ user.alias }}</text>
                </view>
            </view>

            <view v-if="isSelf" class="self-tip">个人资料</view>
            <button v-else-if="isFriend" class="primary-btn" :loading="startingChat" @tap="startPrivateChat">发消息</button>
            <button v-else-if="hasPendingRequest" class="disabled-btn" disabled>已发送申请</button>
            <button v-else-if="targetUserId" class="primary-btn" @tap="goAddFriendPage">添加到通讯录</button>

            <view v-if="!profileReady && targetUserId && !isSelf" class="loading-tip">正在同步关系...</view>
            <view v-if="isSelf" class="info-list self-list">
                <view class="info-row">
                    <text class="label">账号</text>
                    <text class="value">{{ user.username || '-' }}</text>
                </view>
                <view class="info-row">
                    <text class="label">头像</text>
                    <text class="value">已同步</text>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { contactApi, conversationApi, friendRequestApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 0,
            user: {},
            currentUserId: '',
            startingChat: false,
            contacts: [],
            sentRequests: [],
            profileReady: false
        };
    },
    computed: {
        displayName() {
            return this.user.alias || this.user.nickname || this.user.username || '用户';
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
            if (!this.targetUserId || this.targetUserId === this.currentUserId) {
                this.profileReady = true;
                return;
            }

            try {
                const contacts = await contactApi.getMine();
                this.contacts = contacts || [];
                const contact = (contacts || []).find((item) => item.contactUserId === this.targetUserId || item.userId === this.targetUserId || item.id === this.targetUserId);
                if (contact) {
                    this.user = {
                        ...this.user,
                        ...contact,
                        id: contact.contactUserId || contact.userId || this.targetUserId,
                        userId: contact.contactUserId || contact.userId || this.targetUserId,
                        avatar: contact.avatar || this.user.avatar,
                        username: contact.username || this.user.username,
                        nickname: contact.nickname || this.user.nickname,
                        alias: contact.alias || this.user.alias,
                        isFriend: true
                    };
                }
            } catch (error) {
                console.error('同步联系人详情失败', error);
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
            return (name || '?').slice(0, 1).toUpperCase();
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
