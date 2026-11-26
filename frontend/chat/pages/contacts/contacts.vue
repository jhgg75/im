<template>
    <view class="page-shell" :class="appThemeClass" :style="{ '--contacts-status-bar': statusBarHeight + 'px' }">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view class="top-bar">
            <view class="directory-width top-row">
                <text class="headline title">通讯录</text>
                <button class="manage-btn" @tap="openAddFriendPage">
                    <text class="manage-plus" aria-hidden="true">+</text>
                    <text>添加朋友</text>
                </button>
            </view>
            <view class="directory-width search-wrap">
                <button class="search-box" @tap="openAddFriendPage">
                    <view class="search-icon" aria-hidden="true"></view>
                    <text>搜索用户</text>
                </button>
            </view>
        </view>

        <view class="content-frame directory-width" :class="{ 'has-index': contactIndexLetters.length > 1 }">
            <scroll-view class="content-scroll" scroll-y :scroll-into-view="contactScrollIntoView" scroll-with-animation>
                <view class="directory-content">
                    <view class="action-list">
                        <button class="action-row" @tap="openNewFriendsPage">
                            <image class="action-icon" src="/static/contacts/add-friend.svg" mode="aspectFit" />
                            <text class="action-title">新的朋友</text>
                            <text v-if="pendingReceivedCount > 0" class="row-badge">{{ pendingReceivedCount > 99 ? '99+' : pendingReceivedCount }}</text>
                        </button>
                        <button class="action-row" @tap="openMyGroupsPage">
                            <image class="action-icon" src="/static/contacts/group-chat.svg" mode="aspectFit" />
                            <text class="action-title">群聊</text>
                        </button>
                    </view>

                    <view class="contacts-head">
                        <text class="section-title">我的好友</text>
                        <text v-if="visibleContacts.length" class="section-meta">{{ visibleContacts.length }} 位联系人</text>
                    </view>

                    <view v-if="loadingContacts && !visibleContacts.length" class="empty-card">
                        <text>正在加载通讯录...</text>
                    </view>
                    <view v-else-if="!visibleContacts.length" class="empty-card">
                        <text class="empty-title">通讯录还是空的</text>
                        <button class="empty-action" @tap="openAddFriendPage">添加朋友</button>
                    </view>

                    <view v-else class="contact-list">
                        <view v-for="section in contactSections" :key="section.letter">
                            <view class="section-letter" :id="contactSectionId(section.letter)">{{ section.letter }}</view>
                            <view
                                v-for="item in section.items"
                                :key="item.id"
                                class="person-row"
                                @tap="startPrivateChat(item)"
                                @longpress="openContactActionSheet(item)"
                            >
                                <view class="avatar" @tap.stop="openUserDetail(item)">
                                    <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                                    <text v-else>{{ getAvatarText(displayContactName(item)) }}</text>
                                </view>
                                <view class="person-main">
                                    <text class="person-name">{{ displayContactName(item) }}</text>
                                    <text class="person-sub">@{{ item.username }}</text>
                                </view>
                            </view>
                        </view>
                    </view>
                </view>
            </scroll-view>

            <view v-if="contactIndexLetters.length > 1" class="alphabet-index" aria-label="按首字母跳转">
                <button
                    v-for="letter in contactIndexLetters"
                    :key="letter"
                    class="alphabet-item"
                    :aria-label="`跳转到 ${letter}`"
                    @tap.stop="jumpToContactSection(letter)"
                >
                    {{ letter }}
                </button>
            </view>
        </view>

        <view v-if="showAliasSheet" class="overlay" @tap="closeAliasSheet">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">设置好友备注</text>
                    <button class="sheet-close" @tap="closeAliasSheet">关闭</button>
                </view>
                <view class="sheet-profile">
                    <view class="avatar large-avatar">
                        <image v-if="selectedContact?.avatar" class="avatar-image" :src="selectedContact.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(displayContactName(selectedContact || {})) }}</text>
                    </view>
                    <view class="person-main">
                        <text class="person-name">{{ displayContactName(selectedContact || {}) }}</text>
                        <text class="person-sub">@{{ selectedContact?.username }}</text>
                    </view>
                </view>
                <input
                    v-model.trim="contactAlias"
                    class="sheet-input"
                    maxlength="24"
                    placeholder="请输入好友备注"
                    placeholder-class="field-placeholder"
                    confirm-type="done"
                    @confirm="saveContactAlias"
                />
                <button class="sheet-submit" :disabled="savingAlias" @tap="saveContactAlias">
                    {{ savingAlias ? '保存中...' : '保存备注' }}
                </button>
            </view>
        </view>
    </view>
