<template>
    <view class="page-shell" :class="[appThemeClass, { desktop, 'mobile-contacts': !desktop }]" :style="{ '--contacts-status-bar': statusBarHeight + 'px' }">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view v-if="desktop" class="desktop-directory">
            <view class="directory-sidebar">
                <view class="desktop-search">
                    <view class="search-icon" aria-hidden="true"></view>
                    <input v-model.trim="keyword" class="desktop-search-input" :placeholder="$ui('搜索')" :aria-label="$ui('搜索联系人、群聊和好友申请')" />
                    <button v-if="keyword" class="clear-search" :aria-label="$ui('清空搜索')" @tap="keyword = ''">×</button>
                </view>
                <scroll-view class="desktop-directory-scroll" scroll-y>
                    <view class="directory-group">
                        <button class="directory-group-toggle" :aria-expanded="isSectionExpanded('friends')" @tap="toggleSection('friends')">
                            <view class="group-chevron" :class="{ expanded: isSectionExpanded('friends') }" aria-hidden="true"></view>
                            <text>{{ $ui('新的朋友') }}</text>
                            <text v-if="pendingReceivedCount" class="desktop-pending-count">{{ pendingReceivedCount }}</text>
                        </button>
                        <view v-if="isSectionExpanded('friends')" class="directory-group-content">
                            <button class="directory-tool" @tap="openAddFriendPage"><view class="directory-button-icon icon-user-plus" aria-hidden="true"></view><text>{{ $ui('添加朋友') }}</text></button>
                            <LoadingSkeleton v-if="loadingRequests && !filteredRequests.length" :label="$ui('正在加载好友申请')" :rows="3" dense />
                            <button v-else-if="requestsError" class="directory-retry" @tap="loadFriendRequests">{{ $ui('{n0}，点击重试', { n0: (requestsError) }) }}</button>
                            <view v-else-if="!filteredRequests.length" class="directory-state">{{ keyword ? $ui('没有匹配的好友申请') : $ui('暂无好友申请') }}</view>
                            <button v-for="item in filteredRequests" :key="item.id" class="directory-item" :class="{ selected: selectedDirectoryItem?.id === item.id && selectedDirectoryType === 'request' }" @tap="selectRequest(item)">
                                <view class="directory-avatar"><image v-if="item.person.avatar" :src="item.person.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(item.person.nickname || item.person.username) }}</text></view>
                                <view class="directory-item-main"><text class="directory-item-name">{{ item.person.nickname || item.person.username }}</text><text class="directory-item-meta">{{ item.received ? $ui('收到的申请') : $ui('我发出的申请') }} · {{ resolveRequestStatus(item.status) }}</text></view>
                            </button>
                        </view>
                    </view>
                    <view class="directory-group">
                        <button class="directory-group-toggle" :aria-expanded="isSectionExpanded('groups')" @tap="toggleSection('groups')">
                            <view class="group-chevron" :class="{ expanded: isSectionExpanded('groups') }" aria-hidden="true"></view>
                            <text>{{ $ui('群聊') }}</text><text class="directory-count">{{ groups.length }}</text>
                        </button>
                        <view v-if="isSectionExpanded('groups')" class="directory-group-content">
                            <button class="directory-tool" @tap="openCreateGroupPage"><view class="directory-button-icon icon-group-chat" aria-hidden="true"></view><text>{{ $ui('发起群聊') }}</text></button>
                            <LoadingSkeleton v-if="loadingGroups && !filteredGroups.length" :label="$ui('正在加载群聊')" :rows="3" dense />
                            <button v-else-if="groupsError" class="directory-retry" @tap="loadGroups">{{ $ui('{n0}，点击重试', { n0: (groupsError) }) }}</button>
                            <view v-else-if="!filteredGroups.length" class="directory-state">{{ keyword ? $ui('没有匹配的群聊') : $ui('暂无群聊') }}</view>
                            <button v-for="item in filteredGroups" :key="item.id" class="directory-item" :class="{ selected: selectedDirectoryItem?.id === item.id && selectedDirectoryType === 'group' }" @tap="selectGroup(item)">
                                <view class="directory-avatar"><GroupAvatar :members="item.avatarMembers || []" :label="item.title" /></view>
                                <view class="directory-item-main"><text class="directory-item-name">{{ item.title || $ui('群聊') }}</text></view>
                            </button>
                        </view>
                    </view>
                    <view class="directory-group">
                        <button class="directory-group-toggle" :aria-expanded="isSectionExpanded('contacts')" @tap="toggleSection('contacts')">
                            <view class="group-chevron" :class="{ expanded: isSectionExpanded('contacts') }" aria-hidden="true"></view>
                            <text>{{ $ui('联系人') }}</text><text class="directory-count">{{ visibleContacts.length }}</text>
                        </button>
                        <view v-if="isSectionExpanded('contacts')" class="directory-group-content">
                            <LoadingSkeleton v-if="loadingContacts && !filteredContacts.length" :label="$ui('正在加载联系人')" :rows="5" dense />
                            <button v-else-if="contactsError" class="directory-retry" @tap="loadContacts">{{ $ui('{n0}，点击重试', { n0: (contactsError) }) }}</button>
                            <view v-else-if="!filteredContacts.length" class="directory-state">{{ keyword ? $ui('没有匹配的联系人') : $ui('暂无联系人') }}</view>
                            <button v-for="item in filteredContacts" :key="item.id" class="directory-item" :class="{ selected: selectedDirectoryItem?.id === item.id && selectedDirectoryType === 'contact' }" @tap="selectContact(item)">
                                <view class="directory-avatar"><image v-if="item.avatar" :src="item.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(displayContactName(item)) }}</text></view>
                                <view class="directory-item-main"><text class="directory-item-name">{{ displayContactName(item) }}</text><text class="directory-item-meta">@{{ item.username }}</text></view>
                            </button>
                        </view>
                    </view>
                </scroll-view>
            </view>
            <scroll-view class="directory-detail" scroll-y>
                <view v-if="!selectedDirectoryItem" class="directory-placeholder"><image src="/static/tabbar/contacts.svg" mode="aspectFit" /><text>{{ $ui('选择联系人、群聊或好友申请') }}</text></view>
                <view v-else class="desktop-detail-content">
                    <view class="detail-profile">
                        <view class="directory-avatar detail-avatar"><GroupAvatar v-if="selectedDirectoryType === 'group'" :members="selectedDirectoryItem.avatarMembers || []" :label="directoryPerson.name" /><image v-else-if="directoryPerson.avatar" :src="directoryPerson.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(directoryPerson.name) }}</text></view>
                        <view class="detail-profile-main"><text class="detail-name">{{ directoryPerson.name }}</text><text v-if="selectedDirectoryType === 'group'" class="detail-account">{{ $ui('群聊') }}</text><template v-else><CopyableAccount :account="directoryPerson.username || ''" /><AccountProviderBadge :providers="directoryPerson.externalProviders || []" /></template></view>
                    </view>
                    <template v-if="selectedDirectoryType === 'request'">
                        <view class="detail-info-row"><text class="detail-label">{{ $ui('申请类型') }}</text><text>{{ selectedDirectoryItem.received ? $ui('收到的申请') : $ui('我发出的申请') }}</text></view>
                        <view class="detail-info-row"><text class="detail-label">{{ $ui('验证消息') }}</text><text>{{ selectedDirectoryItem.message || $ui('请求添加为好友') }}</text></view>
                        <view class="detail-info-row"><text class="detail-label">{{ $ui('当前状态') }}</text><text>{{ resolveRequestStatus(selectedDirectoryItem.status) }}</text></view>
                        <view v-if="selectedDirectoryItem.received && selectedDirectoryItem.status === 0" class="detail-actions">
                            <button class="detail-secondary" :disabled="!!requestLoadingId" @tap="handleFriendRequest(false)"><view class="directory-button-icon icon-close" aria-hidden="true"></view><text>{{ $ui('拒绝') }}</text></button>
                            <button class="detail-primary" :disabled="!!requestLoadingId" @tap="handleFriendRequest(true)"><view class="directory-button-icon icon-check" aria-hidden="true"></view><text>{{ requestLoadingId ? $ui('处理中...') : $ui('接受申请') }}</text></button>
                        </view>
                    </template>
                    <template v-else-if="selectedDirectoryType === 'group'">
                        <LoadingSkeleton v-if="loadingGroupDetail" variant="form" :rows="3" :label="$ui('正在加载群信息')" />
                        <button v-else-if="groupDetailError" class="directory-retry" @tap="selectGroup(selectedDirectoryItem)">{{ $ui('{n0}，点击重试', { n0: (groupDetailError) }) }}</button>
                        <template v-else-if="groupDetail">
                            <view class="detail-info-row"><text class="detail-label">{{ $ui('群成员') }}</text><text>{{ $ui('{n0} 人', { n0: (groupDetail.memberCount) }) }}</text></view>
                            <view class="detail-info-row"><text class="detail-label">{{ $ui('群公告') }}</text><text>{{ groupDetail.announcement || $ui('暂无群公告') }}</text></view>
                            <view class="detail-member-list"><view v-for="member in groupDetail.members" :key="member.userId" class="detail-member"><view class="directory-avatar"><image v-if="member.avatar" :src="member.avatar" mode="aspectFill" /><text v-else>{{ getAvatarText(member.nickname || member.username) }}</text></view><text>{{ member.nicknameInGroup || member.nickname || member.username }}</text></view></view>
                        </template>
                        <view class="detail-actions"><button class="detail-primary" @tap="openGroupChat(selectedDirectoryItem)"><view class="directory-button-icon icon-chat" aria-hidden="true"></view><text>{{ $ui('发消息') }}</text></button></view>
                    </template>
                    <template v-else>
                        <view class="detail-info-row"><text class="detail-label">{{ $ui('昵称') }}</text><text>{{ selectedDirectoryItem.nickname || selectedDirectoryItem.username }}</text></view>
                        <view v-if="loadingContactProfile" class="detail-info-row"><text class="detail-label">{{ $ui('地区') }}</text><LoadingSkeleton variant="inline" :label="$ui('正在加载地区资料')" :rows="1" /></view>
                        <view v-else-if="contactProfileError" class="detail-info-row" role="alert"><button class="detail-alias" @tap="selectContact(selectedDirectoryItem)">{{ $ui('{n0}，点击重试', { n0: (contactProfileError) }) }}</button></view>
                        <view v-else-if="selectedContactRegion" class="detail-info-row"><text class="detail-label">{{ $ui('地区') }}</text><text>{{ selectedContactRegion }}</text></view>
                        <view class="detail-info-row"><text class="detail-label">{{ $ui('备注') }}</text><button class="detail-alias" @tap="editSelectedAlias">{{ selectedDirectoryItem.alias || $ui('设置备注') }}</button></view>
                        <view class="detail-actions"><button class="detail-primary" :disabled="startingChat" @tap="startPrivateChat(selectedDirectoryItem)"><view class="directory-button-icon icon-chat" aria-hidden="true"></view><text>{{ startingChat ? $ui('正在打开...') : $ui('发消息') }}</text></button></view>
                    </template>
                </view>
            </scroll-view>
        </view>
        <view v-if="!desktop" class="top-bar">
            <view class="directory-width top-row">
                <text class="headline title">{{ $ui('通讯录') }}</text>
                <button class="manage-btn" :aria-label="$ui('添加朋友')" @tap="openAddFriendPage">
                    <image src="/static/icons/user-plus.svg" mode="aspectFit" />
                </button>
            </view>
            <view class="directory-width search-wrap">
                <view class="search-box">
                    <view class="search-icon" aria-hidden="true"></view>
                    <input v-model.trim="keyword" class="mobile-contact-search" :placeholder="$ui('搜索')" :aria-label="$ui('搜索联系人')" />
                </view>
            </view>
        </view>

        <view v-if="!desktop" class="content-frame directory-width" :class="{ 'has-index': contactIndexLetters.length > 1 }">
            <scroll-view class="content-scroll" scroll-y :scroll-into-view="contactScrollIntoView" scroll-with-animation>
                <view class="directory-content">
                    <view class="action-list">
                        <button class="action-row" @tap="openNewFriendsPage">
                            <image class="action-icon" src="/static/contacts/add-friend.svg" mode="aspectFit" />
                            <text class="action-title">{{ $ui('新的朋友') }}</text>
                            <text v-if="pendingReceivedCount > 0" class="row-badge">{{ pendingReceivedCount > 99 ? '99+' : pendingReceivedCount }}</text>
                        </button>
                        <button class="action-row" @tap="openMyGroupsPage">
                            <image class="action-icon" src="/static/contacts/group-chat.svg" mode="aspectFit" />
                            <text class="action-title">{{ $ui('群聊') }}</text>
                        </button>
                    </view>

                    <LoadingSkeleton v-if="loadingContacts && !visibleContacts.length" :label="$ui('正在加载通讯录')" :rows="7" />
                    <view v-else-if="contactsError" class="empty-card"><text>{{ $ui(contactsError) }}</text><button class="empty-action" @tap="loadContacts">{{ $ui('重新加载') }}</button></view>
                    <view v-else-if="!visibleContacts.length" class="empty-card">
                        <text class="empty-title">{{ keyword ? $ui('没有匹配的联系人') : $ui('通讯录还是空的') }}</text>
                        <button class="empty-action" @tap="openAddFriendPage">{{ $ui('添加朋友') }}</button>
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
                                </view>
                            </view>
                        </view>
                    </view>
                </view>
            </scroll-view>

            <view v-if="contactIndexLetters.length > 1" class="alphabet-index" :aria-label="$ui('按首字母跳转')">
                <button
                    v-for="letter in contactIndexLetters"
                    :key="letter"
                    class="alphabet-item"
                    :aria-label="$ui('跳转到 {n0}', { n0: (letter) })"
                    @tap.stop="jumpToContactSection(letter)"
                >
                    {{ letter }}
                </button>
            </view>
        </view>

        <view v-if="showAliasSheet" class="overlay" @tap="closeAliasSheet">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">{{ $ui('设置好友备注') }}</text>
                    <button class="sheet-close" @tap="closeAliasSheet">{{ $ui('关闭') }}</button>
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
                    :placeholder="$ui('请输入好友备注')"
                    placeholder-class="field-placeholder"
                    confirm-type="done"
                    @confirm="saveContactAlias"
                />
                <button class="sheet-submit" :disabled="savingAlias" @tap="saveContactAlias">
                    {{ savingAlias ? $ui('保存中...') : $ui('保存备注') }}
                </button>
            </view>
        </view>
        <!-- #ifdef H5 -->
        <AddFriendDialog v-if="desktop && showAddFriendDialog" @close="showAddFriendDialog = false" @open-chat="openDialogConversation" />
        <CreateGroupDialog v-if="desktop && showCreateGroupDialog" @close="showCreateGroupDialog = false" @open-chat="openDialogConversation" />
        <!-- #endif -->
    </view>
