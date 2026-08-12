<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="back-btn" @tap="goBack"><text>‹</text></view>
            <text class="headline title">新的朋友</text>
            <view class="right-placeholder"></view>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view v-if="loading" class="empty-card">正在加载...</view>
            <view v-else-if="!receivedRequests.length && !sentRequests.length" class="empty-card">暂时没有新的好友动态</view>

            <view v-if="receivedRequests.length" class="section-title">收到的申请</view>
            <view v-for="item in receivedRequests" :key="item.id" class="person-row">
                <view class="avatar avatar-amber" @tap="openUserDetail(requestUser(item, 'sender'))">
                    <image v-if="item.senderAvatar" class="avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(item.senderNickname || item.senderUsername) }}</text>
                </view>
                <view class="person-main" @tap="openUserDetail(requestUser(item, 'sender'))">
                    <text class="headline person-name">{{ item.senderNickname || item.senderUsername }}</text>
                    <text class="person-sub">{{ item.message || '请求添加你为朋友' }}</text>
                </view>
                <view v-if="item.status === 0" class="request-actions">
                    <button class="mini-btn mini-btn-plain" :disabled="requestLoadingId === item.id" @tap="rejectRequest(item)">拒绝</button>
                    <button class="mini-btn mini-btn-brand" :disabled="requestLoadingId === item.id" @tap="acceptRequest(item)">接受</button>
                </view>
                <text v-else class="request-status">{{ resolveRequestStatus(item.status) }}</text>
            </view>

            <view v-if="sentRequests.length" class="section-title">我发出的申请</view>
            <view v-for="item in sentRequests" :key="`sent-${item.id}`" class="person-row">
                <view class="avatar avatar-gray" @tap="openUserDetail(requestUser(item, 'receiver'))">
                    <image v-if="item.receiverAvatar" class="avatar-image" :src="item.receiverAvatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(item.receiverNickname || item.receiverUsername || '友') }}</text>
                </view>
                <view class="person-main" @tap="openUserDetail(requestUser(item, 'receiver'))">
                    <text class="headline person-name">{{ item.receiverNickname || item.receiverUsername || '好友申请' }}</text>
                    <text class="person-sub">{{ item.message || '等待对方通过' }}</text>
                </view>
                <text class="request-status">{{ resolveRequestStatus(item.status) }}</text>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { friendRequestApi, contactApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            loading: false,
            requestLoadingId: '',
            receivedRequests: [],
            sentRequests: []
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 24;
    },
    onShow() {
        this.loadRequests();
    },
    methods: {
        async loadRequests() {
            this.loading = true;
            try {
                const data = await friendRequestApi.getMine();
                this.receivedRequests = data?.receivedRequests || [];
                this.sentRequests = data?.sentRequests || [];
                await this.syncBadges();
            } catch (error) {
                showToast(error.message || '加载失败');
            } finally {
                this.loading = false;
            }
        },
        async syncBadges() {
            try {
                const stats = await friendRequestApi.getStats();
                syncTabBarBadges({ pendingFriendCount: stats?.pendingReceivedCount || 0 });
            } catch (error) {
                console.error('同步好友徽标失败', error);
            }
        },
        async acceptRequest(item) {
            this.requestLoadingId = item.id;
            try {
                await friendRequestApi.accept({
                    requestId: item.id,
                    remarkAlias: ''
                });
                await Promise.all([this.loadRequests(), contactApi.getMine()]);
                uni.$emit('contacts-refresh');
                showToast('已添加为好友', 'success');
            } catch (error) {
                showToast(error.message || '处理失败');
            } finally {
                this.requestLoadingId = '';
            }
        },
        async rejectRequest(item) {
            this.requestLoadingId = item.id;
            try {
                await friendRequestApi.reject({ requestId: item.id });
                await this.loadRequests();
                showToast('已拒绝');
            } catch (error) {
                showToast(error.message || '处理失败');
            } finally {
                this.requestLoadingId = '';
            }
        },
        requestUser(item, side) {
            if (side === 'sender') {
                return { id: item.senderId, username: item.senderUsername, nickname: item.senderNickname, avatar: item.senderAvatar };
            }
            return { id: item.receiverId, username: item.receiverUsername, nickname: item.receiverNickname, avatar: item.receiverAvatar };
        },
        openUserDetail(user) {
            uni.setStorageSync('userDetailPayload', JSON.stringify(user || {}));
            uni.navigateTo({ url: '/pages/user/detail/detail' });
        },
        resolveRequestStatus(status) {
            return ({ 0: '等待通过', 1: '已通过', 2: '已拒绝', 3: '已忽略' })[status] || '等待通过';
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
.content-scroll { height: calc(100vh - 92rpx); }
.section-title { padding: 24rpx 28rpx 12rpx; color: #8a8a8a; font-size: 24rpx; }
.person-row { min-height: 118rpx; padding: 0 28rpx; display: flex; align-items: center; background: #fff; border-bottom: 1rpx solid #eeeeee; }
.avatar { width: 78rpx; height: 78rpx; margin-right: 20rpx; border-radius: 12rpx; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 30rpx; overflow: hidden; }
.avatar-image { width: 100%; height: 100%; }
.avatar-amber { background: linear-gradient(180deg, #f9c76c, #f2a64d); }
.avatar-gray { background: linear-gradient(180deg, #c5ccd8, #a5afbf); }
.person-main { flex: 1; min-width: 0; }
.person-name, .person-sub { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.person-name { font-size: 30rpx; }
.person-sub, .request-status { color: #888; font-size: 24rpx; }
.request-actions { display: flex; gap: 12rpx; }
.mini-btn { min-width: 92rpx; height: 54rpx; padding: 0 16rpx; border-radius: 10rpx; font-size: 24rpx; line-height: 54rpx; }
.mini-btn-plain { background: #f0f1f4; color: #333; }
.mini-btn-brand { background: #07c160; color: #fff; }
.empty-card { padding: 80rpx 24rpx; color: #888; text-align: center; font-size: 26rpx; }
</style>
