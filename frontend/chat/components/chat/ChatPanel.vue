<template>
    <view class="chat-shell" :class="[appThemeClass, { embedded }]">
        <view class="chat-top" :style="{ paddingTop: (embedded ? 0 : statusBarHeight) + 'px' }">
            <button v-if="!embedded" class="nav-btn back-btn" aria-label="返回会话" @tap="goBack">
                <view class="back-icon" aria-hidden="true"></view>
            </button>
            <view class="chat-top-center">
                <text class="headline chat-title ellipsis">{{ chatTitle }}</text>
                <text v-if="Number(conversation.type) === 2" class="chat-sub">{{ `${conversation.memberCount || 0} 位成员` }}</text>
            </view>
            <button class="nav-btn more-btn" aria-label="聊天详情" @click="openMoreSheet">
                <view class="more-icon" aria-hidden="true"></view>
            </button>
        </view>

        <!-- #ifdef H5 -->
        <view
            class="message-scroll native-scroll"
            :class="{ restoring: historyRestoring || historyPreserveActive }"
            @scroll="handleNativeScroll"
            @touchstart.passive="handleHistoryTouchStart"
            @touchmove.passive="handleHistoryTouchMove"
            @touchend.passive="handleHistoryTouchEnd"
            @touchcancel.passive="handleHistoryTouchEnd"
        >
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <scroll-view
            class="message-scroll"
            :class="{ restoring: historyRestoring || historyPreserveActive }"
            scroll-y
            :scroll-into-view="scrollIntoView"
            :scroll-with-animation="scrollWithAnimation"
            :refresher-enabled="true"
            refresher-background="var(--wx-chat-bg)"
            :refresher-default-style="appThemeClass === 'im-theme-dark' ? 'white' : 'black'"
            :refresher-triggered="historyRefresherTriggered"
            :upper-threshold="80"
            @scroll="handleScroll"
            @scrolltoupper="loadMore"
            @refresherrefresh="loadMore"
            >
        <!-- #endif -->
            <view class="message-stack-wrap">
                <view
                    v-if="historyLoading || hasMore"
                    class="history-tip"
                    :class="{ active: historyPullDistance >= 56, loading: historyLoading }"
                    :style="historyTipStyle"
                >
                    <view class="history-spinner" :style="historySpinnerStyle">
                        <text class="history-spinner-dot"></text>
                    </view>
                    <text>{{ historyLoading ? '正在加载消息...' : historyTipText }}</text>
                </view>
                <view class="message-list">
                    <template v-for="(item, index) in messages" :key="item.id">
                        <text v-if="showTimestamp(item, index)" class="message-timestamp">{{ formatDateTime(item.createdAt) }}</text>
                        <view :id="`message-${item.id}`" class="message-row" :class="{ mine: item.senderId === currentUserId, highlighted: highlightedMessageId === item.id }">
                            <view v-if="item.senderId !== currentUserId" class="avatar" @tap="openMessageSenderDetail(item)">
                                <image v-if="item.senderAvatar" class="message-avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(item.senderName) }}</text>
                            </view>

                            <view class="message-main" :class="{ mine: item.senderId === currentUserId }">
                                <text v-if="item.senderId !== currentUserId && Number(conversation.type) === 2" class="sender">{{ item.senderName || '未知用户' }}</text>
                                <view class="bubble" :class="{ mine: item.senderId === currentUserId, recalled: !!item.recalledAt, media: isMediaMessage(item) }" @longpress="openMessageMenu(item)" @contextmenu.prevent="openMessageMenu(item)">
                                    <text v-if="item.recalledAt">{{ formatMessageContent(item) }}</text>
                                    <image
                                        v-else-if="Number(item.type) === 2"
                                        class="message-image"
                                        :style="getImageThumbStyle(item)"
                                        :src="item.content"
                                        mode="aspectFit"
                                        @load="handleImageLoad($event, item)"
                                        @tap.stop="previewImageMessage(item)"
                                    />
                                    <video
                                        v-else-if="Number(item.type) === 5"
                                        class="message-video"
                                        :src="item.content"
                                        controls
                                        object-fit="contain"
                                    />
                                    <view
                                        v-else-if="Number(item.type) === 4"
                                        class="voice-message"
                                        @tap.stop="playVoiceMessage(item)"
                                    >
                                        <view class="voice-message-icon">
                                            <text class="voice-message-source"></text>
                                            <text class="voice-message-wave voice-message-wave-one"></text>
                                            <text class="voice-message-wave voice-message-wave-two"></text>
                                        </view>
                                        <text class="voice-duration">{{ getVoiceDurationText(item) }}</text>
                                    </view>
                                    <block v-else v-for="(part, partIndex) in getMessageParts(item)" :key="`${item.id}-${partIndex}`">
                                        <text
                                            v-if="part.type === 'mention'"
                                            class="mention-text"
                                            @tap.stop="openMentionMessages(part, item)"
                                        >{{ part.text }}</text>
                                        <text v-else>{{ part.text }}</text>
                                    </block>
                                </view>
                                <button
                                    v-if="item.replyToMessageId && !item.recalledAt"
                                    class="message-quote"
                                    aria-label="查看引用的原消息"
                                    @tap.stop="openReplySource(item)"
                                >
                                    <text class="ellipsis">{{ quotePreview(item.replyToMessage) }}</text>
                                </button>
                            </view>

                            <view v-if="item.senderId === currentUserId" class="avatar mine-avatar" @tap="openMessageSenderDetail(item)">
                                <image v-if="item.senderAvatar" class="message-avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(item.senderName) }}</text>
                            </view>
                        </view>
                    </template>

                    <view v-if="!messages.length && !historyLoading" class="empty-card">
                        <text class="empty-text">发一条消息，开始今天的对话吧</text>
                    </view>

                    <view class="bottom-spacer" :style="{ height: embedded ? '16px' : `${composerHeight + 14}px` }"></view>
                    <view :id="bottomAnchorId"></view>
                </view>
            </view>
        <!-- #ifdef H5 -->
        </view>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        </scroll-view>
        <!-- #endif -->

        <view v-if="newMessageCount > 0" class="new-message-pill" :style="pillStyle" @click="jumpToLatest">
            <text class="new-message-arrow">↓</text>
            <text class="new-message-count">{{ newMessageCount > 99 ? '99+' : newMessageCount }}</text>
        </view>

        <view v-if="mentionResultVisible" class="mention-result-overlay" @tap="closeMentionResults">
            <view class="mention-result-sheet" @tap.stop>
                <view class="mention-result-head">
                    <text class="headline mention-result-title">{{ mentionResultTitle }}</text>
                    <text class="detail-close" @tap="closeMentionResults">关闭</text>
                </view>
                <scroll-view class="mention-result-list" scroll-y>
                    <view v-if="mentionResultLoading" class="history-tip">正在查找消息...</view>
                    <view v-else-if="!mentionResults.length" class="history-tip">没有找到相关消息</view>
                    <block v-else>
                        <view
                            v-for="message in mentionResults"
                            :key="message.id"
                            class="mention-result-item"
                            @tap="jumpToMentionMessage(message)"
                        >
                            <text class="mention-result-sender">{{ message.senderName || '未知用户' }}</text>
                            <text class="mention-result-content ellipsis">{{ message.content }}</text>
                            <text class="mention-result-time">{{ formatDateTime(message.createdAt) }}</text>
                        </view>
                    </block>
                </scroll-view>
            </view>
        </view>

        <view v-if="showMoreSheet" class="detail-overlay" @tap="closeMoreSheet">
            <view class="detail-sheet" @tap.stop>
                <view class="detail-sheet-head">
                    <text class="headline detail-title">{{ isGroupConversation ? '群聊详情' : '聊天详情' }}</text>
                    <text class="detail-close" @click="closeMoreSheet">关闭</text>
                </view>

                <view v-if="isGroupConversation" class="group-sheet-body">
                    <view class="member-panel wx-card">
                        <view class="member-panel-head">
                            <text class="section-label">聊天信息（{{ conversation.memberCount || conversation.members?.length || 0 }}）</text>
                            <text class="section-meta">{{ conversation.members?.length || 0 }} 人</text>
                        </view>
                        <view class="member-grid">
                            <view
                                v-for="member in visibleDetailMembers"
                                :key="member.id"
                                class="member-tile"
                                @tap="openMemberDetail(member)"
                                @longpress="openMemberAction(member)"
                            >
                                <view class="member-avatar">
                                    <image v-if="member.avatar" class="member-avatar-image" :src="member.avatar" mode="aspectFill" />
                                    <text v-else>{{ getAvatarText(memberDisplayName(member)) }}</text>
                                </view>
                                <text class="member-name ellipsis">{{ memberDisplayName(member) }}</text>
                                <text v-if="member.userId === conversation.creatorId" class="member-role">群主</text>
                            </view>
                            <view v-if="isGroupOwner" class="member-tile" @tap="openAddMemberSheet">
                                <view class="member-avatar add-member-avatar">
                                    <text>＋</text>
                                </view>
                                <text class="member-name ellipsis">添加</text>
                            </view>
                        </view>
                        <view v-if="hasMoreDetailMembers" class="more-members-row" @tap="expandDetailMembers">
                            <text>更多群成员⌄</text>
                        </view>
                    </view>

                    <view class="detail-list wx-card">
                        <view class="detail-line">
                            <text class="detail-line-label">群聊名称</text>
                            <text class="detail-line-value ellipsis">{{ conversation.title || '群聊' }}</text>
                            <text class="detail-chevron">›</text>
                        </view>
                        <view class="detail-line">
                            <text class="detail-line-label">群公告</text>
                            <text class="detail-line-value">未设置</text>
                            <text class="detail-chevron">›</text>
                        </view>
                        <view class="detail-line">
                            <text class="detail-line-label">查找聊天内容</text>
                            <text class="detail-chevron">›</text>
                        </view>
                    </view>

                    <button class="detail-danger-btn" @click="handleGroupPrimaryAction">
                        {{ isGroupOwner ? '解散群聊' : '退出群聊' }}
                    </button>
                </view>

                <view v-else class="private-sheet-body">
                    <view class="private-profile wx-card" @tap="openMemberDetail(privateChatUser)">
                        <view class="private-avatar">
                            <image v-if="privateChatUser.avatar" class="private-avatar-image" :src="privateChatUser.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(privateDisplayName) }}</text>
                        </view>
                        <view class="private-profile-main">
                            <text class="headline private-name">{{ privateDisplayName }}</text>
                            <text class="private-sub">@{{ privateChatUser.username || '-' }}</text>
                        </view>
                    </view>

                    <view class="wx-card private-form-card">
                        <view class="field-line">
                            <text class="field-label">好友备注</text>
                            <input v-model.trim="privateAlias" class="field-input" maxlength="24" placeholder="设置备注名称" />
                        </view>
                    </view>

                    <button class="detail-primary-btn" :disabled="!currentContact" @click="savePrivateAlias">
                        {{ currentContact ? '保存备注' : '当前不是好友' }}
                    </button>

                    <button v-if="currentContact" class="detail-danger-btn" @click="togglePrivateBlock">
                        {{ currentContact.isBlocked ? '移出黑名单' : '加入黑名单' }}
                    </button>
                </view>
            </view>
        </view>

        <view class="composer" :style="composerStyle">
            <view v-if="replyingTo" class="reply-draft">
                <view class="reply-draft-copy">
                    <text class="reply-draft-label ellipsis">回复 {{ replyingTo.senderName || '未知用户' }}</text>
                    <text class="reply-draft-preview ellipsis">{{ messagePreview(replyingTo) }}</text>
                </view>
                <button class="tool-btn reply-cancel" aria-label="取消回复" :disabled="sending" @tap="clearReply">
                    <text aria-hidden="true">×</text>
                </button>
            </view>
            <view v-if="showMentionPanel" class="mention-panel">
                <text class="mention-caption">选择要提及的成员</text>
                <scroll-view class="mention-scroll" scroll-y>
                    <view
                        v-for="member in mentionCandidates"
                        :key="member.userId"
                        class="mention-option"
                        @tap="insertMention(member)"
                    >
                        <view class="mention-avatar">
                            <image v-if="member.avatar" class="mention-avatar-image" :src="member.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(memberDisplayName(member)) }}</text>
                        </view>
                        <text class="mention-name ellipsis">{{ memberDisplayName(member) }}</text>
                    </view>
                    <text v-if="!mentionCandidates.length" class="mention-caption">没有找到符合条件的成员</text>
                </scroll-view>
            </view>

            <view v-if="showEmojiPanel" class="emoji-panel">
                <view v-if="favoriteImages.length" class="favorite-strip">
                    <view
                        v-for="item in favoriteImages"
                        :key="item.url"
                        class="favorite-image-item"
                        @tap="sendFavoriteImage(item)"
                        @longpress="removeFavoriteImage(item)"
                    >
                        <image class="favorite-image" :src="item.url" mode="aspectFill" />
                    </view>
                </view>
                <view class="emoji-grid">
                    <view
                        v-for="emoji in emojiList"
                        :key="emoji"
                        class="emoji-item"
                        @tap="insertEmoji(emoji)"
                    >
                        <text>{{ emoji }}</text>
                    </view>
                </view>
            </view>

            <view class="composer-inner">
                <textarea
                    v-model="draft"
                    :focus="inputFocused"
                    class="composer-input"
                    maxlength="1000"
                    placeholder="发送消息"
                    aria-label="发送消息"
                    auto-height
                    confirm-type="send"
                    cursor-spacing="16"
                    show-confirm-bar="false"
                    @input="handleDraftInput"
                    @focus="handleInputFocus"
                    @blur="handleInputBlur"
                    @confirm="sendMessage"
                />
                <view class="composer-toolbar">
                    <view class="composer-tools">
                        <button class="tool-btn emoji-btn" aria-label="表情" :aria-pressed="showEmojiPanel" @tap="toggleEmojiPanel">
                            <view class="emoji-icon" aria-hidden="true"></view>
                        </button>
                        <button class="tool-btn attach-btn" aria-label="添加附件" :disabled="sending" @tap="openAttachmentSheet">
                            <view class="attach-icon" aria-hidden="true"></view>
                        </button>
                        <button v-if="isGroupConversation" class="tool-btn mention-btn" aria-label="提及群成员" :aria-expanded="showMentionPanel" :disabled="sending" @tap="openMentionPicker">
                            <text aria-hidden="true">@</text>
                        </button>
                        <button class="tool-btn voice-btn" :class="{ recording: isRecording }" :aria-label="isRecording ? '结束录音' : '录制语音'" :disabled="sending" @tap="toggleVoiceRecording">
                            <view class="voice-entry-icon" aria-hidden="true">
                                <text class="voice-entry-dot"></text>
                                <text class="voice-entry-wave wave-one"></text>
                                <text class="voice-entry-wave wave-two"></text>
                            </view>
                        </button>
                    </view>
                    <button class="send-btn" :disabled="sending || !draft.trim()" @click="sendMessage">
                        {{ sending ? '发送中' : '发送' }}
                    </button>
                </view>
            </view>
            <view v-if="isRecording" class="recording-bar">
                <button class="recording-cancel-btn" @tap="cancelVoiceRecording">
                    <text>×</text>
                </button>
                <view class="recording-wave-pill" @tap="stopVoiceRecording">
                    <view class="recording-dots">
                        <text
                            v-for="dot in 8"
                            :key="dot"
                            class="recording-dot"
                            :style="{ animationDelay: `${dot * 0.08}s` }"
                        ></text>
                    </view>
                    <text class="recording-time">{{ recordingSeconds }}s</text>
                </view>
                <button class="recording-send-btn" @tap="stopVoiceRecording">
                    <text>↑</text>
                </button>
            </view>
        </view>

        <view v-if="showAddMemberSheet" class="add-member-overlay" @tap="closeAddMemberSheet">
            <view class="add-member-sheet" @tap.stop>
                <view class="detail-sheet-head">
                    <text class="headline detail-title">添加群成员</text>
                    <text class="detail-close" @tap="closeAddMemberSheet">关闭</text>
                </view>
                <view class="add-member-search">
                    <text class="search-icon">⌕</text>
                    <input v-model.trim="addMemberKeyword" class="add-member-input" placeholder="搜索好友" />
                </view>
                <view v-if="selectedAddMemberContacts.length" class="selected-add-strip">
                    <text class="selected-add-text">已选 {{ selectedAddMemberContacts.length }} 人</text>
                </view>
                <scroll-view class="add-member-list" scroll-y>
                    <view
                        v-for="contact in addMemberCandidates"
                        :key="contact.id"
                        class="add-member-row"
                        @tap="toggleAddMember(contact)"
                    >
                        <view class="selector" :class="{ selected: selectedAddMemberIds.includes(contact.contactUserId) }">
                            <text>{{ selectedAddMemberIds.includes(contact.contactUserId) ? '✓' : '' }}</text>
                        </view>
                        <view class="member-avatar add-contact-avatar">
                            <image v-if="contact.avatar" class="member-avatar-image" :src="contact.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(displayContactName(contact)) }}</text>
                        </view>
                        <view class="add-member-main">
                            <text class="add-member-name ellipsis">{{ displayContactName(contact) }}</text>
                            <text class="add-member-sub ellipsis">@{{ contact.username }}</text>
                        </view>
                    </view>
                    <view v-if="!addMemberCandidates.length" class="history-tip">没有可添加的好友</view>
                </scroll-view>
                <button class="detail-primary-btn" :disabled="!selectedAddMemberIds.length || addingMembers" @tap="submitAddMembers">
                    {{ addingMembers ? '添加中...' : `完成（${selectedAddMemberIds.length}）` }}
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import signalr from '@/utils/signalr.js';
import { contactApi, conversationApi, messageApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';
import { getTimeValue, parseAppDate } from '@/utils/time.js';

export default {
    props: {
        conversationId: { type: String, required: true },
        routeTitle: { type: String, default: '' },
        embedded: { type: Boolean, default: false },
        active: { type: Boolean, default: true }
    },
    emits: ['close'],
    data() {
        return {
            statusBarHeight: 0,
            disposed: false,
            conversation: {},
            messages: [],
            draft: '',
            replyingTo: null,
            highlightedMessageId: '',
            replyHighlightTimer: null,
            sending: false,
            historyLoading: false,
            hasMore: true,
            beforeSequence: null,
            currentUserId: '',
            scrollIntoView: '',
            scrollWithAnimation: false,
            bottomAnchorId: 'chat-bottom-anchor-init',
            composerHeight: 118,
            viewportHeight: 0,
            contentHeight: 0,
            keyboardHeight: 0,
            isNearBottom: true,
            newMessageCount: 0,
            layoutTimer: null,
            markReadTimer: null,
            followScrollTimer: null,
            pendingScrollToBottom: false,
            keyboardHandler: null,
            inputFocused: false,
            imageThumbs: {},
            scrollPulse: 0,
            loadingMoreLocked: false,
            historyPreserveActive: false,
            historyRestoring: false,
            lastHistoryLoadAt: 0,
            historyRefresherTriggered: false,
            historyPullStartY: 0,
            historyPullDistance: 0,
            historyPulling: false,
            showMoreSheet: false,
            contactsCache: [],
            currentContact: null,
            privateAlias: '',
            showMentionPanel: false,
            mentionQuery: '',
            selectedMentions: [],
            mentionResultVisible: false,
            mentionResultLoading: false,
            mentionResultTitle: '',
            mentionResults: [],
            showEmojiPanel: false,
            favoriteImages: [],
            showAddMemberSheet: false,
            addMemberKeyword: '',
            selectedAddMemberIds: [],
            addingMembers: false,
            detailMemberExpanded: false,
            isRecording: false,
            recordingSeconds: 0,
            recordTimer: null,
            recorderManager: null,
            recordingCanceled: false,
            h5MediaRecorder: null,
            h5RecordChunks: [],
            pasteHandler: null,
            emojiList: [
                '😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😎',
                '😢', '😭', '😡', '👍', '👎', '👏', '🙏', '💪',
                '🎉', '❤️', '🔥', '🌹', '☕', '🍻', '✅', '💯'
            ]
        };
    },
    computed: {
        chatTitle() {
            if (!this.isGroupConversation && this.privateChatUser.userId) {
                return this.privateDisplayName;
            }
            return this.conversation.title || this.routeTitle || '聊天';
        },

        isGroupConversation() {
            return Number(this.conversation.type) === 2;
        },

        isGroupOwner() {
            return this.isGroupConversation && this.conversation.creatorId === this.currentUserId;
        },

        privateChatUser() {
            if (this.isGroupConversation) {
                return {};
            }

            return (this.conversation.members || []).find((item) => item.userId !== this.currentUserId) || {};
        },

        privateDisplayName() {
            return this.currentContact?.alias || this.privateChatUser.nickname || this.privateChatUser.username || this.routeTitle || '聊天对象';
        },

        groupMembers() {
            return (this.conversation.members || []).filter((item) => item.userId !== this.currentUserId);
        },

        visibleDetailMembers() {
            const members = this.conversation.members || [];
            return this.detailMemberExpanded ? members : members.slice(0, this.isGroupOwner ? 19 : 20);
        },

        hasMoreDetailMembers() {
            return !this.detailMemberExpanded && (this.conversation.members || []).length > (this.isGroupOwner ? 19 : 20);
        },

        addMemberCandidates() {
            const existingUserIds = new Set((this.conversation.members || []).map((member) => member.userId));
            const keyword = this.addMemberKeyword.trim().toLowerCase();

            return this.contactsCache
                .filter((contact) => {
                    const userId = contact.contactUserId || contact.id;
                    if (!userId || existingUserIds.has(userId)) {
                        return false;
                    }

                    if (!keyword) {
                        return true;
                    }

                    const text = [
                        contact.alias,
                        contact.nickname,
                        contact.username
                    ].filter(Boolean).join(' ').toLowerCase();

                    return text.includes(keyword);
                })
                .sort((left, right) => this.displayContactName(left).localeCompare(
                    this.displayContactName(right),
                    'zh-Hans-u-co-pinyin',
                    { sensitivity: 'base' }
                ));
        },

        selectedAddMemberContacts() {
            return this.contactsCache.filter((contact) => this.selectedAddMemberIds.includes(contact.contactUserId || contact.id));
        },

        mentionCandidates() {
            const keyword = (this.mentionQuery || '').trim().toLowerCase();
            const members = this.groupMembers;

            if (!keyword) {
                return members.slice(0, 8);
            }

            return members
                .filter((member) => {
                    const name = this.memberDisplayName(member).toLowerCase();
                    const username = (member.username || '').toLowerCase();
                    return name.includes(keyword) || username.includes(keyword);
                })
                .slice(0, 8);
        },

        composerStyle() {
            return {
                bottom: `${this.keyboardHeight}px`
            };
        },

        pillStyle() {
            return {
                bottom: `${this.keyboardHeight + this.composerHeight + 18}px`
            };
        },

        historyTipText() {
            if (this.historyPullDistance >= 56) {
                return '释放加载历史消息';
            }

            return '下拉查看更多消息';
        },

        historyTipStyle() {
            const pullOffset = Math.min(this.historyPullDistance * 0.34, 28);
            return {
                transform: `translateY(${pullOffset}rpx)`
            };
        },

        historySpinnerStyle() {
            if (this.historyLoading) {
                return {};
            }

            const rotate = Math.min(this.historyPullDistance * 4.2, 240);
            return {
                transform: `rotate(${rotate}deg)`
            };
        }
    },
    watch: {
        active(visible) {
            if (visible && this.isNearBottom) {
                this.queueMarkAllRead();
            }
            if (!visible && this.isRecording) {
                this.cancelVoiceRecording();
            }
        }
    },
    mounted() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        const user = getUserInfo();
        this.currentUserId = user?.id || user?.userId || '';

        signalr.on('ReceiveMessage', this.handleRealtimeMessage);
        signalr.on('MessageRecalled', this.handleMessageRecalled);
        signalr.on('Reconnected', this.handleRealtimeReconnected);
        this.loadFavoriteImages();
        this.initVoiceRecorder();
        this.bindPasteImage();
        this.bindKeyboardEvents();

        this.initPage();
    },
    beforeUnmount() {
        this.disposed = true;
        if (this.isRecording) {
            this.cancelVoiceRecording();
        }
        signalr.off('ReceiveMessage', this.handleRealtimeMessage);
        signalr.off('MessageRecalled', this.handleMessageRecalled);
        signalr.off('Reconnected', this.handleRealtimeReconnected);

        if (this.layoutTimer) {
            clearTimeout(this.layoutTimer);
        }

        if (this.markReadTimer) {
            clearTimeout(this.markReadTimer);
        }

        if (this.followScrollTimer) {
            clearTimeout(this.followScrollTimer);
        }

        clearTimeout(this.replyHighlightTimer);

        if (this.recordTimer) {
            clearInterval(this.recordTimer);
        }

        this.unbindPasteImage();

        if (typeof uni.offKeyboardHeightChange === 'function' && this.keyboardHandler) {
            uni.offKeyboardHeightChange(this.keyboardHandler);
        }
    },
    methods: {
        async initPage() {
            await Promise.all([
                this.loadConversationDetail(),
                this.loadHistory()
            ]);

            if (this.disposed) {
                return;
            }
            this.scrollWithAnimation = false;
            this.ensureBottomVisible(true);
            this.queueMarkAllRead();
        },

        bindKeyboardEvents() {
            if (typeof uni.onKeyboardHeightChange !== 'function') {
                return;
            }

            this.keyboardHandler = ({ height }) => {
                this.keyboardHeight = height || 0;
                this.ensureBottomVisible(this.isNearBottom);
            };

            uni.onKeyboardHeightChange(this.keyboardHandler);
        },

        loadFavoriteImages() {
            const raw = uni.getStorageSync('favoriteImages');
            try {
                this.favoriteImages = typeof raw === 'string' ? JSON.parse(raw) : (raw || []);
            } catch (error) {
                this.favoriteImages = [];
            }
        },

        saveFavoriteImages() {
            uni.setStorageSync('favoriteImages', JSON.stringify(this.favoriteImages.slice(0, 48)));
        },

        addFavoriteImage(item) {
            if (!item?.content) {
                return;
            }

            const exists = this.favoriteImages.some((favorite) => favorite.url === item.content);
            if (!exists) {
                this.favoriteImages = [
                    {
                        url: item.content,
                        savedAt: new Date().toISOString()
                    },
                    ...this.favoriteImages
                ].slice(0, 48);
                this.saveFavoriteImages();
            }

            showToast(exists ? '已收藏过' : '已添加到表情');
        },

        removeFavoriteImage(item) {
            uni.showActionSheet({
                itemList: ['移除表情'],
                success: () => {
                    this.favoriteImages = this.favoriteImages.filter((favorite) => favorite.url !== item.url);
                    this.saveFavoriteImages();
                }
            });
        },

        async sendFavoriteImage(item) {
            if (!item?.url || this.sending) {
                return;
            }

            this.sending = true;
            try {
                await this.sendUploadedMediaMessage({
                    fileUrl: item.url,
                    fileName: 'favorite-image',
                    contentType: 'image/favorite',
                    fileSize: 0
                }, 2, {
                    favorite: true
                });
            } catch (error) {
                console.error('发送表情失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
            }
        },

        bindPasteImage() {
            // #ifdef H5
            if (typeof window === 'undefined') {
                return;
            }

            this.pasteHandler = (event) => {
                if (!this.active || (this.embedded && !this.$el.contains(document.activeElement))) {
                    return;
                }

                const items = Array.from(event.clipboardData?.items || []);
                const imageItem = items.find((item) => item.type?.startsWith('image/'));
                const file = imageItem?.getAsFile?.();
                if (!file) {
                    return;
                }

                event.preventDefault();
                this.sendClipboardImage(file);
            };

            window.addEventListener('paste', this.pasteHandler, { passive: false });
            // #endif
        },

        unbindPasteImage() {
            // #ifdef H5
            if (typeof window !== 'undefined' && this.pasteHandler) {
                window.removeEventListener('paste', this.pasteHandler, { passive: false });
            }
            // #endif
        },

        async sendClipboardImage(file) {
            if (!file || this.sending) {
                return;
            }

            this.sending = true;
            uni.showLoading({
                title: '图片发送中...'
            });

            try {
                const uploadResult = await messageApi.uploadMediaFile(file);
                await this.sendUploadedMediaMessage(uploadResult, 2, {
                    pasted: true
                });
            } catch (error) {
                console.error('粘贴图片发送失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
                uni.hideLoading();
            }
        },

        async loadConversationDetail() {
            try {
                this.conversation = await conversationApi.getDetail(this.conversationId);
                this.detailMemberExpanded = false;
                if (!this.isGroupConversation) {
                    await this.preparePrivateContext();
                }
            } catch (error) {
                console.error('加载会话详情失败', error);
            }
        },

        async loadHistory(options = {}) {
            const { preservePosition = false } = options;
            if (this.historyLoading || !this.hasMore) {
                return;
            }

            const shouldPreservePosition = preservePosition && this.messages.length > 0;
            let restoreScheduled = false;
            this.historyLoading = true;
            if (shouldPreservePosition) {
                this.beginHistoryPreserve();
            }
            const anchorMessageId = shouldPreservePosition ? this.messages[0]?.id : '';
            const nativeScrollState = shouldPreservePosition ? this.captureNativeScrollState() : null;
            const previousBeforeSequence = this.beforeSequence;

            try {
                const result = await messageApi.getHistory(this.conversationId, this.beforeSequence, 30);
                const incoming = result?.messages || [];

                if (!incoming.length) {
                    this.hasMore = false;
                    return;
                }

                const deduped = incoming.filter((incomingItem) => !this.messages.some((existing) => existing.id === incomingItem.id));
                const incomingMinSequence = incoming.reduce((min, item) => Math.min(min, Number(item.sequence) || min), Number.MAX_SAFE_INTEGER);
                if (!deduped.length && previousBeforeSequence && incomingMinSequence >= previousBeforeSequence) {
                    this.hasMore = false;
                    return;
                }
                if (deduped.length) {
                    this.messages = [...deduped, ...this.messages].sort((left, right) => left.sequence - right.sequence);
                }
                this.beforeSequence = Number.isFinite(incomingMinSequence) && incomingMinSequence !== Number.MAX_SAFE_INTEGER
                    ? incomingMinSequence
                    : this.messages[0]?.sequence || null;
                this.hasMore = !!result?.hasMore;

                if (shouldPreservePosition && anchorMessageId) {
                    const restored = this.restoreNativeScrollState(nativeScrollState);
                    if (!restored) {
                        this.scrollToMessage(anchorMessageId, { preserveHistoryPosition: true });
                    }
                    restoreScheduled = true;
                } else {
                    this.ensureBottomVisible(true);
                }
            } catch (error) {
                console.error('加载历史消息失败', error);
                showToast(error.message || '加载消息失败');
            } finally {
                this.historyLoading = false;
                if (shouldPreservePosition && !restoreScheduled) {
                    this.finishHistoryPreserve();
                }
            }
        },

        beginHistoryPreserve() {
            this.historyPreserveActive = true;
            this.historyRestoring = true;
            this.pendingScrollToBottom = false;
            this.scrollWithAnimation = false;
            this.scrollIntoView = '';
            this.historyPullDistance = 0;

            if (this.followScrollTimer) {
                clearTimeout(this.followScrollTimer);
                this.followScrollTimer = null;
            }
        },

        finishHistoryPreserve(delay = 0) {
            const finish = () => {
                this.historyPreserveActive = false;
                this.historyRestoring = false;
                this.scrollWithAnimation = false;
            };

            if (delay > 0) {
                setTimeout(finish, delay);
                return;
            }

            finish();
        },

        async loadMore() {
            const now = Date.now();
            if (!this.hasMore || this.historyLoading || this.loadingMoreLocked || now - this.lastHistoryLoadAt < 360) {
                this.historyRefresherTriggered = false;
                return;
            }

            this.lastHistoryLoadAt = now;
            this.loadingMoreLocked = true;
            this.historyRefresherTriggered = true;
            try {
                await this.loadHistory({
                    preservePosition: true
                });
            } finally {
                this.historyRefresherTriggered = false;
                setTimeout(() => {
                    this.loadingMoreLocked = false;
                }, 260);
            }
        },

        async sendMessage() {
            const content = this.draft.trim();
            if (!content || this.sending) {
                return;
            }

            this.sending = true;

            try {
                const result = await messageApi.send({
                    conversationId: this.conversationId,
                    messageType: 1,
                    content,
                    replyToMessageId: this.replyingTo?.id,
                    extraData: this.buildMessageExtraData()
                });

                this.upsertMessage(result);
                this.replyingTo = null;
                this.draft = '';
                this.selectedMentions = [];
                this.showMentionPanel = false;
                this.showEmojiPanel = false;
                this.newMessageCount = 0;
                this.ensureBottomVisible(true);
                this.queueMarkAllRead();
                uni.$emit('conversation-refresh');
                this.restoreComposerFocus();
            } catch (error) {
                console.error('发送消息失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
            }
        },

        async markAllRead() {
            try {
                await messageApi.markRead(this.conversationId, []);
                uni.$emit('conversation-refresh');
            } catch (error) {
                console.error('标记已读失败', error);
            }
        },

        queueMarkAllRead() {
            if (!this.active || this.disposed) {
                return;
            }

            if (this.markReadTimer) {
                clearTimeout(this.markReadTimer);
            }

            this.markReadTimer = setTimeout(() => {
                if (this.active && !this.disposed) {
                    this.markAllRead();
                }
            }, 180);
        },

        async openMessageMenu(item) {
            if (item.recalledAt) {
                return;
            }

            const options = ['回复'];
            if (Number(item.type) === 2) {
                options.push('添加到表情');
            }

            const canRecall = item.senderId === this.currentUserId && !this.isRecallExpired(item);
            if (item.senderId === this.currentUserId) {
                options.push(canRecall ? '撤回' : '超过 2 分钟不可撤回');
            }

            uni.showActionSheet({
                itemList: options,
                success: async ({ tapIndex }) => {
                    const action = options[tapIndex];
                    if (action === '回复') {
                        if (!this.sending && !item.recalledAt) {
                            this.replyingTo = item;
                            this.showEmojiPanel = false;
                            this.scheduleLayoutMeasure();
                            this.restoreComposerFocus();
                        }
                        return;
                    }

                    if (action === '添加到表情') {
                        this.addFavoriteImage(item);
                        return;
                    }

                    if (action !== '撤回') {
                        return;
                    }

                    try {
                        await messageApi.recall(item.id);
                    } catch (error) {
                        console.error('撤回消息失败', error);
                        showToast(error.message || '撤回失败');
                    }
                }
            });
        },

        clearReply() {
            this.replyingTo = null;
            this.scheduleLayoutMeasure(this.isNearBottom);
        },

        messagePreview(item) {
            if (item.recalledAt) {
                return '原消息已撤回';
            }
            const mediaLabels = { 2: '[图片]', 3: '[文件]', 4: '[语音]', 5: '[视频]' };
            return mediaLabels[item.type] || item.content || '消息';
        },

        quotePreview(item) {
            if (!item || item.recalledAt) {
                return item ? '原消息已撤回' : '原消息不可用';
            }
            return `${item.senderName || '未知用户'}：${this.messagePreview(item)}`;
        },

        async openReplySource(reply) {
            const target = this.messages.find((item) => item.id === reply.replyToMessageId);
            const preview = reply.replyToMessage;
            if (target && !target.recalledAt) {
                this.highlightedMessageId = target.id;
                clearTimeout(this.replyHighlightTimer);
                this.replyHighlightTimer = setTimeout(() => {
                    this.highlightedMessageId = '';
                }, 1600);
                this.scrollToMessage(target.id);
                return;
            }

            if (!preview || preview.recalledAt || target?.recalledAt) {
                showToast(preview?.recalledAt || target?.recalledAt ? '原消息已撤回' : '原消息不可用');
                return;
            }

            try {
                const page = await messageApi.getHistory(this.conversationId, preview.sequence + 1, 1);
                const original = page.messages.find((item) => item.id === reply.replyToMessageId);
                if (!original || original.recalledAt) {
                    showToast(original ? '原消息已撤回' : '原消息不可用');
                    return;
                }
                if (Number(original.type) === 2) {
                    this.previewImageMessage(original);
                    return;
                }
                uni.showModal({
                    title: original.senderName || '原消息',
                    content: this.messagePreview(original),
                    showCancel: false,
                    confirmText: '关闭'
                });
            } catch (error) {
                showToast(error.message || '加载原消息失败');
            }
        },

        handleRealtimeMessage(payload) {
            if (payload.conversationId !== this.conversationId) {
                return;
            }

            const isOwnMessage = payload.senderId === this.currentUserId;
            const isComposing = this.inputFocused && !!this.draft.trim();
            const shouldFollow = isOwnMessage || (this.isNearBottom && !isComposing);
            this.upsertMessage(payload);

            if (shouldFollow) {
                this.newMessageCount = 0;
                this.ensureBottomVisible(true);
                this.queueMarkAllRead();
            } else {
                this.newMessageCount += 1;
            }
        },

        handleMessageRecalled(payload) {
            if (payload.conversationId !== this.conversationId) {
                return;
            }

            const recalledAt = payload.recalledAt || new Date().toISOString();
            for (const message of this.messages) {
                if (message.id === payload.messageId) {
                    message.recalledAt = recalledAt;
                }
                if (message.replyToMessageId === payload.messageId) {
                    message.replyToMessage = { ...message.replyToMessage, recalledAt, content: '' };
                }
            }
            if (this.replyingTo?.id === payload.messageId) {
                this.clearReply();
            }
        },

        async handleRealtimeReconnected() {
            try {
                const result = await messageApi.getHistory(this.conversationId, null, 30);
                const incoming = result?.messages || [];
                incoming.forEach((item) => this.upsertMessage(item));
                await this.loadConversationDetail();
                uni.$emit('conversation-refresh');
                this.ensureBottomVisible(this.isNearBottom);
            } catch (error) {
                console.error('重连后同步消息失败', error);
            }
        },

        handleScroll(event) {
            const detail = event.detail || {};
            const scrollHeight = detail.scrollHeight || 0;
            const scrollTop = detail.scrollTop || 0;
            this.updateScrollMetrics(scrollHeight, scrollTop);
        },

        handleNativeScroll(event) {
            const target = event?.target;
            if (!target) {
                return;
            }

            this.updateScrollMetrics(target.scrollHeight || 0, target.scrollTop || 0);

            if (target.scrollTop <= 12 && !this.historyPulling && !this.shouldHoldHistoryPosition()) {
                this.loadMore();
            }
        },

        handleHistoryTouchStart(event) {
            // #ifdef H5
            const container = this.getH5ScrollContainer();
            if (!container || container.scrollTop > 2 || !this.hasMore || this.historyLoading) {
                this.historyPulling = false;
                this.historyPullDistance = 0;
                return;
            }

            const touch = event?.touches?.[0];
            this.historyPullStartY = touch?.clientY || 0;
            this.historyPulling = !!this.historyPullStartY;
            this.historyPullDistance = 0;
            // #endif
        },

        handleHistoryTouchMove(event) {
            // #ifdef H5
            if (!this.historyPulling) {
                return;
            }

            const touch = event?.touches?.[0];
            const distance = (touch?.clientY || 0) - this.historyPullStartY;
            this.historyPullDistance = Math.max(distance, 0);
            // #endif
        },

        handleHistoryTouchEnd() {
            // #ifdef H5
            if (!this.historyPulling) {
                return;
            }

            const shouldLoad = this.historyPullDistance >= 56;
            this.historyPulling = false;
            this.historyPullDistance = 0;

            if (shouldLoad) {
                this.loadMore();
            }
            // #endif
        },

        updateScrollMetrics(scrollHeight, scrollTop) {
            this.contentHeight = scrollHeight;
            const distanceToBottom = scrollHeight - scrollTop - this.viewportHeight;
            const nearBottom = distanceToBottom <= Math.max(this.composerHeight + 40, 180);
            this.isNearBottom = nearBottom;

            if (nearBottom && this.newMessageCount > 0) {
                this.newMessageCount = 0;
                this.queueMarkAllRead();
            }
        },

        handleDraftInput() {
            this.syncMentionPanel();
            this.syncSelectedMentions();
            this.scheduleLayoutMeasure(false);
        },

        isRecallExpired(item) {
            const createdAt = parseAppDate(item.createdAt);
            if (!createdAt || Number.isNaN(createdAt.getTime())) {
                return false;
            }

            return Date.now() - createdAt.getTime() > 2 * 60 * 1000;
        },

        async openAttachmentSheet() {
            if (this.sending) {
                return;
            }

            uni.showActionSheet({
                itemList: ['发送图片', '发送视频', this.isRecording ? '停止录音并发送' : '录制语音'],
                success: ({ tapIndex }) => {
                    if (tapIndex === 0) {
                        this.chooseImageMessage();
                        return;
                    }

                    if (tapIndex === 1) {
                        this.chooseVideoMessage();
                        return;
                    }

                    this.toggleVoiceRecording();
                }
            });
        },

        chooseImageMessage() {
            uni.chooseImage({
                count: 1,
                sizeType: ['compressed', 'original'],
                sourceType: ['album', 'camera'],
                success: ({ tempFilePaths }) => {
                    const filePath = tempFilePaths?.[0];
                    if (filePath) {
                        this.sendMediaMessage(filePath, 2);
                    }
                }
            });
        },

        chooseVideoMessage() {
            uni.chooseVideo({
                sourceType: ['album', 'camera'],
                compressed: true,
                maxDuration: 60,
                success: ({ tempFilePath }) => {
                    if (tempFilePath) {
                        this.sendMediaMessage(tempFilePath, 5);
                    }
                }
            });
        },

        async sendMediaMessage(filePath, messageType, duration = 0) {
            if (!filePath || this.sending) {
                return;
            }

            this.sending = true;
            uni.showLoading({
                title: messageType === 2 ? '图片发送中...' : messageType === 4 ? '语音发送中...' : '视频发送中...'
            });

            try {
                const uploadResult = await messageApi.uploadMedia(filePath);
                await this.sendUploadedMediaMessage(uploadResult, messageType, { duration });
            } catch (error) {
                console.error('发送媒体消息失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
                uni.hideLoading();
            }
        },

        async sendUploadedMediaMessage(uploadResult, messageType, extra = {}) {
            const replyToMessageId = this.replyingTo?.id;
            const result = await messageApi.send({
                conversationId: this.conversationId,
                messageType,
                content: uploadResult.fileUrl,
                replyToMessageId,
                extraData: JSON.stringify({
                    fileName: uploadResult.fileName,
                    fileSize: uploadResult.fileSize,
                    contentType: uploadResult.contentType,
                    duration: extra.duration || 0,
                    ...extra
                })
            });

            this.upsertMessage(result);
            if (this.replyingTo?.id === replyToMessageId) {
                this.replyingTo = null;
            }
            this.showMentionPanel = false;
            this.showEmojiPanel = false;
            this.newMessageCount = 0;
            this.ensureBottomVisible(true);
            this.queueMarkAllRead();
            uni.$emit('conversation-refresh');
            this.restoreComposerFocus();
            return result;
        },

        initVoiceRecorder() {
            // #ifdef H5
            return;
            // #endif

            // #ifndef H5
            const getRecorderManager = uni.getRecorderManager;
            if (typeof getRecorderManager !== 'function') {
                return;
            }

            const recorderManager = getRecorderManager();
            const canUseRecorder = recorderManager
                && typeof recorderManager.onStop === 'function'
                && typeof recorderManager.onError === 'function'
                && typeof recorderManager.start === 'function'
                && typeof recorderManager.stop === 'function';

            if (!canUseRecorder) {
                this.recorderManager = null;
                return;
            }

            this.recorderManager = recorderManager;
            this.recorderManager.onStop(({ tempFilePath, duration } = {}) => {
                if (this.disposed || !this.active) {
                    return;
                }
                this.finishVoiceRecording(tempFilePath, Math.round((duration || this.recordingSeconds * 1000) / 1000));
            });
            this.recorderManager.onError((error) => {
                if (this.disposed || !this.active) {
                    return;
                }
                console.error('录音失败', error);
                this.resetRecordingState();
                showToast('录音失败');
            });
            // #endif
        },

        async toggleVoiceRecording() {
            if (this.isRecording) {
                this.stopVoiceRecording();
                return;
            }

            await this.startVoiceRecording();
        },

        async startVoiceRecording() {
            if (this.sending || this.isRecording) {
                return;
            }

            // #ifdef H5
            if (!this.canUseH5VoiceRecorder()) {
                showToast(this.getH5VoiceUnsupportedText());
                return;
            }
            // #endif

            // #ifndef H5
            if (!this.recorderManager) {
                showToast('当前环境不支持录音');
                return;
            }
            // #endif

            this.recordingCanceled = false;
            this.recordingSeconds = 0;
            this.showEmojiPanel = false;
            this.showMentionPanel = false;

            // #ifdef H5
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (this.disposed || !this.active) {
                    stream.getTracks().forEach((track) => track.stop());
                    return;
                }
                this.startRecordingTimer();
                this.isRecording = true;
                this.h5RecordChunks = [];
                this.h5MediaRecorder = new MediaRecorder(stream);
                this.h5MediaRecorder.ondataavailable = (event) => {
                    if (event.data?.size) {
                        this.h5RecordChunks.push(event.data);
                    }
                };
                this.h5MediaRecorder.onstop = () => {
                    stream.getTracks().forEach((track) => track.stop());
                    if (this.recordingCanceled) {
                        return;
                    }
                    const blob = new Blob(this.h5RecordChunks, { type: this.h5MediaRecorder.mimeType || 'audio/webm' });
                    const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type });
                    this.finishVoiceFile(file, this.recordingSeconds);
                };
                this.h5MediaRecorder.start();
                return;
            } catch (error) {
                console.error('浏览器录音失败', error);
                this.resetRecordingState();
                showToast(error?.name === 'NotAllowedError' ? '请允许浏览器访问麦克风' : '无法使用麦克风');
                return;
            }
            // #endif

            this.startRecordingTimer();
            this.isRecording = true;
            this.recorderManager.start({
                duration: 60000,
                format: 'mp3'
            });
        },

        startRecordingTimer() {
            if (this.recordTimer) {
                clearInterval(this.recordTimer);
            }

            this.recordTimer = setInterval(() => {
                this.recordingSeconds += 1;
                if (this.recordingSeconds >= 60) {
                    this.stopVoiceRecording();
                }
            }, 1000);
        },

        canUseH5VoiceRecorder() {
            // #ifdef H5
            return typeof window !== 'undefined'
                && (window.isSecureContext || window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1')
                && typeof navigator !== 'undefined'
                && !!navigator.mediaDevices?.getUserMedia
                && typeof MediaRecorder !== 'undefined'
                && typeof FormData !== 'undefined'
                && typeof fetch !== 'undefined';
            // #endif

            return false;
        },

        getH5VoiceUnsupportedText() {
            // #ifdef H5
            if (typeof window !== 'undefined'
                && !window.isSecureContext
                && window.location?.hostname !== 'localhost'
                && window.location?.hostname !== '127.0.0.1') {
                return '线上录音需要 HTTPS 环境';
            }

            if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                return '当前浏览器不支持录音';
            }

            return '当前环境不支持语音上传';
            // #endif

            return '当前环境不支持录音';
        },

        stopVoiceRecording() {
            if (!this.isRecording) {
                return;
            }

            if (this.h5MediaRecorder) {
                if (this.h5MediaRecorder.state !== 'inactive') {
                    this.h5MediaRecorder.stop();
                }
                return;
            }

            if (this.recorderManager && typeof this.recorderManager.stop === 'function') {
                this.recorderManager.stop();
            } else {
                this.resetRecordingState();
                showToast('当前环境不支持录音');
            }
        },

        cancelVoiceRecording() {
            this.recordingCanceled = true;
            if (this.h5MediaRecorder) {
                if (this.h5MediaRecorder.state !== 'inactive') {
                    this.h5MediaRecorder.stop();
                }
            } else {
                this.recorderManager?.stop?.();
            }
            this.resetRecordingState();
        },

        resetRecordingState() {
            this.isRecording = false;
            this.h5MediaRecorder = null;
            this.h5RecordChunks = [];
            if (this.recordTimer) {
                clearInterval(this.recordTimer);
                this.recordTimer = null;
            }
        },

        async finishVoiceRecording(tempFilePath, duration) {
            if (this.recordingCanceled) {
                this.resetRecordingState();
                return;
            }

            this.resetRecordingState();
            await this.sendMediaMessage(tempFilePath, 4, duration);
        },

        async finishVoiceFile(file, duration) {
            if (this.recordingCanceled) {
                this.resetRecordingState();
                return;
            }

            this.resetRecordingState();
            this.sending = true;
            uni.showLoading({ title: '语音发送中...' });
            try {
                const uploadResult = await messageApi.uploadMediaFile(file);
                await this.sendUploadedMediaMessage(uploadResult, 4, { duration });
            } catch (error) {
                console.error('发送语音失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
                uni.hideLoading();
            }
        },

        handleInputFocus() {
            this.inputFocused = true;
            this.showEmojiPanel = false;
        },

        handleInputBlur() {
            this.inputFocused = false;
            this.keyboardHeight = 0;
        },

        restoreComposerFocus() {
            this.inputFocused = false;
            this.$nextTick(() => {
                setTimeout(() => {
                    this.inputFocused = true;
                    this.ensureBottomVisible(true);
                }, 80);
            });
        },

        jumpToLatest() {
            this.newMessageCount = 0;
            this.ensureBottomVisible(true);
            this.queueMarkAllRead();
        },

        upsertMessage(message) {
            const index = this.messages.findIndex((item) => item.id === message.id);
            if (index >= 0) {
                this.messages.splice(index, 1, {
                    ...this.messages[index],
                    ...message
                });
            } else {
                this.messages.push(message);
            }

            this.messages = this.messages.sort((left, right) => left.sequence - right.sequence);
            this.beforeSequence = this.messages[0]?.sequence || null;
        },

        handleImageLoad(event, item) {
            const detail = event.detail || {};
            const width = detail.width || detail.naturalWidth || 0;
            const height = detail.height || detail.naturalHeight || 0;
            if (!item?.id || !width || !height) {
                return;
            }

            const maxWidth = 420;
            const maxHeight = 520;
            const minWidth = 150;
            const minHeight = 120;
            const ratio = width / height;
            let thumbWidth;
            let thumbHeight;

            if (ratio >= 1) {
                thumbWidth = maxWidth;
                thumbHeight = Math.max(minHeight, Math.round(maxWidth / ratio));
                if (thumbHeight > maxHeight) {
                    thumbHeight = maxHeight;
                    thumbWidth = Math.round(maxHeight * ratio);
                }
            } else {
                thumbHeight = maxHeight;
                thumbWidth = Math.max(minWidth, Math.round(maxHeight * ratio));
                if (thumbWidth > maxWidth) {
                    thumbWidth = maxWidth;
                    thumbHeight = Math.round(maxWidth / ratio);
                }
            }

            this.$set(this.imageThumbs, item.id, {
                width: `${Math.min(thumbWidth, maxWidth)}rpx`,
                height: `${Math.min(thumbHeight, maxHeight)}rpx`
            });
        },

        getImageThumbStyle(item) {
            return this.imageThumbs[item.id] || {
                width: '320rpx',
                height: '240rpx'
            };
        },

        ensureBottomVisible(shouldFollow = false) {
            if (shouldFollow && this.shouldHoldHistoryPosition()) {
                this.scheduleLayoutMeasure(false);
                return;
            }

            this.scheduleLayoutMeasure(shouldFollow);

            if (!shouldFollow) {
                return;
            }

            if (this.followScrollTimer) {
                clearTimeout(this.followScrollTimer);
            }

            // DOM 高度、输入框高度和键盘高度有时会在下一拍才稳定，再补一次滚动。
            this.followScrollTimer = setTimeout(() => {
                this.scheduleLayoutMeasure(true);
            }, 120);
        },

        scheduleLayoutMeasure(shouldScrollToBottom = false) {
            if (this.disposed) {
                return;
            }

            if (shouldScrollToBottom && this.shouldHoldHistoryPosition()) {
                shouldScrollToBottom = false;
            }

            if (shouldScrollToBottom) {
                this.pendingScrollToBottom = true;
            }

            if (this.layoutTimer) {
                clearTimeout(this.layoutTimer);
            }

            this.layoutTimer = setTimeout(() => {
                this.$nextTick(() => {
                    const query = uni.createSelectorQuery().in(this);
                    query.select('.composer').boundingClientRect();
                    query.select('.message-scroll').boundingClientRect();
                    query.select('.message-stack-wrap').boundingClientRect();
                    query.exec((result) => {
                        const composerRect = result?.[0];
                        const scrollRect = result?.[1];
                        const contentRect = result?.[2];

                        if (composerRect?.height) {
                            this.composerHeight = composerRect.height;
                        }

                        if (scrollRect?.height) {
                            this.viewportHeight = scrollRect.height;
                        }

                        if (contentRect?.height) {
                            this.contentHeight = contentRect.height;
                        }

                        if (this.pendingScrollToBottom) {
                            this.pendingScrollToBottom = false;
                            this.scrollToBottom();
                        }
                    });
                });
            }, 40);
        },

        scrollToBottom() {
            if (this.shouldHoldHistoryPosition()) {
                this.pendingScrollToBottom = false;
                return;
            }

            // #ifdef H5
            this.forceH5ScrollToBottom();
            // #endif
            // #ifndef H5
            this.scrollPulse += 1;
            const anchorId = `chat-bottom-anchor-${Date.now()}-${this.scrollPulse}`;
            this.bottomAnchorId = anchorId;
            this.scrollIntoView = '';
            this.$nextTick(() => {
                this.scrollIntoView = anchorId;
            });
            // #endif
        },

        scrollToMessage(messageId, options = {}) {
            if (!messageId) {
                return;
            }

            const { preserveHistoryPosition = false } = options;
            const anchorId = `message-${messageId}`;
            this.pendingScrollToBottom = false;
            clearTimeout(this.followScrollTimer);
            this.scrollPulse += 1;
            this.scrollIntoView = '';
            if (preserveHistoryPosition) {
                this.scrollWithAnimation = false;
                this.historyRestoring = true;
            }
            this.$nextTick(() => {
                // #ifdef H5
                const container = this.getH5ScrollContainer();
                const target = container?.querySelector(`#${anchorId}`);
                if (target) {
                    container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top - 12;
                }
                // #endif
                // #ifndef H5
                this.scrollIntoView = anchorId;
                // #endif
                if (preserveHistoryPosition) {
                    this.finishHistoryPreserve(180);
                }
            });
        },

        shouldHoldHistoryPosition() {
            return this.historyPreserveActive || this.historyRestoring || (this.historyLoading && this.loadingMoreLocked);
        },

        forceH5ScrollToBottom() {
            // #ifdef H5
            const scrollPulse = ++this.scrollPulse;
            const runScroll = () => {
                if (this.disposed || scrollPulse !== this.scrollPulse || this.shouldHoldHistoryPosition()) {
                    return;
                }

                const container = this.getH5ScrollContainer();
                if (!container) {
                    return;
                }
                const targetTop = Math.max(container.scrollHeight - container.clientHeight, 0);
                container.scrollTop = targetTop;

                if (typeof container.scrollTo === 'function') {
                    container.scrollTo({
                        top: targetTop,
                        behavior: 'auto'
                    });
                }
            };

            runScroll();
            requestAnimationFrame(() => {
                runScroll();
                requestAnimationFrame(runScroll);
            });

            setTimeout(runScroll, 120);
            // #endif
        },

        getH5ScrollContainer() {
            // #ifdef H5
            if (!this.$el) {
                return null;
            }

            return this.$el.querySelector('.message-scroll .uni-scroll-view') ||
                this.$el.querySelector('.message-scroll .uni-scroll-view-content') ||
                this.$el.querySelector('.message-scroll');
            // #endif

            return null;
        },

        captureNativeScrollState() {
            // #ifdef H5
            const container = this.getH5ScrollContainer();
            if (!container) {
                return null;
            }

            return {
                scrollHeight: container.scrollHeight || 0,
                scrollTop: container.scrollTop || 0
            };
            // #endif

            return null;
        },

        restoreNativeScrollState(state) {
            // #ifdef H5
            if (!state) {
                return false;
            }

            const restore = () => {
                const container = this.getH5ScrollContainer();
                if (!container) {
                    return;
                }

                const nextTop = Math.max((container.scrollHeight || 0) - state.scrollHeight + state.scrollTop, 0);
                container.scrollTop = nextTop;
            };

            this.historyRestoring = true;
            this.$nextTick(() => {
                restore();
                requestAnimationFrame(() => {
                    restore();
                    requestAnimationFrame(restore);
                });
                setTimeout(restore, 80);
                setTimeout(() => {
                    restore();
                    this.finishHistoryPreserve();
                }, 180);
            });
            return true;
            // #endif

            return false;
        },

        async openMoreSheet() {
            this.showEmojiPanel = false;
            this.showMentionPanel = false;
            this.inputFocused = false;

            if (!this.isGroupConversation) {
                try {
                    await this.preparePrivateContext();
                } catch (error) {
                    console.error('加载私聊详情失败', error);
                    showToast('好友资料加载失败');
                }
            }

            this.showMoreSheet = true;
        },

        closeMoreSheet() {
            this.showMoreSheet = false;
        },

        async preparePrivateContext() {
            if (this.isGroupConversation) {
                return;
            }

            if (!this.contactsCache.length) {
                this.contactsCache = await contactApi.getMine();
            }

            const contact = this.contactsCache.find((item) => item.contactUserId === this.privateChatUser.userId);
            this.currentContact = contact || null;
            this.privateAlias = contact?.alias || '';
        },

        async savePrivateAlias() {
            if (!this.currentContact) {
                showToast('当前用户还不是你的好友');
                return;
            }

            try {
                const updated = await contactApi.update(this.currentContact.id, {
                    alias: this.privateAlias || null
                });
                this.currentContact = updated;
                this.contactsCache = this.contactsCache.map((item) => item.id === updated.id ? updated : item);
                uni.$emit('conversation-refresh');
                showToast('备注已更新', 'success');
            } catch (error) {
                console.error('更新私聊备注失败', error);
                showToast(error.message || '保存备注失败');
            }
        },

        async togglePrivateBlock() {
            if (!this.currentContact) {
                return;
            }

            try {
                if (this.currentContact.isBlocked) {
                    await contactApi.unblock(this.currentContact.id);
                    this.currentContact = {
                        ...this.currentContact,
                        isBlocked: false
                    };
                    showToast('已移出黑名单', 'success');
                } else {
                    await contactApi.block(this.currentContact.id);
                    this.currentContact = {
                        ...this.currentContact,
                        isBlocked: true
                    };
                    showToast('已加入黑名单');
                }

                this.contactsCache = this.contactsCache.map((item) => item.id === this.currentContact.id ? this.currentContact : item);
            } catch (error) {
                console.error('更新黑名单状态失败', error);
                showToast(error.message || '操作失败');
            }
        },

        async handleGroupPrimaryAction() {
            uni.showModal({
                title: this.isGroupOwner ? '解散群聊' : '退出群聊',
                content: this.isGroupOwner ? '解散后群成员将无法继续访问该群聊，确定继续吗？' : '退出后将不再接收该群的消息，确定退出吗？',
                success: async ({ confirm }) => {
                    if (!confirm) {
                        return;
                    }

                    try {
                        if (this.isGroupOwner) {
                            await conversationApi.remove(this.conversationId, true);
                            showToast('群聊已解散', 'success');
                        } else {
                            await conversationApi.leave(this.conversationId);
                            showToast('已退出群聊', 'success');
                        }

                        uni.$emit('conversation-refresh');
                        this.closeMoreSheet();
                        this.goBack();
                    } catch (error) {
                        console.error('处理群聊操作失败', error);
                        showToast(error.message || '操作失败');
                    }
                }
            });
        },

        expandDetailMembers() {
            this.detailMemberExpanded = true;
        },

        async openAddMemberSheet() {
            if (!this.isGroupOwner) {
                return;
            }

            try {
                if (!this.contactsCache.length) {
                    this.contactsCache = await contactApi.getMine();
                }

                this.selectedAddMemberIds = [];
                this.addMemberKeyword = '';
                this.showAddMemberSheet = true;
            } catch (error) {
                console.error('加载好友列表失败', error);
                showToast(error.message || '加载好友失败');
            }
        },

        closeAddMemberSheet() {
            this.showAddMemberSheet = false;
            this.selectedAddMemberIds = [];
            this.addMemberKeyword = '';
        },

        toggleAddMember(contact) {
            const userId = contact.contactUserId || contact.id;
            if (!userId) {
                return;
            }

            if (this.selectedAddMemberIds.includes(userId)) {
                this.selectedAddMemberIds = this.selectedAddMemberIds.filter((id) => id !== userId);
                return;
            }

            this.selectedAddMemberIds = [...this.selectedAddMemberIds, userId];
        },

        async submitAddMembers() {
            if (!this.selectedAddMemberIds.length || this.addingMembers) {
                return;
            }

            this.addingMembers = true;

            try {
                for (const userId of this.selectedAddMemberIds) {
                    await conversationApi.addMember(this.conversationId, userId);
                }

                await this.loadConversationDetail();
                this.closeAddMemberSheet();
                uni.$emit('conversation-refresh');
                showToast('已添加成员', 'success');
            } catch (error) {
                console.error('添加群成员失败', error);
                showToast(error.message || '添加失败');
            } finally {
                this.addingMembers = false;
            }
        },

        openMemberAction(member) {
            if (!this.isGroupOwner || !member || member.userId === this.currentUserId || member.userId === this.conversation.creatorId) {
                return;
            }

            uni.showActionSheet({
                itemList: ['移出群聊'],
                success: async () => {
                    try {
                        await conversationApi.removeMember(this.conversationId, member.userId);
                        await this.loadConversationDetail();
                        uni.$emit('conversation-refresh');
                        showToast('已移出群聊', 'success');
                    } catch (error) {
                        console.error('移除群成员失败', error);
                        showToast(error.message || '移除失败');
                    }
                }
            });
        },

        openMessageSenderDetail(item) {
            this.openUserDetailPayload({
                id: item.senderId,
                userId: item.senderId,
                nickname: item.senderName,
                username: item.senderName,
                avatar: item.senderAvatar
            });
        },

        openMemberDetail(member) {
            this.openUserDetailPayload(member);
        },

        openUserDetailPayload(payload) {
            if (!payload) {
                return;
            }

            uni.setStorageSync('userDetailPayload', JSON.stringify(payload));
            uni.navigateTo({
                url: '/pages/user/detail/detail'
            });
        },

        memberDisplayName(member) {
            return member.nicknameInGroup || member.nickname || member.username || '成员';
        },

        displayContactName(contact) {
            return contact.alias || contact.nickname || contact.username || '好友';
        },

        syncMentionPanel() {
            if (!this.isGroupConversation) {
                this.showMentionPanel = false;
                return;
            }

            const match = this.getMentionQuery();
            this.showMentionPanel = !!match;
            this.mentionQuery = match?.[2] || '';
        },

        getMentionQuery() {
            return this.draft.match(/(^|[^a-zA-Z0-9._%+\-])[@＠]([^\s@＠]*)$/);
        },

        openMentionPicker() {
            if (!this.getMentionQuery()) {
                this.draft += this.draft && !/\s$/.test(this.draft) ? ' @' : '@';
            }
            this.showEmojiPanel = false;
            this.syncMentionPanel();
            this.scheduleLayoutMeasure(this.isNearBottom);
        },

        insertMention(member) {
            const displayName = this.memberDisplayName(member);
            const mentionText = `@${displayName} `;
            const match = this.getMentionQuery();

            if (match) {
                const prefixLength = this.draft.length - match[0].length;
                const prefix = this.draft.slice(0, prefixLength) + (match[1] || '');
                this.draft = `${prefix}${mentionText}`;
            } else {
                this.draft = `${this.draft}${this.draft.endsWith(' ') || !this.draft ? '' : ' '}${mentionText}`;
            }

            const existing = this.selectedMentions.some((item) => item.userId === member.userId);
            if (!existing) {
                this.selectedMentions = [
                    ...this.selectedMentions,
                    {
                        userId: member.userId,
                        username: member.username,
                        displayName
                    }
                ];
            }

            this.showMentionPanel = false;
            this.showEmojiPanel = false;
            this.restoreComposerFocus();
        },

        syncSelectedMentions() {
            if (!this.selectedMentions.length) {
                return;
            }

            this.selectedMentions = this.selectedMentions.filter(({ displayName }) => this.mentionPattern([displayName]).test(this.draft));
        },

        buildMessageExtraData() {
            this.syncSelectedMentions();
            if (!this.selectedMentions.length) {
                return null;
            }

            return JSON.stringify({
                mentions: this.selectedMentions
            });
        },

        parseMessageExtraData(item) {
            if (!item?.extraData) {
                return {};
            }

            try {
                return JSON.parse(item.extraData);
            } catch (error) {
                return {};
            }
        },

        getMessageParts(item) {
            const content = item.content || '';
            const mentions = this.parseMessageExtraData(item).mentions || [];
            if (!mentions.length) {
                return [{ type: 'text', text: content }];
            }

            const names = mentions
                .map((mention) => mention.displayName)
                .filter(Boolean)
                .sort((left, right) => right.length - left.length);

            if (!names.length) {
                return [{ type: 'text', text: content }];
            }

            const parts = [];
            let cursor = 0;
            const pattern = this.mentionPattern(names);
            let match;

            while ((match = pattern.exec(content)) !== null) {
                if (match.index > cursor) {
                    parts.push({
                        type: 'text',
                        text: content.slice(cursor, match.index)
                    });
                }

                const mention = mentions.find((item) => item.displayName === match[1]);
                parts.push({
                    type: 'mention',
                    text: match[0],
                    userId: mention?.userId,
                    displayName: match[1]
                });
                cursor = match.index + match[0].length;
            }

            if (cursor < content.length) {
                parts.push({
                    type: 'text',
                    text: content.slice(cursor)
                });
            }

            return parts.length ? parts : [{ type: 'text', text: content }];
        },

        mentionPattern(names) {
            return new RegExp(`@(${names.map(this.escapeRegExp).join('|')})(?=\\s|$|[，。！？、；：,.!?;:])`, 'g');
        },

        escapeRegExp(value) {
            return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        },

        async openMentionMessages(part) {
            const keyword = part.text || `@${part.displayName}`;
            this.mentionResultVisible = true;
            this.mentionResultLoading = true;
            this.mentionResultTitle = `${keyword} 的相关消息`;
            this.mentionResults = [];

            try {
                this.mentionResults = await messageApi.search(this.conversationId, keyword);
            } catch (error) {
                console.error('查找 @ 消息失败', error);
                showToast(error.message || '查找失败');
            } finally {
                this.mentionResultLoading = false;
            }
        },

        closeMentionResults() {
            this.mentionResultVisible = false;
            this.mentionResults = [];
        },

        jumpToMentionMessage(message) {
            const exists = this.messages.some((item) => item.id === message.id);
            if (!exists) {
                this.upsertMessage(message);
            }

            this.closeMentionResults();
            this.$nextTick(() => {
                this.scrollToMessage(message.id);
            });
        },

        toggleEmojiPanel() {
            this.showEmojiPanel = !this.showEmojiPanel;
            if (this.showEmojiPanel) {
                this.showMentionPanel = false;
                this.inputFocused = false;
            }
        },

        insertEmoji(emoji) {
            this.draft = `${this.draft}${emoji}`;
            this.syncMentionPanel();
        },

        formatMessageContent(item) {
            if (!item.recalledAt) {
                return item.content;
            }

            return item.senderId === this.currentUserId ? '你撤回了一条消息' : '对方撤回了一条消息';
        },

        isMediaMessage(item) {
            return Number(item.type) === 2 || Number(item.type) === 4 || Number(item.type) === 5;
        },

        getMessageExtra(item) {
            if (!item?.extraData) {
                return {};
            }

            try {
                return JSON.parse(item.extraData);
            } catch (error) {
                return {};
            }
        },

        getVoiceDurationText(item) {
            const duration = Math.max(1, Math.round(Number(this.getMessageExtra(item).duration || 0)));
            return `${duration}"`;
        },

        playVoiceMessage(item) {
            if (!item?.content) {
                return;
            }

            const audio = uni.createInnerAudioContext();
            audio.src = item.content;
            audio.autoplay = true;
            audio.onError((error) => {
                console.error('播放语音失败', error);
                showToast('语音播放失败');
                audio.destroy();
            });
            audio.onEnded(() => audio.destroy());
        },

        previewImageMessage(item) {
            const imageUrls = this.messages
                .filter((message) => Number(message.type) === 2 && !message.recalledAt)
                .map((message) => message.content)
                .filter(Boolean);

            if (!imageUrls.length) {
                return;
            }

            uni.previewImage({
                current: item.content,
                urls: imageUrls
            });
        },

        getAvatarText(name) {
            return (name || '?').slice(0, 1).toUpperCase();
        },

        showTimestamp(message, index) {
            return index === 0 || getTimeValue(message.createdAt) - getTimeValue(this.messages[index - 1].createdAt) >= 5 * 60 * 1000;
        },

        formatDateTime(value) {
            const date = parseAppDate(value);
            if (!date || Number.isNaN(date.getTime())) {
                return '';
            }

            const now = new Date();
            const isToday = date.toDateString() === now.toDateString();
            const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

            if (isToday) {
                return time;
            }

            return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
        },

        goBack() {
            this.$emit('close');
        }
    }
};
</script>

<style lang="scss" scoped src="./chat-panel.scss"></style>