</template>

<script>
// #ifdef H5
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
// #endif
import { contactApi, conversationApi, friendRequestApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { syncAppearanceChrome } from '@/utils/theme.js';

export default {
    // #ifdef H5
    components: { DesktopRailProfile },
    // #endif
    data() {
        return {
            statusBarHeight: 0,
            currentUserId: '',
            contacts: [],
            pendingReceivedCount: 0,
            loadingContacts: false,
            showAliasSheet: false,
            selectedContact: null,
            contactScrollIntoView: '',
            contactAlias: '',
            savingAlias: false
        };
    },
    computed: {
        visibleContacts() {
            return this.contacts.filter((item) => {
                const contactUserId = item.contactUserId || item.id;
                return contactUserId && contactUserId !== this.currentUserId;
            });
        },

        contactSections() {
            const sections = [];
            const grouped = {};

            this.visibleContacts.forEach((item) => {
                const letter = this.getInitialLetter(this.displayContactName(item));
                if (!grouped[letter]) {
                    grouped[letter] = [];
                }

                grouped[letter].push(item);
            });

            Object.keys(grouped)
                .sort((left, right) => {
                    if (left === '#') {
                        return 1;
                    }

                    if (right === '#') {
                        return -1;
                    }

                    return left.localeCompare(right);
                })
                .forEach((letter) => {
                    grouped[letter].sort((left, right) => this.getContactSortKey(left).localeCompare(
                        this.getContactSortKey(right),
                        'zh-Hans-u-co-pinyin',
                        { sensitivity: 'base' }
                    ));

                    sections.push({
                        letter,
                        items: grouped[letter]
                    });
                });

            return sections;
        },

        contactIndexLetters() {
            return this.contactSections.map((section) => section.letter);
        }
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        this.currentUserId = getUserInfo()?.id || getUserInfo()?.userId || '';
        this.handleContactsRefresh = () => this.bootstrapPage();
        uni.$on('contacts-refresh', this.handleContactsRefresh);
        signalr.on('FriendRequestChanged', this.updatePendingFriendCount);
    },
    onShow() {
        this.$nextTick(syncAppearanceChrome);
        this.bootstrapPage();
    },
    onUnload() {
        signalr.off('FriendRequestChanged', this.updatePendingFriendCount);
        if (this.handleContactsRefresh) {
            uni.$off('contacts-refresh', this.handleContactsRefresh);
        }
    },
    methods: {
        async bootstrapPage() {
            await Promise.all([
                this.loadContacts(),
                this.loadFriendRequests()
            ]);
            await this.syncBadges();
            this.consumeAction();
        },

        consumeAction() {
            const action = uni.getStorageSync('contactsAction');
            if (!action) {
                return;
            }

            uni.removeStorageSync('contactsAction');
            if (action === 'create-group') {
                this.openCreateGroupPage();
                return;
            }

            this.openAddFriendPage();
        },

        async loadContacts() {
            this.loadingContacts = true;

            try {
                this.contacts = await contactApi.getMine();
            } catch (error) {
                console.error('加载联系人失败', error);
                showToast(error.message || '加载联系人失败');
            } finally {
                this.loadingContacts = false;
            }
        },

        async loadFriendRequests() {
            try {
                const data = await friendRequestApi.getMine();
                this.updatePendingFriendCount({ pendingReceivedCount: data?.totalPendingReceived || 0 });
            } catch (error) {
                console.error('加载好友请求失败', error);
                showToast(error.message || '加载好友请求失败');
            }
        },

        updatePendingFriendCount({ pendingReceivedCount }) {
            this.pendingReceivedCount = pendingReceivedCount;
            syncTabBarBadges({ pendingFriendCount: pendingReceivedCount });
        },

        async syncBadges() {
            try {
                const conversations = await conversationApi.getMine();
                const unreadCount = (conversations || []).reduce((sum, item) => sum + (item.unreadCount || 0), 0);
                syncTabBarBadges({ unreadCount });
            } catch (error) {
                console.error('同步通讯录徽标失败', error);
            }
        },

        openNewFriendsPage() {
            uni.navigateTo({
                url: '/pages/friends/new/new'
            });
        },

        openMyGroupsPage() {
            uni.navigateTo({
                url: '/pages/group/list/list'
            });
        },

        openAddFriendPage() {
            uni.navigateTo({
                url: '/pages/friends/add/add'
            });
        },

        openCreateGroupPage() {
            uni.navigateTo({
                url: '/pages/group/create/create'
            });
        },

        closeAliasSheet() {
            this.showAliasSheet = false;
        },

        openContactActionSheet(item) {
            uni.showActionSheet({
                itemList: ['设置备注', '发消息'],
                success: ({ tapIndex }) => {
                    if (tapIndex === 0) {
                        this.selectedContact = item;
                        this.contactAlias = item.alias || '';
                        this.showAliasSheet = true;
                        return;
                    }

                    this.startPrivateChat(item);
                }
            });
        },

        async saveContactAlias() {
            if (!this.selectedContact || this.savingAlias) {
                return;
            }

            this.savingAlias = true;

            try {
                const updated = await contactApi.update(this.selectedContact.id, {
                    alias: this.contactAlias || null
                });

                const target = this.contacts.find((item) => item.id === this.selectedContact.id);
                if (target) {
                    Object.assign(target, updated);
                }

                this.closeAliasSheet();
                showToast('好友备注已更新', 'success');
            } catch (error) {
                console.error('更新好友备注失败', error);
                showToast(error.message || '保存备注失败');
            } finally {
                this.savingAlias = false;
            }
        },

        async startPrivateChat(item) {
            const targetUserId = item.contactUserId || item.id;
            const targetName = item.alias || item.nickname || item.username;

            try {
                const conversation = await conversationApi.createPrivate(targetUserId);
                uni.navigateTo({
                    url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(targetName || '聊天')}`
                });
            } catch (error) {
                console.error('创建私聊失败', error);
                showToast(error.message || '创建会话失败');
            }
        },

        openUserDetail(item) {
            uni.setStorageSync('userDetailPayload', JSON.stringify(item || {}));
            uni.navigateTo({
                url: '/pages/user/detail/detail'
            });
        },

        displayContactName(item) {
            return item.alias || item.nickname || item.username || '联系人';
        },

        getContactSortKey(item) {
            return this.displayContactName(item).trim() || item.username || '';
        },

        contactSectionId(letter) {
            return `contact-section-${letter === '#' ? 'other' : letter}`;
        },

        jumpToContactSection(letter) {
            this.contactScrollIntoView = '';
            this.$nextTick(() => {
                this.contactScrollIntoView = this.contactSectionId(letter);
            });
        },

        getInitialLetter(value) {
            const firstChar = (value || '').trim().charAt(0);
            if (!firstChar) {
                return '#';
            }

            const directLetter = firstChar.toUpperCase();
            if (/^[A-Z]$/.test(directLetter)) {
                return directLetter;
            }

            const code = firstChar.charCodeAt(0);
            if (code < 0x4e00 || code > 0x9fa5) {
                return '#';
            }

            const pinyinBoundaries = [
                ['A', '阿'], ['B', '芭'], ['C', '嚓'], ['D', '咑'], ['E', '妸'],
                ['F', '发'], ['G', '旮'], ['H', '铪'], ['J', '丌'], ['K', '咔'],
                ['L', '垃'], ['M', '嘸'], ['N', '拏'], ['O', '噢'], ['P', '妑'],
                ['Q', '七'], ['R', '呥'], ['S', '仨'], ['T', '他'], ['W', '屲'],
                ['X', '夕'], ['Y', '丫'], ['Z', '帀']
            ];

            for (let index = pinyinBoundaries.length - 1; index >= 0; index -= 1) {
                const [letter, boundary] = pinyinBoundaries[index];
                if (firstChar.localeCompare(boundary, 'zh-Hans-u-co-pinyin') >= 0) {
                    return letter;
                }
            }

            return '#';
        },

        getAvatarText(name) {
            return (name || '?').slice(0, 1).toUpperCase();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    height: calc(100vh - var(--window-bottom, 0px));
    height: calc(100dvh - var(--window-bottom, 0px));
    display: flex;
    flex-direction: column;
    overflow: hidden;
    color: var(--wx-text);
    background: var(--wx-bg);
}

.directory-width {
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
}

.top-bar {
    flex: 0 0 auto;
    padding-top: var(--contacts-status-bar);
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.top-row {
    min-height: 100rpx;
    padding: 0 32rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18rpx;
}

.title {
    font-size: 44rpx;
    line-height: 1.16;
}

.manage-btn {
    min-height: 64rpx;
    margin: 0 0 0 auto;
    padding: 0 18rpx;
    display: flex;
    align-items: center;
    gap: 8rpx;
    border-radius: 14rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-size: 24rpx;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
}

.manage-plus {
    font-size: 35rpx;
    font-weight: 400;
    line-height: 1;
}

.search-wrap {
    padding: 0 32rpx 22rpx;
}

.search-box {
    width: 100%;
    min-height: 72rpx;
    margin: 0;
    padding: 0 22rpx;
    display: flex;
    align-items: center;
    gap: 16rpx;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 16rpx;
    background: var(--wx-input);
    color: var(--wx-text-2);
    font-size: 27rpx;
    line-height: 1.3;
}

.search-icon {
    position: relative;
    width: 23rpx;
    height: 23rpx;
    border: 2rpx solid currentColor;
    border-radius: 50%;
    margin-right: 4rpx;
}

.search-icon::after {
    content: '';
    position: absolute;
    right: -7rpx;
    bottom: -3rpx;
    width: 9rpx;
    height: 2rpx;
    border-radius: 2rpx;
    background: currentColor;
    transform: rotate(45deg);
}

.content-frame {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
}

.content-scroll {
    height: 100%;
}

.directory-content {
    padding: 24rpx 32rpx 36rpx;
}

.has-index .directory-content {
    padding-right: 48rpx;
}

.action-list,
.contact-list,
.empty-card {
    overflow: hidden;
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 20rpx;
    background: var(--wx-card);
}

.action-list {
    display: grid;
    grid-template-columns: 1fr 1fr;
}

.action-row {
    width: 100%;
    min-width: 0;
    margin: 0;
    display: flex;
    align-items: center;
    text-align: left;
    line-height: 1.3;
    gap: 13rpx;
    min-height: 108rpx;
    padding: 10rpx 15rpx;
}

.action-row + .action-row {
    border-left: 1rpx solid var(--wx-line-soft);
}

.action-icon {
    width: 62rpx;
    height: 62rpx;
    flex: 0 0 62rpx;
    border-radius: 14rpx;
}

.action-title {
    color: var(--wx-text);
    font-size: 27rpx;
    font-weight: 600;
    white-space: nowrap;
}

.row-badge {
    min-width: 32rpx;
    height: 32rpx;
    margin-left: auto;
    padding: 0 7rpx;
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999rpx;
    background: var(--wx-danger);
    color: #fff;
    font-size: 18rpx;
}

.contacts-head {
    margin: 26rpx 2rpx 12rpx;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
}

.section-title {
    color: var(--wx-text);
    font-size: 29rpx;
    font-weight: 600;
}

.section-meta,
.person-sub {
    color: var(--wx-text-2);
    font-size: 23rpx;
}

.section-letter {
    padding: 9rpx 21rpx;
    background: var(--wx-card-muted);
    color: var(--wx-text-2);
    font-size: 23rpx;
    font-weight: 600;
}

.person-row,
.sheet-profile {
    display: flex;
    align-items: center;
    gap: 17rpx;
}

.person-row {
    min-height: 104rpx;
    padding: 0 19rpx;
}

.person-row + .person-row .person-main {
    border-top: 1rpx solid var(--wx-line-soft);
}

.avatar {
    width: 68rpx;
    height: 68rpx;
    flex: 0 0 68rpx;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 15rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-size: 29rpx;
    font-weight: 700;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.person-main {
    flex: 1;
    min-width: 0;
    min-height: inherit;
    padding: 12rpx 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4rpx;
}

.person-name,
.person-sub {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.person-name {
    color: var(--wx-text);
    font-size: 29rpx;
    font-weight: 500;
}

.alphabet-index {
    position: absolute;
    top: 0;
    right: 4rpx;
    bottom: 0;
    z-index: 8;
    width: 40rpx;
    height: max-content;
    max-height: calc(100% - 16rpx);
    margin: auto 0;
    overflow: hidden auto;
    scrollbar-width: none;
}

.alphabet-index::-webkit-scrollbar {
    display: none;
}

.alphabet-item {
    display: block;
    width: 100%;
    min-height: 36rpx;
    margin: 0;
    border-radius: 8rpx;
    color: var(--wx-text-2);
    font-size: 20rpx;
    font-weight: 600;
    line-height: 36rpx;
}

.empty-card {
    padding: 38rpx 22rpx;
    color: var(--wx-text-2);
    font-size: 26rpx;
    text-align: center;
}

.empty-title {
    display: block;
}

.empty-action {
    min-height: 56rpx;
    margin: 14rpx auto 0;
    padding: 0 20rpx;
    border-radius: 10rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-size: 24rpx;
    line-height: 56rpx;
}

.action-row:active,
.person-row:active,
.search-box:active,
.alphabet-item:active {
    background: var(--wx-pressed);
}

.overlay {
    position: fixed;
    inset: 0;
    z-index: 20;
    display: flex;
    align-items: flex-end;
    padding: 0 22rpx calc(22rpx + max(var(--window-bottom, 0px), env(safe-area-inset-bottom)));
    background: var(--wx-overlay);
}

.sheet-card {
    width: 100%;
    max-width: min(710rpx, 520px);
    margin: 0 auto;
    padding: 24rpx 26rpx 26rpx;
    border: 1rpx solid var(--wx-line);
    border-radius: 28rpx;
    background: var(--wx-card);
    box-shadow: var(--wx-shadow);
}

.sheet-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12rpx;
    margin-bottom: 14rpx;
}

.sheet-title {
    font-size: 31rpx;
}

.sheet-close {
    min-height: 60rpx;
    margin: 0 0 0 auto;
    padding: 0 8rpx;
    color: var(--wx-link);
    font-size: 25rpx;
    line-height: 60rpx;
}

.sheet-profile {
    margin-bottom: 16rpx;
}

.large-avatar {
    width: 80rpx;
    height: 80rpx;
    flex-basis: 80rpx;
}

.sheet-input {
    width: 100%;
    height: 76rpx;
    margin-bottom: 24rpx;
    padding: 0 19rpx;
    border: 1rpx solid var(--wx-line);
    border-radius: 13rpx;
    background: var(--wx-input);
    color: var(--wx-text);
    font-size: 27rpx;
}

.field-placeholder {
    color: var(--wx-text-3);
}

.sheet-submit {
    width: 100%;
    min-height: 78rpx;
    margin: 0;
    border-radius: 13rpx;
    background: var(--wx-brand);
    color: var(--wx-on-brand);
    font-size: 28rpx;
    font-weight: 600;
    line-height: 78rpx;
}

.sheet-submit[disabled] {
    opacity: 0.6;
}

@media (min-width: 860px) {
    .page-shell {
        height: 100vh;
        height: 100dvh;
    }

    .directory-content {
        padding-top: 28px;
    }

    .title {
        font-size: 31px;
    }
}
</style>
