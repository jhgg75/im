<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="headline title">通讯录</text>
            <text class="manage-btn" @click="openAddFriendPage">添加朋友</text>
        </view>

        <view class="search-box" @tap.stop="openAddFriendPage">
            <view class="search-inner" @tap.stop="openAddFriendPage">
                <text class="search-icon">⌕</text>
                <input
                    class="search-input"
                    disabled
                    @tap.stop="openAddFriendPage"
                    placeholder="搜索用户名添加朋友"
                />
            </view>
        </view>

        <scroll-view class="content-scroll" scroll-y :scroll-into-view="contactScrollIntoView" scroll-with-animation>
            <view class="action-list wx-card">
                <view class="action-row" @click="openNewFriendsPage">
                    <view class="action-icon">
                        <image class="action-icon-image" src="/static/contacts/add-friend.svg" mode="aspectFit" />
                    </view>
                    <view class="action-main">
                        <text class="action-title">新的朋友</text>
                    </view>
                    <view class="action-tail">
                        <text v-if="pendingReceivedCount > 0" class="row-badge">{{ pendingReceivedCount > 99 ? '99+' : pendingReceivedCount }}</text>
                        <text class="arrow">查看</text>
                    </view>
                </view>

                <view class="action-row" @click="showComingSoon('仅聊天的朋友')">
                    <view class="action-icon action-icon-orange">
                        <text class="contact-symbol chat-only-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">仅聊天的朋友</text>
                    </view>
                    <view class="action-tail">
                    </view>
                </view>

                <view class="action-row" @click="openMyGroupsPage">
                    <view class="action-icon action-icon-green">
                        <text class="contact-symbol group-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">群聊</text>
                    </view>
                    <view class="action-tail">
                    </view>
                </view>

                <view class="action-row" @click="showComingSoon('标签')">
                    <view class="action-icon action-icon-blue">
                        <text class="contact-symbol tag-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">标签</text>
                    </view>
                    <view class="action-tail"></view>
                </view>

                <view class="action-row" @click="showComingSoon('公众号')">
                    <view class="action-icon action-icon-blue">
                        <text class="contact-symbol public-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">公众号</text>
                    </view>
                    <view class="action-tail"></view>
                </view>

                <view class="action-row" @click="showComingSoon('服务号')">
                    <view class="action-icon action-icon-red">
                        <text class="contact-symbol service-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">服务号</text>
                    </view>
                    <view class="action-tail"></view>
                </view>

                <view class="action-row" @click="showComingSoon('企业微信联系人')">
                    <view class="action-icon action-icon-blue">
                        <text class="contact-symbol work-symbol"></text>
                    </view>
                    <view class="action-main">
                        <text class="action-title">企业微信联系人</text>
                    </view>
                    <view class="action-tail"></view>
                </view>
            </view>

            <view v-if="false" class="section-card wx-card">
                <view class="section-head">
                    <text class="section-title">搜索结果</text>
                    <text class="section-meta">{{ searching ? '搜索中...' : `${searchResults.length} 位用户` }}</text>
                </view>

                <view v-if="searched && !searchResults.length && !searching" class="empty-inline">
                    <text class="empty-inline-title">没有找到相关用户</text>
                    <text class="muted">试试输入完整用户名或昵称。</text>
                </view>

                <view v-for="item in searchResults" :key="item.id" class="person-row">
                    <view class="avatar avatar-green">
                        <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.nickname || item.username) }}</text>
                    </view>
                    <view class="person-main">
                        <view class="person-name-row">
                            <text class="headline person-name">{{ item.nickname || item.username }}</text>
                            <text v-if="item.isFriend" class="friend-tag">好友</text>
                        </view>
                        <text class="person-sub">@{{ item.username }}</text>
                    </view>
                    <button
                        v-if="item.isFriend"
                        class="person-btn person-btn-soft"
                        @click="startPrivateChat(item)"
                    >
                        发消息
                    </button>
                    <button
                        v-else-if="hasPendingSentRequest(item.id)"
                        class="person-btn person-btn-disabled"
                        disabled
                    >
                        已申请
                    </button>
                    <button
                        v-else
                        class="person-btn person-btn-brand"
                        @click="openAddFriendSheet(item)"
                    >
                        添加
                    </button>
                </view>
            </view>

            <view v-if="showRequestPanel" class="section-card wx-card">
                <view class="section-head">
                    <text class="section-title">新的朋友</text>
                    <text class="section-meta">待处理 {{ pendingReceivedCount }}</text>
                </view>

                <view v-if="!receivedRequests.length && !sentRequests.length" class="empty-inline">
                    <text class="empty-inline-title">暂时没有新的好友动态</text>
                    <text class="muted">搜索用户后可以主动发送申请。</text>
                </view>

                <view
                    v-for="item in receivedRequests"
                    :key="item.id"
                    class="request-row"
                >
                    <view class="avatar avatar-amber">
                        <image v-if="item.senderAvatar" class="avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(item.senderNickname || item.senderUsername) }}</text>
                    </view>
                    <view class="person-main">
                        <view class="person-name-row">
                            <text class="headline person-name">{{ item.senderNickname || item.senderUsername }}</text>
                            <text class="request-time">{{ formatRequestTime(item.createdAt) }}</text>
                        </view>
                        <text class="person-sub">{{ item.message || '请求添加你为朋友' }}</text>
                    </view>
                    <view v-if="item.status === 0" class="request-actions">
                        <button class="mini-btn mini-btn-plain" :disabled="requestLoadingId === item.id" @click="rejectRequest(item)">
                            拒绝
                        </button>
                        <button class="mini-btn mini-btn-brand" :disabled="requestLoadingId === item.id" @click="acceptRequest(item)">
                            接受
                        </button>
                    </view>
                    <text v-else class="request-status">{{ resolveRequestStatus(item.status) }}</text>
                </view>

                <view v-if="sentRequests.length" class="sub-section-title">我发出的申请</view>
                <view
                    v-for="item in sentRequests"
                    :key="`sent-${item.id}`"
                    class="request-row sent-row"
                >
                    <view class="avatar avatar-gray">
                        <text>{{ getAvatarText(item.remarkAlias || '友') }}</text>
                    </view>
                    <view class="person-main">
                        <view class="person-name-row">
                            <text class="headline person-name">申请已发送</text>
                            <text class="request-time">{{ formatRequestTime(item.createdAt) }}</text>
                        </view>
                        <text class="person-sub">{{ item.message || '等待对方通过' }}</text>
                    </view>
                    <text class="request-status">{{ resolveRequestStatus(item.status) }}</text>
                </view>
            </view>

            <view class="section-head contacts-head">
                <text class="section-title">我的好友</text>
                <text class="section-meta">{{ visibleContacts.length }} 位联系人</text>
            </view>

            <view v-if="loadingContacts && !visibleContacts.length" class="empty-card">
                <text class="muted">正在加载通讯录...</text>
            </view>

            <view v-else-if="!visibleContacts.length" class="empty-card wx-card">
                <text class="empty-inline-title">通讯录还是空的</text>
                <text class="muted">从上方搜索用户，先添加第一位好友。</text>
            </view>

            <view v-else class="contact-list wx-card">
                <view v-for="section in contactSections" :key="section.letter">
                    <view class="section-letter" :id="contactSectionId(section.letter)">{{ section.letter }}</view>
                    <view
                        v-for="item in section.items"
                        :key="item.id"
                        class="person-row"
                        @click="startPrivateChat(item)"
                        @longpress="openContactActionSheet(item)"
                    >
                        <view class="avatar avatar-green" @tap.stop="openUserDetail(item)">
                            <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(displayContactName(item)) }}</text>
                        </view>
                        <view class="person-main">
                            <text class="headline person-name">{{ displayContactName(item) }}</text>
                            <text class="person-sub">@{{ item.username }}</text>
                        </view>
                    </view>
                </view>
            </view>
        </scroll-view>

        <view v-if="contactIndexLetters.length" class="alphabet-index">
            <text
                v-for="letter in contactIndexLetters"
                :key="letter"
                class="alphabet-item"
                @tap.stop="jumpToContactSection(letter)"
            >
                {{ letter }}
            </text>
        </view>

        <view v-if="showAddSheet" class="overlay" @tap="closeSheets">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">发送好友申请</text>
                    <text class="sheet-close" @click="closeSheets">关闭</text>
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
                <textarea
                    v-model.trim="friendMessage"
                    class="sheet-textarea"
                    maxlength="100"
                    auto-height
                    placeholder="我是..."
                />
                <button class="sheet-submit" :disabled="submittingFriendRequest" @click="submitFriendRequest">
                    {{ submittingFriendRequest ? '发送中...' : '发送申请' }}
                </button>
            </view>
        </view>

        <view v-if="showGroupSheet" class="overlay" @tap="closeSheets">
            <view class="sheet-card group-sheet" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">发起群聊</text>
                    <text class="sheet-close" @click="closeSheets">关闭</text>
                </view>

                <view class="group-name-row">
                    <input
                        v-model.trim="groupTitle"
                        class="sheet-input"
                        maxlength="24"
                        placeholder="群聊名称，可不填"
                    />
                </view>

                <view class="group-search">
                    <text class="search-icon">⌕</text>
                    <input
                        v-model.trim="groupKeyword"
                        class="group-search-input"
                        placeholder="搜索"
                        confirm-type="search"
                    />
                </view>

                <view v-if="selectedGroupContacts.length" class="selected-strip">
                    <view v-for="item in selectedGroupContacts" :key="item.id" class="selected-chip">
                        <view class="avatar selected-avatar">
                            <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(displayContactName(item)) }}</text>
                        </view>
                        <text class="selected-name">{{ displayContactName(item) }}</text>
                    </view>
                </view>

                <scroll-view class="group-scroll" scroll-y>
                    <view
                        v-for="item in groupCandidateContacts"
                        :key="`group-${item.id}`"
                        class="person-row group-member-row"
                        @click="toggleGroupMember(item.contactUserId)"
                    >
                        <view class="selector" :class="{ selected: selectedGroupMemberIds.includes(item.contactUserId) }">
                            <text>{{ selectedGroupMemberIds.includes(item.contactUserId) ? '✓' : '' }}</text>
                        </view>
                        <view class="avatar avatar-green">
                            <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(displayContactName(item)) }}</text>
                        </view>
                        <view class="person-main">
                            <text class="headline person-name">{{ displayContactName(item) }}</text>
                            <text class="person-sub">@{{ item.username }}</text>
                        </view>
                    </view>
                    <view v-if="!groupCandidateContacts.length" class="group-empty">
                        <text>没有找到联系人</text>
                    </view>
                </scroll-view>

                <button class="sheet-submit" :disabled="!canCreateGroup" @click="createGroupConversation">
                    {{ creatingGroup ? '创建中...' : `创建群聊（${selectedGroupMemberIds.length + 1}人）` }}
                </button>
            </view>
        </view>

        <view v-if="showAliasSheet" class="overlay" @tap="closeSheets">
            <view class="sheet-card" @tap.stop>
                <view class="sheet-head">
                    <text class="headline sheet-title">设置好友备注</text>
                    <text class="sheet-close" @click="closeSheets">关闭</text>
                </view>
                <view class="sheet-profile">
                    <view class="avatar avatar-green large-avatar">
                        <image v-if="selectedContact?.avatar" class="avatar-image" :src="selectedContact.avatar" mode="aspectFill" />
                        <text v-else>{{ getAvatarText(displayContactName(selectedContact || {})) }}</text>
                    </view>
                    <view class="sheet-profile-main">
                        <text class="headline sheet-user-name">{{ displayContactName(selectedContact || {}) }}</text>
                        <text class="sheet-user-sub">@{{ selectedContact?.username }}</text>
                    </view>
                </view>
                <input
                    v-model.trim="contactAlias"
                    class="sheet-input"
                    maxlength="24"
                    placeholder="请输入好友备注"
                />
                <button class="sheet-submit" :disabled="savingAlias" @click="saveContactAlias">
                    {{ savingAlias ? '保存中...' : '保存备注' }}
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import { contactApi, conversationApi, friendRequestApi, userApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import { syncTabBarBadges } from '@/utils/tabbar.js';
import { parseAppDate } from '@/utils/time.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            currentUserId: '',
            keyword: '',
            searchResults: [],
            searched: false,
            searching: false,
            searchTimer: null,
            contacts: [],
            receivedRequests: [],
            sentRequests: [],
            pendingReceivedCount: 0,
            loadingContacts: false,
            showRequestPanel: false,
            requestLoadingId: '',
            showAddSheet: false,
            showGroupSheet: false,
            showAliasSheet: false,
            selectedUser: null,
            selectedContact: null,
            friendMessage: '',
            submittingFriendRequest: false,
            selectedGroupMemberIds: [],
            groupTitle: '',
            groupKeyword: '',
            contactScrollIntoView: '',
            creatingGroup: false,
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
        },

        selectedGroupContacts() {
            return this.visibleContacts.filter((item) => this.selectedGroupMemberIds.includes(item.contactUserId));
        },

        groupCandidateContacts() {
            const keyword = this.groupKeyword.trim().toLowerCase();
            const candidates = [...this.visibleContacts].sort((left, right) => this.getContactSortKey(left).localeCompare(
                this.getContactSortKey(right),
                'zh-Hans-u-co-pinyin',
                { sensitivity: 'base' }
            ));

            if (!keyword) {
                return candidates;
            }

            return candidates.filter((item) => {
                const fields = [
                    item.alias,
                    item.nickname,
                    item.username,
                    this.displayContactName(item)
                ].filter(Boolean).join(' ').toLowerCase();

                return fields.includes(keyword);
            });
        },

        selectedUserName() {
            return this.selectedUser?.nickname || this.selectedUser?.username || '好友';
        },

        canCreateGroup() {
            return this.selectedGroupMemberIds.length >= 1 && !this.creatingGroup;
        }
    },
    onLoad() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 24;
        this.currentUserId = getUserInfo()?.id || getUserInfo()?.userId || '';
        this.handleContactsRefresh = () => this.bootstrapPage();
        uni.$on('contacts-refresh', this.handleContactsRefresh);
    },
    onShow() {
        this.bootstrapPage();
    },
    onUnload() {
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
        }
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
                this.openCreateGroupSheet();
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
                this.receivedRequests = data?.receivedRequests || [];
                this.sentRequests = data?.sentRequests || [];
                this.pendingReceivedCount = data?.totalPendingReceived || 0;
            } catch (error) {
                console.error('加载好友请求失败', error);
                showToast(error.message || '加载好友请求失败');
            }
        },

        async syncBadges() {
            try {
                const [conversations, stats] = await Promise.all([
                    conversationApi.getMine(),
                    friendRequestApi.getStats()
                ]);
                const unreadCount = (conversations || []).reduce((sum, item) => sum + (item.unreadCount || 0), 0);
                syncTabBarBadges({
                    unreadCount,
                    pendingFriendCount: stats?.pendingReceivedCount || 0
                });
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

        showComingSoon(name) {
            showToast(`${name}暂未开放`);
        },

        openAddFriendPage() {
            uni.navigateTo({
                url: '/pages/friends/add/add'
            });
        },

        handleKeywordInput() {
            if (this.searchTimer) {
                clearTimeout(this.searchTimer);
            }

            if (!this.keyword) {
                this.searchResults = [];
                this.searched = false;
                this.searching = false;
                return;
            }

            this.searchTimer = setTimeout(() => {
                this.searchUsers();
            }, 260);
        },

        async searchUsers() {
            if (!this.keyword || this.searching) {
                return;
            }

            this.searching = true;
            this.searched = true;

            try {
                this.searchResults = await userApi.search(this.keyword, 20);
            } catch (error) {
                console.error('搜索用户失败', error);
                showToast(error.message || '搜索失败');
            } finally {
                this.searching = false;
            }
        },

        hasPendingSentRequest(userId) {
            return this.sentRequests.some((item) => item.receiverId === userId && item.status === 0);
        },

        openAddFriendSheet(user) {
            this.selectedUser = user;
            this.friendMessage = '你好，我想添加你为好友';
            this.showAddSheet = true;
            this.showGroupSheet = false;
        },

        openCreateGroupSheet() {
            uni.navigateTo({
                url: '/pages/group/create/create'
            });
        },

        closeSheets() {
            this.showAddSheet = false;
            this.showGroupSheet = false;
            this.showAliasSheet = false;
            this.groupKeyword = '';
        },

        openContactActionSheet(item) {
            uni.showActionSheet({
                itemList: ['设置备注', '发消息'],
                success: ({ tapIndex }) => {
                    if (tapIndex === 0) {
                        this.selectedContact = item;
                        this.contactAlias = item.alias || '';
                        this.showAliasSheet = true;
                        this.showAddSheet = false;
                        this.showGroupSheet = false;
                        return;
                    }

                    this.startPrivateChat(item);
                }
            });
        },

        async submitFriendRequest() {
            if (!this.selectedUser || this.submittingFriendRequest) {
                return;
            }

            this.submittingFriendRequest = true;

            try {
                await friendRequestApi.send({
                    receiverId: this.selectedUser.id,
                    message: this.friendMessage
                });
                await this.loadFriendRequests();
                await this.syncBadges();
                this.closeSheets();
                showToast('好友申请已发送');
            } catch (error) {
                console.error('发送好友申请失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.submittingFriendRequest = false;
            }
        },

        async acceptRequest(item) {
            if (!item?.id || this.requestLoadingId) {
                return;
            }

            this.requestLoadingId = item.id;

            try {
                await friendRequestApi.accept({
                    requestId: item.id,
                    remarkAlias: ''
                });
                await Promise.all([
                    this.loadFriendRequests(),
                    this.loadContacts()
                ]);
                await this.syncBadges();

                const searchTarget = this.searchResults.find((result) => result.id === item.senderId);
                if (searchTarget) {
                    searchTarget.isFriend = true;
                }

                showToast('已添加为好友');
            } catch (error) {
                console.error('接受好友申请失败', error);
                showToast(error.message || '处理失败');
            } finally {
                this.requestLoadingId = '';
            }
        },

        async rejectRequest(item) {
            if (!item?.id || this.requestLoadingId) {
                return;
            }

            this.requestLoadingId = item.id;

            try {
                await friendRequestApi.reject({
                    requestId: item.id
                });
                await this.loadFriendRequests();
                await this.syncBadges();
                showToast('已拒绝');
            } catch (error) {
                console.error('拒绝好友申请失败', error);
                showToast(error.message || '处理失败');
            } finally {
                this.requestLoadingId = '';
            }
        },

        toggleGroupMember(userId) {
            if (this.selectedGroupMemberIds.includes(userId)) {
                this.selectedGroupMemberIds = this.selectedGroupMemberIds.filter((id) => id !== userId);
                return;
            }

            this.selectedGroupMemberIds = [...this.selectedGroupMemberIds, userId];
        },

        async createGroupConversation() {
            if (!this.canCreateGroup) {
                showToast('至少选择一位好友');
                return;
            }

            this.creatingGroup = true;
            const title = this.groupTitle || `群聊(${this.selectedGroupMemberIds.length + 1})`;

            try {
                const conversation = await conversationApi.createGroup({
                    title,
                    initialMembers: this.selectedGroupMemberIds
                });

                this.closeSheets();
                this.selectedGroupMemberIds = [];
                this.groupTitle = '';
                this.groupKeyword = '';
                uni.$emit('conversation-refresh');
                await this.syncBadges();
                uni.navigateTo({
                    url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(title)}`
                });
            } catch (error) {
                console.error('创建群聊失败', error);
                showToast(error.message || '创建群聊失败');
            } finally {
                this.creatingGroup = false;
            }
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

                this.closeSheets();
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
        },

        resolveRequestStatus(status) {
            if (status === 1) {
                return '已通过';
            }

            if (status === 2) {
                return '已拒绝';
            }

            if (status === 3) {
                return '已忽略';
            }

            return '等待通过';
        },

        formatRequestTime(value) {
            const date = parseAppDate(value);
            if (!date || Number.isNaN(date.getTime())) {
                return '';
            }

            return `${date.getMonth() + 1}/${date.getDate()}`;
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    background: #111;
}

.top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 92rpx;
    padding: 0 28rpx;
    background: #111;
}

.title {
    color: #d8d8d8;
    font-size: 36rpx;
}

.manage-btn {
    color: #d8d8d8;
    font-size: 28rpx;
}

.search-box {
    padding: 10rpx 20rpx 18rpx;
    background: #111;
}

.search-inner {
    display: flex;
    align-items: center;
    height: 68rpx;
    padding: 0 22rpx;
    border-radius: 10rpx;
    background: #1b1b1b;
}

.search-icon {
    margin-right: 14rpx;
    color: #666;
    font-size: 32rpx;
    line-height: 1;
}

.search-input {
    flex: 1;
    height: 68rpx;
    color: #d8d8d8;
    font-size: 30rpx;
    pointer-events: none;
}

.content-scroll {
    height: calc(100vh - 176rpx);
    padding-bottom: 26rpx;
}

.action-list,
.section-card,
.contact-list {
    margin: 0 0 20rpx;
    overflow: hidden;
    border-radius: 0;
    background: #151515;
}

.action-row,
.person-row,
.request-row {
    display: flex;
    align-items: center;
    min-height: 112rpx;
    padding: 0 28rpx;
}

.action-row + .action-row,
.person-row + .person-row,
.request-row + .request-row {
    border-top: 1rpx solid #2a2a2a;
}

.action-icon,
.avatar {
    width: 78rpx;
    height: 78rpx;
    margin-right: 20rpx;
    border-radius: 12rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 30rpx;
    font-weight: 600;
}

.action-icon {
    background: transparent;
}

.action-icon-green {
    background: #07c160;
}

.action-icon-orange {
    background: #f4a43b;
}

.action-icon-blue {
    background: #1d8fe8;
}

.action-icon-red {
    background: #ee5b4f;
}

.action-icon-moments {
    position: relative;
    overflow: hidden;
    background: linear-gradient(145deg, #68d7ff, #4b86f6 48%, #ff7f6e);
}

.moments-dot {
    position: absolute;
    border-radius: 999rpx;
    background: rgba(255, 255, 255, 0.92);
}

.moments-dot-a {
    width: 28rpx;
    height: 28rpx;
    left: 16rpx;
    top: 14rpx;
}

.moments-dot-b {
    width: 18rpx;
    height: 18rpx;
    right: 16rpx;
    top: 22rpx;
}

.moments-dot-c {
    width: 36rpx;
    height: 36rpx;
    right: 18rpx;
    bottom: 12rpx;
}

.action-icon-text {
    color: #fff;
    font-size: 48rpx;
    font-weight: 300;
    line-height: 1;
}

.action-icon-image {
    width: 78rpx;
    height: 78rpx;
    border-radius: 12rpx;
    display: block;
}

.avatar-image {
    width: 100%;
    height: 100%;
    border-radius: inherit;
}

.brand-green,
.avatar-green {
    background: #2c3338;
}

.brand-blue {
    background: linear-gradient(180deg, #6fb9ff, #4d8ef6);
}

.avatar-amber {
    background: linear-gradient(180deg, #f9c76c, #f2a64d);
}

.avatar-gray {
    background: linear-gradient(180deg, #c5ccd8, #a5afbf);
}

.action-main,
.person-main {
    flex: 1;
    min-width: 0;
}

.action-title,
.person-name,
.sheet-user-name {
    display: block;
    color: #d8d8d8;
    font-size: 30rpx;
}

.person-name,
.person-sub,
.sheet-user-name,
.sheet-user-sub {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.action-sub,
.person-sub,
.request-time,
.section-meta,
.sheet-user-sub {
    color: #707070;
    font-size: 23rpx;
}

.action-tail {
    display: flex;
    align-items: center;
    gap: 14rpx;
}

.row-badge {
    min-width: 36rpx;
    height: 36rpx;
    padding: 0 10rpx;
    border-radius: 18rpx;
    background: var(--wx-danger);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 20rpx;
}

.arrow {
    color: #576b95;
    font-size: 25rpx;
}

.section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 24rpx 24rpx 16rpx;
}

.contacts-head {
    margin: 0 20rpx;
    padding: 10rpx 4rpx 14rpx;
}

.section-title {
    color: #8a8a8a;
    font-size: 24rpx;
}

.empty-card,
.empty-inline {
    padding: 48rpx 28rpx;
    text-align: center;
}

.empty-inline-title {
    display: block;
    margin-bottom: 12rpx;
    color: #d8d8d8;
    font-size: 28rpx;
}

.person-name-row {
    display: flex;
    align-items: center;
    gap: 12rpx;
    margin-bottom: 8rpx;
}

.friend-tag {
    padding: 4rpx 10rpx;
    border-radius: 999rpx;
    background: rgba(7, 193, 96, 0.12);
    color: var(--wx-brand);
    font-size: 20rpx;
}

.person-btn,
.mini-btn,
.sheet-submit {
    border-radius: 12rpx;
    font-size: 24rpx;
}

.person-btn {
    width: 132rpx;
    height: 60rpx;
    line-height: 60rpx;
    text-align: center;
}

.person-btn-brand,
.mini-btn-brand,
.sheet-submit {
    background: var(--wx-brand);
    color: #fff;
}

.person-btn-soft {
    background: #f1f7f3;
    color: var(--wx-brand);
}

.person-btn-disabled {
    background: #edf0f4;
    color: #9ca4b2;
}

.request-actions {
    display: flex;
    align-items: center;
    gap: 12rpx;
}

.mini-btn {
    min-width: 94rpx;
    height: 54rpx;
    padding: 0 16rpx;
    line-height: 54rpx;
    text-align: center;
}

.mini-btn-plain {
    background: #f0f1f4;
    color: var(--wx-text-2);
}

.request-status {
    color: var(--wx-text-3);
    font-size: 24rpx;
}

.sub-section-title {
    padding: 14rpx 24rpx 12rpx;
    color: var(--wx-text-3);
    font-size: 22rpx;
    background: #fafafa;
}

.section-letter {
    padding: 16rpx 24rpx 10rpx;
    color: #8a8a8a;
    font-size: 22rpx;
    background: #111;
}

.alphabet-index {
    position: fixed;
    right: 8rpx;
    top: 278rpx;
    bottom: 142rpx;
    z-index: 8;
    width: 34rpx;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: auto;
}

.alphabet-item {
    min-width: 34rpx;
    height: 28rpx;
    line-height: 28rpx;
    text-align: center;
    color: #5d5d5d;
    font-size: 20rpx;
    font-weight: 600;
}

.contact-symbol {
    position: relative;
    width: 44rpx;
    height: 44rpx;
    display: block;
}

.chat-only-symbol::before,
.public-symbol::before {
    content: '';
    position: absolute;
    inset: 7rpx;
    border-radius: 50%;
    background: #fff;
}

.chat-only-symbol::after {
    content: '+';
    position: absolute;
    right: -2rpx;
    bottom: -4rpx;
    color: #fff;
    font-size: 30rpx;
}

.group-symbol::before,
.group-symbol::after {
    content: '';
    position: absolute;
    border-radius: 50%;
    background: #fff;
}

.group-symbol::before {
    width: 22rpx;
    height: 22rpx;
    left: 5rpx;
    top: 5rpx;
    box-shadow: 16rpx 6rpx 0 -2rpx #fff;
}

.group-symbol::after {
    left: 0;
    bottom: 4rpx;
    width: 42rpx;
    height: 18rpx;
    border-radius: 18rpx 18rpx 5rpx 5rpx;
}

.tag-symbol {
    width: 36rpx;
    height: 28rpx;
    margin-top: 8rpx;
    background: #fff;
    transform: rotate(-35deg);
}

.tag-symbol::after {
    content: '';
    position: absolute;
    width: 8rpx;
    height: 8rpx;
    right: 5rpx;
    top: 5rpx;
    border-radius: 50%;
    background: #1d8fe8;
}

.public-symbol::after {
    content: '';
    position: absolute;
    left: 10rpx;
    top: 12rpx;
    width: 24rpx;
    height: 20rpx;
    border-radius: 4rpx;
    background: #1d8fe8;
}

.service-symbol::before {
    content: '';
    position: absolute;
    inset: 7rpx;
    border-radius: 4rpx;
    background: #fff;
}

.service-symbol::after {
    content: '';
    position: absolute;
    right: 4rpx;
    top: 16rpx;
    width: 16rpx;
    height: 22rpx;
    background: #fff;
}

.work-symbol::before,
.work-symbol::after {
    content: '';
    position: absolute;
    border: 4rpx solid #fff;
    border-radius: 50%;
}

.work-symbol::before {
    left: 2rpx;
    top: 9rpx;
    width: 26rpx;
    height: 22rpx;
}

.work-symbol::after {
    right: 3rpx;
    bottom: 8rpx;
    width: 18rpx;
    height: 18rpx;
}

.overlay {
    position: fixed;
    inset: 0;
    z-index: 20;
    background: rgba(0, 0, 0, 0.26);
    display: flex;
    align-items: flex-end;
    padding: 0 18rpx calc(124rpx + env(safe-area-inset-bottom));
}

.sheet-card {
    width: 100%;
    max-width: 710rpx;
    margin: 0 auto;
    padding: 28rpx 24rpx 28rpx;
    border-radius: 32rpx;
    background: #f7f7f7;
    box-shadow: 0 18rpx 48rpx rgba(0, 0, 0, 0.14);
}

.group-sheet {
    max-height: min(78vh, 980rpx);
}

.sheet-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 22rpx;
}

.sheet-title {
    font-size: 32rpx;
}

.sheet-close {
    color: #576b95;
    font-size: 26rpx;
}

.sheet-profile {
    display: flex;
    align-items: center;
    margin-bottom: 22rpx;
    padding: 20rpx;
    border-radius: 20rpx;
    background: #fff;
}

.large-avatar {
    width: 90rpx;
    height: 90rpx;
}

.sheet-profile-main {
    flex: 1;
    min-width: 0;
}

.sheet-textarea,
.sheet-input {
    width: 100%;
    padding: 18rpx 20rpx;
    border-radius: 18rpx;
    background: #fff;
    color: var(--wx-text);
    font-size: 28rpx;
}

.sheet-textarea {
    min-height: 112rpx;
    margin-bottom: 22rpx;
    line-height: 1.6;
}

.sheet-input {
    height: 86rpx;
    margin-bottom: 20rpx;
}

.group-name-row .sheet-input {
    margin-bottom: 14rpx;
}

.group-search {
    height: 72rpx;
    margin-bottom: 18rpx;
    padding: 0 20rpx;
    border-radius: 14rpx;
    background: #fff;
    display: flex;
    align-items: center;
}

.group-search-input {
    flex: 1;
    min-width: 0;
    height: 72rpx;
    color: var(--wx-text);
    font-size: 26rpx;
}

.selected-strip {
    display: flex;
    gap: 18rpx;
    margin-bottom: 18rpx;
    padding: 12rpx 4rpx 6rpx;
    overflow-x: auto;
    white-space: nowrap;
}

.selected-chip {
    width: 92rpx;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 8rpx;
    color: var(--wx-text-2);
}

.selected-avatar {
    width: 64rpx;
    height: 64rpx;
    margin-right: 0;
    border-radius: 10rpx;
    background: linear-gradient(180deg, #6bd88f, #39c36d);
    font-size: 24rpx;
}

.selected-name {
    width: 92rpx;
    overflow: hidden;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 20rpx;
}

.group-scroll {
    max-height: min(52vh, 720rpx);
    margin-bottom: 20rpx;
    border-radius: 20rpx;
    background: #fff;
}

.group-member-row {
    min-height: 104rpx;
}

.selector {
    width: 40rpx;
    height: 40rpx;
    margin-right: 22rpx;
    border-radius: 20rpx;
    border: 2rpx solid #c7ccd6;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 24rpx;
}

.selector.selected {
    border-color: var(--wx-brand);
    background: var(--wx-brand);
}

.group-empty {
    padding: 54rpx 24rpx;
    text-align: center;
    color: var(--wx-text-3);
    font-size: 24rpx;
}

.sheet-submit {
    width: 100%;
    height: 86rpx;
    line-height: 86rpx;
    text-align: center;
}

.sheet-submit[disabled] {
    background: #b7dcbf;
}
</style>