</template>

<script>
import { showActionSheet } from '@/utils/request.js';
import { translateUi } from '@/utils/i18n.js';

// #ifdef H5
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
import GroupAvatar from '@/components/GroupAvatar.vue';
import AddFriendDialog from '@/components/AddFriendDialog.vue';
import CreateGroupDialog from '@/components/CreateGroupDialog.vue';
import CopyableAccount from '@/components/CopyableAccount.vue';
import AccountProviderBadge from '@/components/AccountProviderBadge.vue';
// #endif
import { contactApi, conversationApi, friendRequestApi, userApi } from '@/utils/api.js';
import { avatarInitial, formatProfileRegion } from '@/utils/userProfile.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import signalr from '@/utils/signalr.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { syncAppearanceChrome } from '@/utils/theme.js';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';

export default {
    // #ifdef H5
    components: { DesktopRailProfile, AddFriendDialog, CreateGroupDialog, GroupAvatar, CopyableAccount, AccountProviderBadge },
    // #endif
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            showAddFriendDialog: false,
            showCreateGroupDialog: false,
            keyword: '',
            expandedSections: { friends: false, groups: false, contacts: false },
            currentUserId: '',
            contacts: [],
            groups: [],
            groupsRequest: 0,
            receivedRequests: [],
            sentRequests: [],
            loadingGroups: false,
            loadingRequests: false,
            contactsError: '',
            groupsError: '',
            requestsError: '',
            selectedDirectoryItem: null,
            selectedDirectoryType: '',
            requestLoadingId: '',
            startingChat: false,
            groupDetail: null,
            loadingGroupDetail: false,
            groupDetailError: '',
            groupDetailRequest: 0,
            loadingContactProfile: false,
            contactProfileError: '',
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
        selectedContactRegion() { return formatProfileRegion(this.selectedDirectoryItem || {}); },
        filteredContacts() {
            return this.visibleContacts
                .filter((item) => this.matchesKeyword(item.alias, item.nickname, item.username))
                .sort((left, right) => this.getContactSortKey(left).localeCompare(this.getContactSortKey(right), 'zh-Hans-u-co-pinyin'));
        },
        filteredGroups() {
            return this.groups.filter((item) => this.matchesKeyword(item.title));
        },
        filteredRequests() {
            const requests = [
                ...this.receivedRequests.map((item) => ({ ...item, received: true, person: { username: item.senderUsername, nickname: item.senderNickname, avatar: item.senderAvatar } })),
                ...this.sentRequests.map((item) => ({ ...item, received: false, person: { username: item.receiverUsername, nickname: item.receiverNickname, avatar: item.receiverAvatar } }))
            ];
            return requests.filter((item) => this.matchesKeyword(item.person.nickname, item.person.username, item.message));
        },
        directoryPerson() {
            const item = this.selectedDirectoryItem || {};
            if (this.selectedDirectoryType === 'request') {
                return { ...item.person, name: item.person?.nickname || item.person?.username || '好友申请' };
            }
            return { ...item, name: this.selectedDirectoryType === 'group' ? (item.title || '群聊') : this.displayContactName(item) };
        },
        visibleContacts() {
            return this.contacts.filter((item) => {
                const contactUserId = item.contactUserId || item.id;
                return contactUserId && contactUserId !== this.currentUserId && this.matchesKeyword(item.alias, item.nickname, item.username);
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
        this.updateWindowLayout(info.windowWidth);
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(() => this.updateWindowLayout());
        // #endif
        this.currentUserId = getUserInfo()?.id || getUserInfo()?.userId || '';
        this.handleContactsRefresh = () => this.bootstrapPage();
        this.handleDirectoryReconnect = () => this.bootstrapPage();
        uni.$on('contacts-refresh', this.handleContactsRefresh);
        uni.$on('conversation-refresh', this.handleDirectoryReconnect);
        signalr.on('FriendRequestChanged', this.handleFriendRequestsChanged);
        signalr.on('Reconnected', this.handleDirectoryReconnect);
    },
    onShow() {
        this.$nextTick(syncAppearanceChrome);
        this.bootstrapPage();
    },
    onResize({ size }) {
        this.updateWindowLayout(size.windowWidth);
    },
    onHide() {
        this.showCreateGroupDialog = false;
    },
    onUnload() {
        this.groupsRequest += 1;
        this.stopWebLayout?.();
        signalr.off('FriendRequestChanged', this.handleFriendRequestsChanged);
        signalr.off('Reconnected', this.handleDirectoryReconnect);
        uni.$off('conversation-refresh', this.handleDirectoryReconnect);
        if (this.handleContactsRefresh) {
            uni.$off('contacts-refresh', this.handleContactsRefresh);
        }
    },
    methods: {
        updateWindowLayout(width) {
            // #ifdef H5
            this.desktop = getWebLayout().desktop;
            if (!this.desktop) this.showCreateGroupDialog = false;
            // #endif
        },
        matchesKeyword(...values) {
            const keyword = this.keyword.trim().toLowerCase();
            return !keyword || values.some((value) => String(value || '').toLowerCase().includes(keyword));
        },
        isSectionExpanded(section) {
            return !!this.keyword || this.expandedSections[section];
        },
        toggleSection(section) {
            this.expandedSections[section] = !this.expandedSections[section];
        },
        async selectContact(item) {
            const version = ++this.groupDetailRequest;
            this.selectedDirectoryType = 'contact';
            this.selectedDirectoryItem = item;
            this.loadingContactProfile = true;
            this.contactProfileError = '';
            try {
                const profile = await userApi.getProfileCard(item.contactUserId || item.userId || item.id);
                if (version === this.groupDetailRequest) this.selectedDirectoryItem = { ...this.selectedDirectoryItem, country: profile.country, region: profile.region, externalProviders: profile.externalProviders };
            } catch (error) {
                if (version === this.groupDetailRequest) this.contactProfileError = error.message || '地区资料加载失败';
            } finally {
                if (version === this.groupDetailRequest) this.loadingContactProfile = false;
            }
        },
        selectRequest(item) {
            this.groupDetailRequest += 1;
            this.selectedDirectoryType = 'request';
            this.selectedDirectoryItem = item;
        },
        async selectGroup(item) {
            this.selectedDirectoryType = 'group';
            this.selectedDirectoryItem = item;
            this.groupDetail = null;
            this.groupDetailError = '';
            this.loadingGroupDetail = true;
            const request = ++this.groupDetailRequest;
            try {
                const detail = await conversationApi.getDetail(item.id);
                if (request === this.groupDetailRequest) {
                    this.groupDetail = detail;
                }
            } catch (error) {
                if (request === this.groupDetailRequest) {
                    this.groupDetailError = error.message || '加载群信息失败';
                }
            } finally {
                if (request === this.groupDetailRequest) {
                    this.loadingGroupDetail = false;
                }
            }
        },
        openGroupChat(item) {
            uni.navigateTo({ url: `/pages/chat/chat?id=${item.id}&title=${encodeURIComponent(item.title || '群聊')}` });
        },
        editSelectedAlias() {
            this.selectedContact = this.selectedDirectoryItem;
            this.contactAlias = this.selectedContact.alias || '';
            this.showAliasSheet = true;
        },
        resolveRequestStatus(status) {
            return ({ 0: translateUi('等待通过'), 1: translateUi('已通过'), 2: translateUi('已拒绝'), 3: translateUi('已忽略') })[status] || translateUi('等待通过');
        },
        async handleFriendRequest(accept) {
            const item = this.selectedDirectoryItem;
            if (!item?.received || item.status !== 0 || this.requestLoadingId) {
                return;
            }
            this.requestLoadingId = item.id;
            try {
                if (accept) {
                    await friendRequestApi.accept({ requestId: item.id, remarkAlias: '' });
                } else {
                    await friendRequestApi.reject({ requestId: item.id });
                }
                item.status = accept ? 1 : 2;
                await this.bootstrapPage();
                showToast(accept ? '已添加为好友' : '已拒绝', accept ? 'success' : 'none');
            } catch (error) {
                showToast(error.message || '处理好友申请失败');
            } finally {
                this.requestLoadingId = '';
            }
        },
        async bootstrapPage() {
            await Promise.all([
                this.loadContacts(),
                this.loadFriendRequests(),
                this.loadGroups()
            ]);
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
            this.contactsError = '';

            try {
                this.contacts = await contactApi.getMine();
                if (this.selectedDirectoryType === 'contact') {
                    this.selectedDirectoryItem = this.contacts.find((item) => item.id === this.selectedDirectoryItem?.id) || null;
                }
            } catch (error) {
                this.contactsError = error.message || '加载联系人失败';
                console.error('加载联系人失败', error);
                showToast(error.message || '加载联系人失败');
            } finally {
                this.loadingContacts = false;
            }
        },

        async loadFriendRequests() {
            this.loadingRequests = true;
            this.requestsError = '';
            try {
                const data = await friendRequestApi.getMine();
                this.receivedRequests = data?.receivedRequests || [];
                this.sentRequests = data?.sentRequests || [];
                this.updatePendingFriendCount({ pendingReceivedCount: data?.totalPendingReceived || 0 });
                if (this.selectedDirectoryType === 'request') {
                    this.selectedDirectoryItem = this.filteredRequests.find((item) => item.id === this.selectedDirectoryItem?.id) || null;
                }
            } catch (error) {
                this.requestsError = error.message || '加载好友申请失败';
                console.error('加载好友请求失败', error);
                showToast(error.message || '加载好友请求失败');
            } finally {
                this.loadingRequests = false;
            }
        },

        async loadGroups() {
            const request = ++this.groupsRequest;
            this.loadingGroups = true;
            this.groupsError = '';
            try {
                const groups = await conversationApi.getGroups();
                if (request !== this.groupsRequest) return;
                this.groups = groups || [];
                if (this.selectedDirectoryType === 'group' && !this.groups.some(group => group.id === this.selectedDirectoryItem?.id)) {
                    this.selectedDirectoryItem = null; this.groupDetail = null; this.groupDetailRequest += 1;
                }
            } catch (error) {
                if (request !== this.groupsRequest) return;
                this.groupsError = error.message || '加载群聊失败';
                console.error('加载通讯录群聊失败', error);
            } finally {
                if (request === this.groupsRequest) this.loadingGroups = false;
            }
        },

        updatePendingFriendCount({ pendingReceivedCount }) {
            this.pendingReceivedCount = pendingReceivedCount;
            syncTabBarBadges({ pendingFriendCount: pendingReceivedCount });
        },
        handleFriendRequestsChanged() {
            this.bootstrapPage();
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
            if (this.desktop) {
                this.showAddFriendDialog = true;
                return;
            }
            uni.navigateTo({
                url: '/pages/friends/add/add'
            });
        },

        openDialogConversation(conversation) {
            this.showAddFriendDialog = false;
            this.showCreateGroupDialog = false;
            if (this.desktop) {
                uni.setStorageSync('desktopOpenConversation', conversation);
                uni.switchTab({ url: '/pages/index/index' });
                return;
            }
            uni.navigateTo({ url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(conversation.title || '聊天')}` });
        },

        openCreateGroupPage() {
            if (this.desktop) {
                this.showCreateGroupDialog = true;
                return;
            }
            uni.navigateTo({
                url: '/pages/group/create/create'
            });
        },

        closeAliasSheet() {
            this.showAliasSheet = false;
        },

        openContactActionSheet(item) {
            showActionSheet({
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
            if (this.startingChat) {
                return;
            }
            const targetUserId = item.contactUserId || item.id;
            const targetName = item.alias || item.nickname || item.username;
            this.startingChat = true;
            try {
                const conversation = await conversationApi.createPrivate(targetUserId);
                uni.navigateTo({
                    url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(targetName || '聊天')}`
                });
            } catch (error) {
                console.error('创建私聊失败', error);
                showToast(error.message || '创建会话失败');
            } finally {
                this.startingChat = false;
            }
        },

        openUserDetail(item) {
            uni.setStorageSync('userDetailPayload', JSON.stringify(item || {}));
            uni.navigateTo({
                url: '/pages/user/detail/detail'
            });
        },

        displayContactName(item) {
            return item.alias || item.nickname || item.username || translateUi('联系人');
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
                ['L', '垃'], ['M', '妈'], ['N', '拏'], ['O', '噢'], ['P', '妑'],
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
            return avatarInitial(name).toUpperCase();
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
    background: var(--wx-badge);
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

.desktop {
    position: fixed;
    z-index: 3;
    inset: 0 0 0 var(--im-desktop-rail, 68px);
    height: auto;

    .desktop-directory {
        display: grid;
        grid-template-columns: 280px minmax(0, 1fr);
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .directory-sidebar {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        background: var(--wx-nav);
        border-right: 1px solid var(--wx-line-soft);
    }

    .desktop-search {
        display: flex;
        align-items: center;
        flex: 0 0 32px;
        gap: 9px;
        margin: 16px 14px 18px;
        padding: 0 10px;
        border: 1px solid transparent;
        border-radius: 5px;
        background: var(--wx-card);
        color: var(--wx-text-3);

        &:focus-within { border-color: var(--wx-brand); }
    }

    .search-icon { width: 11px; height: 11px; flex: 0 0 11px; border-width: 1px; margin-right: 2px; }
    .search-icon::after { right: -4px; bottom: -2px; width: 5px; height: 1px; }
    .desktop-search-input { flex: 1; min-width: 0; height: 30px; color: var(--wx-text); font-size: 12px; }
    .clear-search { width: 20px; flex: 0 0 20px; margin: 0 -5px 0 0; padding: 0; color: var(--wx-text-3); font-size: 18px; line-height: 26px; }
    .desktop-directory-scroll { min-height: 0; flex: 1; }
    .directory-group { padding-bottom: 2px; }
    .directory-group-toggle {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        min-height: 38px;
        margin: 0;
        padding: 0 18px 0 21px;
        border-radius: 0;
        color: var(--wx-text);
        font-size: 14px;
        font-weight: 400;
        line-height: 1.4;
        text-align: left;
    }
    .group-chevron { width: 7px; height: 7px; flex: 0 0 7px; border-top: 1px solid var(--wx-text-2); border-right: 1px solid var(--wx-text-2); transform: rotate(45deg); }
    .group-chevron.expanded { transform: rotate(135deg) translate(-2px, -2px); }
    .directory-count { margin-left: auto; color: var(--wx-text-3); font-size: 12px; }
    .desktop-pending-count { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px; margin-left: auto; padding: 0 4px; border-radius: 10px; background: var(--wx-badge); color: #fff; font-size: 10px; }
    .directory-tool { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; margin: 0; padding: 0 22px 0 37px; border-radius: 0; color: var(--wx-text-2); font-size: 12px; text-align: left; line-height: 1.4; }
    .directory-button-icon { display: block; width: 16px; height: 16px; flex: 0 0 16px; background-color: currentColor; -webkit-mask: var(--directory-button-icon) center / contain no-repeat; mask: var(--directory-button-icon) center / contain no-repeat; }
    .icon-user-plus { --directory-button-icon: url('/static/icons/user-plus.svg'); }
    .icon-group-chat { --directory-button-icon: url('/static/icons/group-chat.svg'); }
    .icon-chat { --directory-button-icon: url('/static/tabbar/chat.svg'); }
    .icon-check { --directory-button-icon: url('/static/icons/check.svg'); }
    .icon-close { --directory-button-icon: url('/static/icons/close.svg'); }
    .directory-state, .directory-retry { padding: 13px 20px 15px 37px; color: var(--wx-text-3); font-size: 12px; line-height: 1.6; text-align: left; }
    .directory-retry { width: 100%; margin: 0; color: var(--wx-link); }
    .directory-item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 60px; margin: 0; padding: 9px 15px 9px 35px; border-radius: 0; line-height: 1.4; text-align: left; }
    .directory-avatar { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; flex: 0 0 36px; border-radius: 6px; background: var(--wx-accent-muted); color: var(--wx-brand-deep); font-size: 17px; }
    .directory-avatar image { display: block; width: 100%; height: 100%; border-radius: inherit; }
    .directory-item-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4px; }
    .directory-item-name, .directory-item-meta { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .directory-item-name { color: var(--wx-text); font-size: 13px; }
    .directory-item-meta { color: var(--wx-text-3); font-size: 11px; }
    .directory-group-toggle:hover, .directory-tool:hover, .directory-item:hover { background: var(--wx-pressed); }
    .directory-item.selected { background: var(--wx-accent-muted); }
    button:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
    .directory-detail { min-width: 0; min-height: 0; height: 100%; background: var(--wx-card); }
    .directory-placeholder { display: flex; height: 100%; min-height: 200px; flex-direction: column; align-items: center; justify-content: center; gap: 18px; color: var(--wx-text-3); font-size: 13px; }
    .directory-placeholder image { width: 58px; height: 58px; opacity: 0.22; }
    .desktop-detail-content { width: min(100%, 520px); margin: 0 auto; padding: 82px 40px 48px; }
    .detail-profile { display: flex; align-items: center; gap: 22px; margin-bottom: 30px; padding-bottom: 30px; border-bottom: 1px solid var(--wx-line-soft); }
    .detail-avatar { width: 68px; height: 68px; flex-basis: 68px; border-radius: 10px; font-size: 28px; }
    .detail-profile-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 10px; }
    .detail-name { color: var(--wx-text); font-size: 20px; font-weight: 500; overflow-wrap: anywhere; }
    .detail-account { color: var(--wx-text-3); font-size: 13px; overflow-wrap: anywhere; }
    .detail-info-row { display: flex; align-items: baseline; gap: 18px; padding: 12px 0; color: var(--wx-text); font-size: 13px; line-height: 1.8; overflow-wrap: anywhere; }
    .detail-info-row > text:last-child { flex: 1; min-width: 0; white-space: pre-wrap; }
    .detail-label { width: 64px; flex: 0 0 64px; color: var(--wx-text-3); }
    .detail-alias { flex: 1; min-width: 0; margin: 0; padding: 0; color: var(--wx-link); font-size: 13px; line-height: 1.8; text-align: left; overflow-wrap: anywhere; }
    .detail-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 14px; margin-top: 36px; padding-top: 28px; border-top: 1px solid var(--wx-line-soft); }
    .detail-primary, .detail-secondary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 112px; min-height: 36px; margin: 0; padding: 0 24px; border-radius: 5px; color: var(--wx-on-brand); background: var(--wx-brand); font-size: 13px; font-weight: 500; line-height: 36px; }
    .detail-secondary { background: var(--wx-input); color: var(--wx-text-2); }
    .detail-primary[disabled], .detail-secondary[disabled] { opacity: 0.6; }
    .detail-loading { padding: 20px 0; color: var(--wx-text-3); font-size: 13px; }
    .detail-member-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(58px, 1fr)); gap: 18px 12px; margin-top: 20px; }
    .detail-member { display: flex; min-width: 0; flex-direction: column; align-items: center; gap: 8px; }
    .detail-member > text { display: block; max-width: 100%; overflow: hidden; color: var(--wx-text-2); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
    .overlay { align-items: center; }
    .sheet-card { max-width: 420px; }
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
