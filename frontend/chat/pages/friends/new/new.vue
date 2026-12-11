<template>
    <view class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <view class="top-bar">
            <button class="back-btn" :aria-label="$ui('返回')" @tap="goBack"></button>
            <text class="headline title">{{ $ui('新的朋友') }}</text>
            <button class="add-link" @tap="goAddFriend">{{ $ui('添加朋友') }}</button>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view class="search-box">
                <button class="search-inner search-link" @tap="goAddFriend">
                    <view class="search-icon" aria-hidden="true"></view>
                    <text>{{ $ui('搜索用户') }}</text>
                </button>
            </view>

            <view class="scroll-content">
                <view class="phone-row" @tap="showComingSoon('添加手机联系人')">
                    <text class="phone-icon"></text>
                    <text>{{ $ui('添加手机联系人') }}</text>
                </view>

                <LoadingSkeleton v-if="loading && !receivedRequests.length && !sentRequests.length" :label="$ui('正在加载好友申请')" :rows="5" />
                <view v-else-if="requestsError" class="empty-card" role="alert"><text>{{ requestsError }}</text><button @tap="loadRequests">{{ $ui('重新加载') }}</button></view>
                <view v-else-if="!receivedRequests.length && !sentRequests.length" class="empty-card">{{ $ui('暂时没有新的好友动态') }}</view>

                <view v-if="receivedRequests.length" class="section-title">{{ $ui('收到的申请') }}</view>
                <view v-if="receivedRequests.length" class="request-list">
                    <view v-for="item in receivedRequests" :key="item.id" class="person-row">
                        <view class="avatar avatar-amber" @tap="openUserDetail(requestUser(item, 'sender'))">
                            <image v-if="item.senderAvatar" class="avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(item.senderNickname || item.senderUsername) }}</text>
                        </view>
                        <view class="person-main" @tap="openUserDetail(requestUser(item, 'sender'))">
                            <text class="headline person-name">{{ item.senderNickname || item.senderUsername }}</text>
                            <text class="person-sub">{{ item.message || $ui('请求添加你为朋友') }}</text>
                        </view>
                        <view v-if="item.status === 0" class="request-actions">
                            <button class="mini-btn mini-btn-plain" :disabled="requestLoadingId === item.id" @tap="rejectRequest(item)">{{ $ui('拒绝') }}</button>
                            <button class="mini-btn mini-btn-brand" :disabled="requestLoadingId === item.id" @tap="acceptRequest(item)">{{ $ui('接受') }}</button>
                        </view>
                        <text v-else class="request-status">{{ resolveRequestStatus(item.status) }}</text>
                    </view>
                </view>

                <view v-if="sentRequests.length" class="section-title">{{ $ui('我发出的申请') }}</view>
                <view v-if="sentRequests.length" class="request-list">
                    <view v-for="item in sentRequests" :key="`sent-${item.id}`" class="person-row">
                        <view class="avatar avatar-gray" @tap="openUserDetail(requestUser(item, 'receiver'))">
                            <image v-if="item.receiverAvatar" class="avatar-image" :src="item.receiverAvatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(item.receiverNickname || item.receiverUsername || $ui('友')) }}</text>
                        </view>
                        <view class="person-main" @tap="openUserDetail(requestUser(item, 'receiver'))">
                            <text class="headline person-name">{{ item.receiverNickname || item.receiverUsername || $ui('好友申请') }}</text>
                            <text class="person-sub">{{ item.message || $ui('等待对方通过') }}</text>
                        </view>
                        <text class="request-status">{{ resolveRequestStatus(item.status) }}</text>
                    </view>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import { friendRequestApi, contactApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';

export default {
    data() {
        return {
            statusBarHeight: 0,
            loading: false,
            requestsError: '',
            requestLoadingId: '',
            receivedRequests: [],
            sentRequests: []
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
    },
    onShow() {
        this.loadRequests();
    },
    methods: {
        async loadRequests() {
            this.loading = true;
            this.requestsError = '';
            try {
                const data = await friendRequestApi.getMine();
                this.receivedRequests = data?.receivedRequests || [];
                this.sentRequests = data?.sentRequests || [];
                syncTabBarBadges({ pendingFriendCount: data?.totalPendingReceived || 0 });
            } catch (error) {
                this.requestsError = error.message || '加载好友申请失败';
                showToast(error.message || '加载失败');
            } finally {
                this.loading = false;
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
            return ({ 0: translateUi('等待通过'), 1: translateUi('已通过'), 2: translateUi('已拒绝'), 3: translateUi('已忽略') })[status] || translateUi('等待通过');
        },
        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        },
        goBack() {
            uni.navigateBack();
        },
        goAddFriend() {
            uni.navigateTo({ url: '/pages/friends/add/add' });
        },
        showComingSoon(name) {
            showToast(`${name}暂未开放`);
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

.add-link {
    justify-self: end;
    min-height: 62rpx;
    color: var(--wx-brand-deep);
    font-size: 25rpx;
    font-weight: 600;
    line-height: 62rpx;
}

.search-link {
    width: 100%;
    font-size: 27rpx;
    line-height: 1.35;
    text-align: left;
}

.search-link:active,
.phone-row:active {
    background: var(--wx-pressed);
}

.phone-row,
.request-list {
    @include directory.card;
}

.phone-row {
    min-height: 96rpx;
    padding: 13rpx 20rpx;
    display: flex;
    align-items: center;
    gap: 16rpx;
    color: var(--wx-text);
    font-size: 27rpx;
}

.phone-icon {
    position: relative;
    width: 24rpx;
    height: 39rpx;
    flex: 0 0 24rpx;
    border: 3rpx solid var(--wx-brand-deep);
    border-radius: 6rpx;
}

.phone-icon::after {
    content: '';
    position: absolute;
    bottom: 3rpx;
    left: 50%;
    width: 6rpx;
    height: 3rpx;
    border-radius: 3rpx;
    background: var(--wx-brand-deep);
    transform: translateX(-50%);
}

.section-title {
    padding: 26rpx 2rpx 12rpx;
    color: var(--wx-text-2);
    font-size: 25rpx;
    font-weight: 600;
}

.person-row {
    min-height: 108rpx;
    padding: 12rpx 18rpx;
    display: flex;
    align-items: center;
    gap: 14rpx;
}

.person-row + .person-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.avatar {
    @include directory.avatar(68rpx);
}

.avatar-gray {
    background: var(--wx-card-muted);
    color: var(--wx-text-2);
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.person-main {
    min-width: 0;
    flex: 1;
}

.person-name,
.person-sub {
    @include directory.ellipsis;
}

.person-name {
    font-size: 28rpx;
}

.person-sub,
.request-status {
    color: var(--wx-text-2);
    font-size: 24rpx;
}

.person-sub {
    margin-top: 4rpx;
}

.request-status {
    flex: 0 0 auto;
}

.request-actions {
    display: flex;
    gap: 9rpx;
}

.mini-btn {
    min-width: 76rpx;
    min-height: 54rpx;
    padding: 0 10rpx;
    border-radius: 10rpx;
    font-size: 23rpx;
    line-height: 54rpx;
}

.mini-btn-plain {
    background: var(--wx-card-muted);
    color: var(--wx-text);
}

.mini-btn-brand {
    background: var(--wx-brand);
    color: var(--wx-on-brand);
}

.mini-btn[disabled] {
    opacity: 0.6;
}

.empty-card {
    padding: 54rpx 24rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}
</style>
