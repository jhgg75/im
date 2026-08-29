<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="back-btn" @tap="goBack"><text>‹</text></view>
            <text class="headline title">群聊</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="search-box" @tap="focusSearch">
            <view class="search-inner">
                <text class="search-icon">⌕</text>
                <input
                    v-model.trim="keyword"
                    class="search-input"
                    placeholder="搜索群聊"
                    confirm-type="search"
                    :focus="searchFocused"
                    @blur="searchFocused = false"
                />
            </view>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view class="action-row" @tap="createGroup">
                <view class="group-avatar create-avatar">
                    <text>+</text>
                </view>
                <view class="group-main">
                    <text class="headline group-name">发起群聊</text>
                </view>
            </view>

            <view v-if="loading" class="empty-card">正在加载群聊...</view>
            <view v-else-if="!filteredGroups.length" class="empty-card">{{ keyword ? '没有找到相关群聊' : '暂无群聊' }}</view>

            <view v-else class="group-list">
                <view
                    v-for="item in filteredGroups"
                    :key="item.id"
                    class="group-row"
                    @tap="openGroup(item)"
                >
                    <view class="group-avatar">
                        <image v-if="item.avatar" class="group-avatar-image" :src="item.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.title) }}</text>
                    </view>
                    <view class="group-main">
                        <text class="headline group-name">{{ item.title || '群聊' }}</text>
                    </view>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { conversationApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            keyword: '',
            searchFocused: false,
            groups: [],
            loading: false
        };
    },
    computed: {
        filteredGroups() {
            const keyword = this.keyword.trim().toLowerCase();
            if (!keyword) {
                return this.groups;
            }

            return this.groups.filter((item) => (item.title || '').toLowerCase().includes(keyword));
        }
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 24;
        this.handleConversationRefresh = this.handleConversationRefresh.bind(this);
        signalr.on('Reconnected', this.handleConversationRefresh);
        uni.$on('conversation-refresh', this.handleConversationRefresh);
    },
    onShow() {
        this.ensureRealtimeConnected();
        this.loadGroups();
    },
    onUnload() {
        signalr.off('Reconnected', this.handleConversationRefresh);
        uni.$off('conversation-refresh', this.handleConversationRefresh);
    },
    methods: {
        async ensureRealtimeConnected() {
            try {
                await signalr.start();
            } catch (error) {
                console.error('群聊列表实时连接失败', error);
            }
        },
        handleConversationRefresh() {
            this.loadGroups();
        },
        async loadGroups() {
            this.loading = true;
            try {
                const data = await conversationApi.getMine();
                this.groups = (data || []).filter((item) => Number(item.type) === 2);
            } catch (error) {
                console.error('加载群聊失败', error);
                showToast(error.message || '加载群聊失败');
            } finally {
                this.loading = false;
            }
        },
        openGroup(item) {
            uni.navigateTo({
                url: `/pages/chat/chat?id=${item.id}&title=${encodeURIComponent(item.title || '群聊')}`
            });
        },
        createGroup() {
            uni.navigateTo({
                url: '/pages/group/create/create'
            });
        },
        focusSearch() {
            this.searchFocused = false;
            this.$nextTick(() => {
                this.searchFocused = true;
            });
        },
        getAvatarText(name) {
            return (name || '群').slice(0, 1).toUpperCase();
        },
        goBack() {
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    background: #ededed;
}

.top-bar {
    height: 92rpx;
    padding: 0 24rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ededed;
}

.back-btn,
.right-placeholder {
    width: 72rpx;
}

.back-btn text {
    color: #111;
    font-family: Arial, sans-serif;
    font-size: 58rpx;
    font-weight: 300;
    line-height: 1;
}

.title {
    font-size: 34rpx;
}

.search-box {
    padding: 10rpx 20rpx 18rpx;
    background: #ededed;
}

.search-inner {
    height: 68rpx;
    padding: 0 22rpx;
    display: flex;
    align-items: center;
    border-radius: 10rpx;
    background: #fff;
}

.search-icon {
    margin-right: 14rpx;
    color: #999;
    font-size: 32rpx;
    line-height: 1;
}

.search-input {
    flex: 1;
    height: 68rpx;
    font-size: 26rpx;
}

.content-scroll {
    height: calc(100vh - 176rpx);
}

.action-row,
.group-row {
    min-height: 96rpx;
    padding: 0 28rpx;
    display: flex;
    align-items: center;
    background: #fff;
}

.group-row + .group-row {
    border-top: 1rpx solid #eee;
}

.action-row {
    margin-bottom: 20rpx;
}

.group-avatar {
    width: 64rpx;
    height: 64rpx;
    margin-right: 20rpx;
    border-radius: 10rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: linear-gradient(180deg, #7ba8ff, #628af0);
    color: #fff;
    font-size: 26rpx;
    font-weight: 600;
}

.create-avatar {
    background: linear-gradient(180deg, #6bd88f, #39c36d);
}

.create-avatar text {
    font-size: 40rpx;
    font-weight: 300;
    line-height: 1;
}

.group-avatar-image {
    width: 100%;
    height: 100%;
}

.group-main {
    flex: 1;
    min-width: 0;
}

.group-name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.group-name {
    color: #111;
    font-size: 29rpx;
}

.empty-card {
    padding: 90rpx 24rpx;
    color: #888;
    text-align: center;
    font-size: 26rpx;
}
</style>
