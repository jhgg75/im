<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="back-btn" @tap="goBack"><text>‹</text></view>
            <text class="headline title">详细资料</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="profile-card">
            <view class="avatar">
                <image v-if="user.avatar" class="avatar-image" :src="user.avatar" mode="aspectFill" />
                <text v-else>{{ getAvatarText(displayName) }}</text>
            </view>
            <view class="profile-main">
                <text class="headline name">{{ displayName }}</text>
                <text class="sub">微信号：{{ user.username || '-' }}</text>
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
</template>

<script>
import { contactApi, conversationApi, friendRequestApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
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
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 24;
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
.page-shell { min-height: 100vh; background: #ededed; }
.top-bar { height: 92rpx; padding: 0 24rpx; display: flex; align-items: center; justify-content: space-between; background: #ededed; }
.back-btn, .right-placeholder { width: 72rpx; }
.back-btn text { color: #111; font-family: Arial, sans-serif; font-size: 58rpx; font-weight: 300; line-height: 1; }
.title { font-size: 34rpx; }
.profile-card { margin: 18rpx 0; padding: 34rpx 32rpx; display: flex; align-items: center; background: #fff; }
.avatar { width: 126rpx; height: 126rpx; margin-right: 26rpx; border-radius: 14rpx; background: linear-gradient(180deg, #6bd88f, #39c36d); display: flex; align-items: center; justify-content: center; color: #fff; font-size: 44rpx; overflow: hidden; }
.avatar-image { width: 100%; height: 100%; }
.profile-main { flex: 1; min-width: 0; }
.name, .sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name { color: #111; font-size: 38rpx; }
.sub { margin-top: 12rpx; color: #888; font-size: 25rpx; }
.info-list { margin-bottom: 42rpx; background: #fff; }
.self-list { margin-top: 20rpx; }
.info-row { min-height: 104rpx; padding: 0 32rpx; display: flex; align-items: center; border-bottom: 1rpx solid #eee; }
.info-row:last-child { border-bottom: 0; }
.label { width: 150rpx; color: #111; font-size: 30rpx; }
.value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #888; text-align: right; font-size: 28rpx; }
.primary-btn, .disabled-btn { width: calc(100% - 56rpx); height: 88rpx; margin: 0 28rpx; border-radius: 12rpx; font-size: 30rpx; line-height: 88rpx; }
.primary-btn { background: #07c160; color: #fff; }
.disabled-btn { background: #dfe3e8; color: #8a929f; }
.self-tip, .loading-tip { margin: 0 28rpx; color: #888; text-align: center; font-size: 26rpx; }
.loading-tip { margin-top: 20rpx; }
</style>
