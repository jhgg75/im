<template>
    <view class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <view class="top-bar">
            <button class="back-btn" :aria-label="$ui('返回')" @tap="goBack"></button>
            <text class="headline title">{{ $ui('群聊') }}</text>
            <view class="right-placeholder"></view>
        </view>

        <view class="search-box" @tap="focusSearch">
            <view class="search-inner">
                <view class="search-icon" aria-hidden="true"></view>
                <input
                    v-model.trim="keyword"
                    class="search-input"
                    :placeholder="$ui('搜索群聊')"
                    placeholder-class="field-placeholder"
                    confirm-type="search"
                    :focus="searchFocused"
                    @blur="searchFocused = false"
                />
            </view>
        </view>

        <scroll-view class="content-scroll" scroll-y>
            <view class="scroll-content">
                <view class="action-row" @tap="createGroup">
                    <view class="group-avatar create-avatar">
                        <text>+</text>
                    </view>
                    <view class="group-main">
                        <text class="headline group-name">{{ $ui('发起群聊') }}</text>
                    </view>
                </view>

                <LoadingSkeleton v-if="loading && !groups.length" :label="$ui('正在加载群聊')" :rows="6" />
                <view v-else-if="loadError && !groups.length" class="empty-card" role="alert"><text>{{ $ui(loadError) }}</text><button @tap="loadGroups">{{ $ui('重新加载') }}</button></view>
                <view v-else-if="!filteredGroups.length" class="empty-card">{{ keyword ? $ui('没有找到相关群聊') : $ui('暂无群聊') }}</view>

                <view v-else class="group-list">
                    <view
                        v-for="item in filteredGroups"
                        :key="item.id"
                        class="group-row"
                        @tap="openGroup(item)"
                    >
                        <view class="group-avatar">
                            <GroupAvatar :members="item.avatarMembers || []" :label="item.title" />
                        </view>
                        <view class="group-main">
                            <text class="headline group-name">{{ item.title || $ui('群聊') }}</text>
                        </view>
                    </view>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import signalr from '@/utils/signalr.js';
import GroupAvatar from '@/components/GroupAvatar.vue';
import { conversationApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';

export default {
    components: { GroupAvatar },
    data() {
        return {
            statusBarHeight: 0,
            keyword: '',
            searchFocused: false,
            groups: [],
            groupsRequest: 0,
            loadError: '',
            pageVisible: false,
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
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        this.handleConversationRefresh = this.handleConversationRefresh.bind(this);
        signalr.on('Reconnected', this.handleConversationRefresh);
        uni.$on('conversation-refresh', this.handleConversationRefresh);
    },
    onShow() {
        this.pageVisible = true;
        this.ensureRealtimeConnected();
        this.loadGroups();
    },
    onHide() {
        this.pageVisible = false;
    },
    onUnload() {
        this.groupsRequest += 1;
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
            if (this.pageVisible) {
                this.loadGroups();
            }
        },
        async loadGroups() {
            const request = ++this.groupsRequest;
            this.loading = true;
            this.loadError = '';
            try {
                const data = await conversationApi.getGroups();
                if (request !== this.groupsRequest) return;
                this.groups = data || [];
            } catch (error) {
                if (request !== this.groupsRequest) return;
                console.error('加载群聊失败', error);
                this.loadError = error.message || '加载群聊失败';
                showToast(error.message || '加载群聊失败');
            } finally {
                if (request === this.groupsRequest) this.loading = false;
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
            return avatarInitial(name || '群').toUpperCase();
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
@include directory.scroller;
@include directory.search;

.action-row,
.group-list {
    @include directory.card;
}

.action-row,
.group-row {
    min-height: 104rpx;
    padding: 12rpx 18rpx;
    display: flex;
    align-items: center;
    gap: 16rpx;
}

.action-row {
    margin-bottom: 16rpx;
}

.group-row + .group-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.action-row:active,
.group-row:active {
    background: var(--wx-pressed);
}

.group-avatar {
    @include directory.avatar(68rpx);
}

.create-avatar {
    font-size: 42rpx;
    font-weight: 400;
}

.group-avatar-image {
    width: 100%;
    height: 100%;
}

.group-main {
    min-width: 0;
    flex: 1;
}

.group-name {
    @include directory.ellipsis;
    font-size: 29rpx;
}

.empty-card {
    padding: 56rpx 24rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}
</style>
