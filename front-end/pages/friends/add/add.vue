<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="back-btn" @tap="goBack"><text>‹</text></view>
            <text class="headline title">添加朋友</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="search-box">
            <view class="search-inner">
                <text class="search-icon">⌕</text>
                <input
                    v-model.trim="keyword"
                    class="search-input"
                    placeholder="微信号/用户名/昵称"
                    confirm-type="search"
                    focus
                    @input="handleKeywordInput"
                    @confirm="searchUsers"
                />
            </view>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view v-if="searching" class="empty-card">搜索中...</view>
            <view v-else-if="searched && !searchResults.length" class="empty-card">没有找到相关用户</view>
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
                <button v-if="item.isFriend" class="person-btn person-btn-soft" @tap="startPrivateChat(item)">发消息</button>
                <button v-else-if="hasPendingSentRequest(item.id)" class="person-btn person-btn-disabled" disabled>已申请</button>
                <button v-else class="person-btn person-btn-brand" @tap="openApplySheet(item)">添加</button>
            </view>
        </scroll-view>

        <view v-if="showApplySheet" class="overlay" @tap="closeApplySheet">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">发送好友申请</text>
                    <text class="sheet-close" @tap="closeApplySheet">关闭</text>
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
                <textarea v-model.trim="friendMessage" class="sheet-textarea" maxlength="100" auto-height placeholder="我是..." />
                <button class="sheet-submit" :disabled="submitting" @tap="submitFriendRequest">
                    {{ submitting ? '发送中...' : '发送申请' }}
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import { conversationApi, friendRequestApi, userApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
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
            return this.selectedUser?.nickname || this.selectedUser?.username || '好友';
        }
    },
    onLoad(options = {}) {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 24;
        this.consumeDetailTarget(options.targetUserId);
    },
    onShow() {
        this.loadFriendRequests();
    },
    onUnload() {
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
        }
    },
    methods: {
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
.search-box { padding: 14rpx 20rpx 18rpx; background: #ededed; }
.search-inner, .sheet-profile { display: flex; align-items: center; background: #fff; }
.search-inner { height: 72rpx; padding: 0 22rpx; border-radius: 10rpx; }
.search-icon { margin-right: 14rpx; color: #999; font-size: 32rpx; }
.search-input { flex: 1; height: 72rpx; font-size: 27rpx; }
.content-scroll { height: calc(100vh - 182rpx); }
.person-row { min-height: 112rpx; padding: 0 28rpx; display: flex; align-items: center; background: #fff; border-bottom: 1rpx solid #eee; }
.avatar { width: 78rpx; height: 78rpx; margin-right: 20rpx; border-radius: 12rpx; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 30rpx; overflow: hidden; }
.avatar-image { width: 100%; height: 100%; }
.avatar-green { background: linear-gradient(180deg, #6bd88f, #39c36d); }
.person-main, .sheet-profile-main { flex: 1; min-width: 0; }
.person-name, .person-sub, .sheet-user-name, .sheet-user-sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.person-name { font-size: 30rpx; }
.person-sub, .sheet-user-sub { color: #888; font-size: 23rpx; }
.person-btn { width: 132rpx; height: 60rpx; border-radius: 12rpx; font-size: 24rpx; line-height: 60rpx; }
.person-btn-brand, .sheet-submit { background: #07c160; color: #fff; }
.person-btn-soft { background: #f1f7f3; color: #07c160; }
.person-btn-disabled { background: #edf0f4; color: #9ca4b2; }
.empty-card { padding: 90rpx 24rpx; color: #888; text-align: center; font-size: 26rpx; }
.overlay { position: fixed; inset: 0; z-index: 20; background: rgba(0,0,0,.26); display: flex; align-items: flex-end; padding: 0 18rpx calc(124rpx + env(safe-area-inset-bottom)); }
.sheet-card { width: 100%; max-width: 710rpx; margin: 0 auto; padding: 28rpx 24rpx; border-radius: 32rpx; background: #f7f7f7; }
.sheet-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 22rpx; }
.sheet-title { font-size: 32rpx; }
.sheet-close { color: #576b95; font-size: 26rpx; }
.sheet-profile { margin-bottom: 22rpx; padding: 20rpx; border-radius: 20rpx; }
.large-avatar { width: 90rpx; height: 90rpx; }
.sheet-textarea { width: 100%; min-height: 112rpx; margin-bottom: 22rpx; padding: 18rpx 20rpx; border-radius: 18rpx; background: #fff; font-size: 28rpx; line-height: 1.6; }
.sheet-submit { width: 100%; height: 86rpx; border-radius: 12rpx; font-size: 24rpx; line-height: 86rpx; }
.sheet-submit[disabled] { background: #b7dcbf; }
</style>
