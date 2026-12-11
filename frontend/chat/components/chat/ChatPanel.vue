<template>
    <view class="chat-shell" :class="[appThemeClass, { embedded, 'desktop-chat': isDesktopLayout, 'details-open': showMoreSheet && isDesktopLayout }]">
        <!-- #ifdef H5 -->
        <view v-if="fileDragDepth > 0 && isDesktopLayout" class="file-drop-target" aria-hidden="true">
            <UiIcon name="folder" /><text>{{ $ui('松开发送文件') }}</text><text class="file-drop-hint">{{ $ui('发送前可确认文件和接收对象') }}</text>
        </view>
        <view v-if="droppedFiles.length" class="file-drop-modal" @keydown.esc.stop="cancelDroppedFiles" @click.self="cancelDroppedFiles">
            <view class="file-drop-dialog" role="dialog" aria-modal="true" aria-labelledby="drop-files-title" tabindex="-1">
                <text id="drop-files-title" class="file-drop-title">{{ $ui('发送文件') }}</text>
                <text class="file-drop-recipient">{{ $ui('发送给：{n0}', { n0: (chatTitle) }) }}</text>
                <view class="file-drop-list">
                    <view v-for="(entry, index) in droppedFiles" :key="index" class="file-drop-entry">
                        <UiIcon name="folder" /><view class="file-drop-meta"><text class="file-drop-name">{{ entry.file.name }}</text><text class="file-drop-hint">{{ formatFileSize(entry.file.size) }} · {{ entry.status === 'sent' ? $ui('已发送') : entry.status === 'sending' ? $ui('发送中…') : entry.status === 'failed' ? $ui('发送失败，可重试') : $ui('待发送') }}</text></view>
                        <button v-if="!dropSending && entry.status !== 'sent'" class="file-drop-remove" :aria-label="$ui('移除 {n0}', { n0: (entry.file.name) })" @click="removeDroppedFile(index)">×</button>
                    </view>
                </view>
                <text v-if="dropError" class="file-drop-error" role="alert">{{ $ui(dropError) }}</text>
                <view class="file-drop-actions"><button :disabled="dropSending" @click="cancelDroppedFiles">{{ $ui('取消') }}</button><button class="file-drop-send" :disabled="dropSending || sending" @click="sendDroppedFiles">{{ dropSending ? $ui('发送中…') : dropError ? $ui('重试未发送文件') : $ui('发送') }}</button></view>
            </view>
        </view>
        <!-- #endif -->
        <view class="chat-top" :style="{ paddingTop: (embedded ? 0 : statusBarHeight) + 'px' }">
            <button v-if="!embedded" class="nav-btn back-btn" :aria-label="$ui('返回会话')" @tap="goBack">
                <UiIcon name="chevron-left" />
            </button>
            <view class="chat-top-center">
                <text class="headline chat-title ellipsis">{{ chatTitle }}<text v-if="isDesktopLayout && isGroupConversation"> ({{ conversation.memberCount || 0 }})</text></text>
                <text v-if="isGroupConversation && !isDesktopLayout" class="chat-sub">{{ $ui('{n0} 位成员', { n0: (conversation.memberCount || 0) }) }}</text>
            </view>
            <view class="chat-top-actions">
                <button v-if="isDesktopLayout && !isDissolved" class="nav-btn" role="button" tabindex="0" :aria-label="$ui('查找聊天内容')"
                    @click="openChatSearch" @keydown.enter.prevent="openChatSearch" @keydown.space.prevent="openChatSearch">
                    <UiIcon name="search" />
                </button>
                <button v-if="!isDissolved" class="nav-btn more-btn" :aria-label="$ui('聊天详情')" :aria-expanded="showMoreSheet" @click="showMoreSheet ? closeMoreSheet() : openMoreSheet()">
                    <UiIcon name="more" />
                </button>
            </view>
            <button v-if="aboveUnreadCount > 0" class="unread-above-pill"
                :class="{ 'with-details': isDesktopLayout && showMoreSheet }"
                :disabled="unreadLocating || historyLoading"
                :aria-label="$ui('跳到第一条未读消息，共 {n0} 条', { n0: (aboveUnreadCount) })"
                :aria-busy="unreadLocating"
                role="button" tabindex="0"
                @tap="jumpToFirstUnread" @keydown.enter.prevent="jumpToFirstUnread" @keydown.space.prevent="jumpToFirstUnread">
                <text class="unread-above-arrow" aria-hidden="true"></text>
                <text>{{ unreadLocating ? $ui('定位中…') : $ui('{n0}条新消息', { n0: (aboveUnreadCount) }) }}</text>
            </button>
        </view>

        <!-- #ifdef H5 -->
        <view
            class="message-scroll native-scroll"
            :class="{ restoring: historyRestoring || historyPreserveActive }"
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
            <LoadingSkeleton v-if="historySkeletonVisible && !displayedMessages.length" class="message-loading-skeleton" variant="messages" :rows="5" :label="$ui('正在加载聊天消息')" />
            <view v-if="historyError && !displayedMessages.length" class="message-load-error" role="alert">
                <text>{{ historyError }}</text><button class="message-retry" role="button" @tap="initPage()">{{ $ui('重新加载') }}</button>
            </view>
            <view v-show="historyAccessReady && (displayedMessages.length || (!historyLoading && !historyError))" class="message-stack-wrap" :class="{ 'initial-positioning': initialScrollPending || !active }">
                <view
                    v-if="messages.length && (historyLoading || hasMore)"
                    class="history-tip"
                    :class="{ active: historyPullDistance >= 56, loading: historyLoading }"
                    :style="historyTipStyle"
                >
                    <view v-if="historySkeletonVisible || historyPullDistance > 0" class="history-spinner" :style="historySpinnerStyle" role="status" :aria-label="$ui('正在加载历史消息')">
                        <text class="history-spinner-dot"></text>
                    </view>
                </view>
                <view class="message-list">
                    <template v-for="(item, index) in displayedMessages" :key="item.id">
                        <text v-if="showTimestamp(item, index)" class="message-timestamp">{{ $ui(formatDateTime(item.createdAt)) }}</text>
                        <view v-if="Number(item.type) === 99" :id="`message-${item.id}`" class="system-message" :class="{ highlighted: highlightedMessageId === item.id }"><text>{{ item.content }}</text></view>
                        <view v-else :id="`message-${item.id}`" class="message-row" :class="{ mine: item.senderId === currentUserId, highlighted: highlightedMessageId === item.id, 'history-message': historyMessageIds.has(item.id), 'voice-message-row': Number(item.type) === 4 && !item.recalledAt }">
                            <view v-if="item.senderId !== currentUserId" class="avatar"
                                @tap="openMessageSenderDetail(item, $event)"
                                @contextmenu="handleMessageContextMenu($event, item, 'avatar')"
                                @longpress="handleMessageLongPress(item, 'avatar')"
                                @touchend="finishMessageLongPress($event, item, 'avatar')"
                                @touchcancel="pendingContextPress = ''"
                            >
                                <image v-if="item.senderAvatar" class="message-avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(item.senderName) }}</text>
                            </view>

                            <view class="message-main" :class="{ mine: item.senderId === currentUserId }">
                                <button v-if="item.deliveryState === 'failed'" class="message-send-retry" role="button"
                                    :aria-label="$ui('重试发送消息')" :title="$ui(item.error)" @tap.stop="retryOutgoingMessage(item)">!</button>
                                <view v-else-if="item.deliveryState && item.deliveryState !== 'sent'" class="message-send-pending"
                                    role="status" :aria-label="$ui('发送中')"></view>
                                <text v-if="item.senderId !== currentUserId && Number(conversation.type) === 2 && (!isDesktopLayout || showGroupNicknames)" class="sender">{{ item.senderName || $ui('未知用户') }}</text>
                                <view
                                    class="bubble"
                                    :class="{ mine: item.senderId === currentUserId, recalled: !!item.recalledAt, media: isMediaMessage(item),
                                        'voice-bubble': Number(item.type) === 4 && !item.recalledAt,
                                        'selectable-message': Number(item.type) === 1 && !item.recalledAt,
                                        'context-selected': messageMenu?.kind === 'message' && messageMenu.item.id === item.id }"
                                    @longpress="handleMessageLongPress(item)"
                                    @touchend="finishMessageLongPress($event, item)"
                                    @touchcancel="pendingContextPress = ''"
                                    @contextmenu.prevent="handleMessageContextMenu($event, item)"
                                >
                                    <text v-if="item.recalledAt">{{ formatMessageContent(item) }}</text>
                                    <text v-else-if="isMissingMedia(item)">{{ $ui('附件不可用') }}</text>
                                    <ProgressiveImage
                                        v-else-if="Number(item.type) === 2"
                                        class="message-image"
                                        :style="getImageThumbStyle(item)"
                                        :src="item.content"
                                        :cache-key="`chat:${conversationId}:${item.id}`"
                                        :created-at="item.createdAt"
                                        :conversation-id="conversationId"
                                        mode="aspectFit"
                                        @load="handleImageLoad($event, item)"
                                        @error="ensureMediaLink(item)"
                                        @tap.stop="previewImageMessage(item)"
                                    />
                                    <!-- #ifdef H5 -->
                                    <ChatVideoPlayer
                                        v-else-if="Number(item.type) === 5"
                                        :message-id="item.id"
                                        :size="Number(getMessageExtra(item).fileSize) || 0"
                                        :duration="Number(getMessageExtra(item).duration) || 0"
                                        :active="active && !disposed"
                                        :expires-at="item.mediaExpiresAt"
                                        :resolve-poster="() => resolveVideoPoster(item)"
                                        :resolve-source="(force, signal) => resolveVideoSource(item, force, signal)"
                                    />
                                    <!-- #endif -->
                                    <!-- #ifndef H5 -->
                                    <template v-else-if="Number(item.type) === 5">
                                        <video v-if="nativeVideoId === item.id" class="message-video" :src="item.content"
                                            autoplay controls object-fit="contain" @error="ensureMediaLink(item)" />
                                        <view v-else class="message-video native-video-cover" role="button" :aria-label="$ui('播放视频')"
                                            @tap.stop="openNativeVideo(item)">
                                            <image v-if="active && !disposed" :src="videoPosterUrl(item.content)" mode="aspectFit"
                                                lazy-load class="native-video-poster" @error="ensureMediaLink(item)" />
                                            <view class="native-video-play"><view /></view>
                                        </view>
                                    </template>
                                    <!-- #endif -->
                                    <template v-else-if="Number(item.type) === 4">
                                        <!-- #ifdef H5 -->
                                        <!-- Native HTML preserves KeyboardEvent.key; uni-view normalizes it away. -->
                                        <div class="voice-message" :class="{ 'is-playing': playingVoiceMessageId === item.id }"
                                            role="button" tabindex="0"
                                            :aria-label="$ui(voiceMessageId === item.id ? '停止播放语音' : '播放语音')"
                                            :aria-pressed="voiceMessageId === item.id"
                                            :aria-busy="voiceMessageId === item.id && playingVoiceMessageId !== item.id"
                                            @click.stop="playVoiceMessage(item)"
                                            @keydown.enter.stop.prevent="!$event.repeat && playVoiceMessage(item)"
                                            @keydown.space.stop.prevent="!$event.repeat && playVoiceMessage(item)">
                                            <svg class="voice-message-icon voice-message-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                                                <circle class="voice-message-source" cx="3.2" cy="8" r="1.1" />
                                                <path class="voice-message-wave voice-message-wave-one" d="M6 4.6 C8 6.3 8 9.7 6 11.4" />
                                                <path class="voice-message-wave voice-message-wave-two" d="M9 1 C12.8 4.8 12.8 11.2 9 15" />
                                            </svg>
                                            <text class="voice-duration">{{ getVoiceDurationText(item) }}</text>
                                        </div>
                                        <!-- #endif -->
                                        <!-- #ifndef H5 -->
                                        <view class="voice-message" :class="{ 'is-playing': playingVoiceMessageId === item.id }"
                                            :aria-label="$ui(voiceMessageId === item.id ? '停止播放语音' : '播放语音')"
                                            @tap.stop="playVoiceMessage(item)">
                                            <view class="voice-message-icon">
                                                <text class="voice-message-source"></text>
                                                <text class="voice-message-wave voice-message-wave-one"></text>
                                                <text class="voice-message-wave voice-message-wave-two"></text>
                                            </view>
                                            <text class="voice-duration">{{ getVoiceDurationText(item) }}</text>
                                        </view>
                                        <!-- #endif -->
                                    </template>
                                    <button v-else-if="Number(item.type) === 3" class="file-message" role="button"
                                        :aria-label="$ui('下载文件 {n0}', { n0: (getFileName(item)) })" :disabled="!!downloadingFileId" :aria-disabled="!!downloadingFileId"
                                        @click.stop="downloadFileMessage(item)">
                                        <UiIcon name="file" />
                                        <view class="file-message-main"><text class="file-message-name ellipsis">{{ getFileName(item) }}</text>
                                            <text class="file-message-size">{{ downloadingFileId === item.id ? $ui('下载中...') : formatFileSize(getMessageExtra(item).fileSize) }}</text></view>
                                    </button>
                                    <block v-else v-for="(part, partIndex) in getMessageParts(item)" :key="`${item.id}-${partIndex}`">
                                        <text
                                            v-if="part.type === 'mention'"
                                            class="mention-text"
                                            @tap.stop="openMentionMessages(part, item)"
                                        >{{ part.text }}</text>
                                        <MessageText v-else :text="part.text" />
                                    </block>
                                </view>
                                <button
                                    v-if="item.replyToMessageId && !item.recalledAt"
                                    class="message-quote"
                                    :aria-label="$ui('查看引用的原消息')"
                                    @tap.stop="openReplySource(item)"
                                >
                                    <text class="ellipsis">{{ quotePreview(item.replyToMessage) }}</text>
                                </button>
                            </view>

                            <view v-if="item.senderId === currentUserId" class="avatar mine-avatar" @tap="openMessageSenderDetail(item, $event)">
                                <image v-if="item.senderAvatar" class="message-avatar-image" :src="item.senderAvatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(item.senderName) }}</text>
                            </view>
                        </view>
                    </template>

                    <view v-for="upload in videoUploads" :key="upload.senderId + upload.uploadId" class="message-row video-upload-row" :class="{ mine: upload.senderId === currentUserId }">
                        <view v-if="upload.senderId !== currentUserId" class="avatar"><image v-if="upload.senderAvatar" class="message-avatar-image" :src="upload.senderAvatar" mode="aspectFill" /><text v-else>{{ getAvatarText(upload.senderName) }}</text></view>
                        <VideoTransferProgress :label="upload.stage === 1 ? '正在处理视频' : '视频上传中'" :percent="upload.stage === 1 ? 100 : upload.percent"
                            :received="upload.uploadedBytes" :total="upload.totalBytes"
                            :cancel-label="upload.senderId === currentUserId && currentVideoJob?.uploadId === upload.uploadId ? '取消上传' : undefined"
                            @cancel="currentVideoJob?.cancel()" />
                        <view v-if="upload.senderId === currentUserId" class="avatar mine-avatar"><text>{{ getAvatarText(upload.senderName) }}</text></view>
                    </view>
                    <view v-if="!messages.length && !videoUploads.length && !historyLoading && !historyError" class="empty-card">
                        <text class="empty-text">{{ $ui('发一条消息，开始今天的对话吧') }}</text>
                    </view>

                    <view class="bottom-spacer" :style="{ height: isDesktopLayout ? '16px' : `${composerHeight + 14}px` }"></view>
                    <view :id="bottomAnchorId"></view>
                </view>
            </view>
        <!-- #ifdef H5 -->
        </view>
        <!-- #endif -->
        <!-- #ifndef H5 -->
        </scroll-view>
        <!-- #endif -->

        <ContextMenu v-if="messageMenu" :menu="messageMenu" :label="messageMenu.kind === 'avatar' ? $ui('群成员操作') : $ui('消息操作')"
            @close="closeMessageMenu" @select="selectMessageAction" />
        <!-- #ifdef H5 -->
        <UserProfilePopover v-if="profilePopover && isDesktopLayout" :user-id="profilePopover.userId" :user="profilePopover.user" :anchor="profilePopover.anchor" :group-id="profilePopover.groupId" @close="profilePopover = null" @open-chat="handleProfileOpenChat" @open-moments="handleProfileOpenMoments" />
        <!-- #endif -->

        <view v-if="newMessageCount > 0" class="new-message-pill" :style="pillStyle" role="button" tabindex="0" :aria-label="$ui('查看{n0}条新消息', { n0: (newMessageCount) })" @click="jumpToLatest" @keydown.enter.stop.prevent="jumpToLatest" @keydown.space.stop.prevent="jumpToLatest">
            <view v-if="isDesktopLayout" class="new-message-chevrons" aria-hidden="true" />
            <text v-else class="new-message-arrow">↓</text>
            <text class="new-message-count">{{ newMessageCount > 99 ? '99+' : newMessageCount }}{{ isDesktopLayout ? $ui('条新消息') : '' }}</text>
        </view>

        <view v-if="mentionResultVisible" class="mention-result-overlay" @tap="closeMentionResults">
            <view class="mention-result-sheet" @tap.stop>
                <view class="mention-result-head">
                    <text class="headline mention-result-title">{{ mentionResultTitle }}</text>
                    <text class="detail-close" @tap="closeMentionResults">{{ $ui('关闭') }}</text>
                </view>
                <scroll-view class="mention-result-list" scroll-y>
                    <LoadingSkeleton v-if="mentionResultLoading" :label="$ui('正在查找聊天消息')" :rows="4" />
                    <view v-else-if="!mentionResults.length" class="history-tip">{{ $ui('没有找到相关消息') }}</view>
                    <block v-else>
                        <view
                            v-for="message in mentionResults"
                            :key="message.id"
                            class="mention-result-item"
                            @tap="jumpToMentionMessage(message)"
                        >
                            <text class="mention-result-sender">{{ message.senderName || $ui('未知用户') }}</text>
                            <text class="mention-result-content ellipsis">{{ message.content }}</text>
                            <text class="mention-result-time">{{ $ui(formatDateTime(message.createdAt)) }}</text>
                        </view>
                    </block>
                </scroll-view>
            </view>
        </view>

        <!-- #ifdef H5 -->
        <transition name="chat-details" @after-enter="settleDetailLayout" @after-leave="settleDetailLayout">
        <!-- #endif -->
        <view v-if="showMoreSheet" class="detail-overlay" :class="{ 'group-detail-overlay': isGroupConversation, 'desktop-detail-overlay': isDesktopLayout }" @tap="closeMoreSheet">
            <view class="detail-sheet" role="dialog" :aria-label="isGroupConversation ? $ui('群聊详情') : $ui('聊天详情')" @tap.stop>
                <view class="detail-sheet-head">
                    <text class="headline detail-title">{{ isGroupConversation ? $ui('群聊详情') : $ui('聊天详情') }}</text>
                    <button class="detail-close" :aria-label="$ui('关闭聊天详情')" @tap="closeMoreSheet">
                        <UiIcon name="close" />
                    </button>
                </view>

                <scroll-view v-if="isGroupConversation" class="group-sheet-body" scroll-y>
                    <view class="member-panel wx-card">
                        <view v-if="isDesktopLayout" class="detail-member-search">
                            <UiIcon name="search" />
                            <input v-model.trim="detailMemberKeyword" :placeholder="$ui('搜索群成员')" :aria-label="$ui('搜索群成员')" />
                        </view>
                        <view v-else class="member-panel-head">
                            <text class="section-label">{{ $ui('群成员（{n0}）', { n0: (conversation.memberCount || 0) }) }}</text>
                            <button class="detail-text-action" @tap="openAddMemberSheet">{{ $ui('添加成员') }}</button>
                        </view>
                        <view class="member-grid">
                            <view
                                v-for="member in visibleDetailMembers"
                                :key="member.id"
                                :id="`detail-member-${member.userId}`"
                                class="member-tile"
                                @tap="openMemberAction(member, $event)"
                                @contextmenu.prevent="openDesktopMemberMenu(member)"
                            >
                                <view class="member-avatar">
                                    <image v-if="member.avatar" class="member-avatar-image" :src="member.avatar" mode="aspectFill" />
                                    <text v-else>{{ getAvatarText(memberDisplayName(member)) }}</text>
                                </view>
                                <text class="member-name ellipsis">{{ memberDisplayName(member) }}</text>
                                <text v-if="member.userId === conversation.creatorId" class="member-role">{{ $ui('群主') }}</text>
                                <text v-else-if="member.isSpeechRestricted" class="member-role member-restricted">{{ $ui('已禁言') }}</text>
                            </view>
                            <button class="member-tile add-member-tile" :aria-label="$ui('添加群成员')" @tap="openAddMemberSheet">
                                <view class="member-avatar add-member-avatar"><UiIcon name="plus" /></view>
                                <text class="member-name">{{ $ui('添加') }}</text>
                            </button>
                        </view>
                        <text v-if="!visibleDetailMembers.length" class="detail-members-empty">{{ $ui('没有匹配的群成员') }}</text>
                        <button v-if="hasMoreDetailMembers || detailMemberExpanded" class="more-members-row" @tap="expandDetailMembers">
                            <text>{{ detailMemberExpanded ? $ui('收起') : $ui('查看更多') }}⌄</text>
                        </button>
                    </view>

                    <view class="detail-list wx-card">
                        <view class="detail-line" @tap="editGroupField('title')">
                            <text class="detail-line-label">{{ $ui('群聊名称') }}</text>
                            <text class="detail-line-value ellipsis">{{ conversation.title || $ui('群聊') }}</text>
                            <text v-if="isGroupOwner" class="detail-chevron">›</text>
                        </view>
                        <view class="detail-line" @tap="editGroupField('announcement')">
                            <text class="detail-line-label">{{ $ui('群公告') }}</text>
                            <text class="detail-line-value ellipsis">{{ conversation.announcement || $ui('未设置') }}</text>
                            <text class="detail-chevron">›</text>
                        </view>
                        <view v-if="isDesktopLayout" class="detail-line detail-readonly" aria-readonly="true"><text class="detail-line-label">{{ $ui('备注') }}</text><text class="detail-line-value">{{ $ui('未设置') }}</text></view>
                        <view v-if="isDesktopLayout" class="detail-line detail-readonly" aria-readonly="true"><text class="detail-line-label">{{ $ui('我在本群的昵称') }}</text><text class="detail-line-value">{{ currentGroupMember.nicknameInGroup || currentGroupMember.nickname || currentGroupMember.username || '-' }}</text></view>
                        <view v-if="isGroupOwner || conversation.isGroupMuted" class="detail-line">
                            <text class="detail-line-label">{{ $ui('全群禁言') }}</text>
                            <button
                                v-if="isGroupOwner"
                                class="speech-switch"
                                role="switch"
                                :aria-label="$ui('全群禁言')"
                                :aria-checked="!!conversation.isGroupMuted"
                                :disabled="groupActionPending"
                                @tap="changeGroupSpeech"
                            ><view class="speech-switch-thumb"></view></button>
                            <text v-else class="detail-line-value">{{ $ui('已开启') }}</text>
                        </view>
                        <view class="detail-line search-detail-line" @tap="openChatSearch">
                            <text class="detail-line-label">{{ $ui('查找聊天内容') }}</text>
                            <text class="detail-chevron">›</text>
                        </view>
                        <view class="detail-line preference-line">
                            <text class="detail-line-label">{{ $ui('消息免打扰') }}</text>
                            <button class="speech-switch" role="switch" :aria-label="$ui('消息免打扰')" :aria-checked="conversationPreferences.isMuted" :disabled="preferencesLoading || preferencePending" @tap="toggleConversationPreference('mute')"><view class="speech-switch-thumb"></view></button>
                        </view>
                        <view v-if="isDesktopLayout" class="detail-line preference-line">
                            <text class="detail-line-label">{{ $ui('显示群成员昵称') }}<text class="detail-local-label">{{ $ui('本机') }}</text></text>
                            <button class="speech-switch" role="switch" :aria-label="$ui('显示群成员昵称（仅本机）')" :aria-checked="showGroupNicknames" @tap="toggleGroupNicknameDisplay"><view class="speech-switch-thumb"></view></button>
                        </view>
                        <view class="detail-line preference-line">
                            <text class="detail-line-label">{{ $ui('置顶聊天') }}</text>
                            <button class="speech-switch" role="switch" :aria-label="$ui('置顶聊天')" :aria-checked="conversationPreferences.isPinned" :disabled="preferencesLoading || preferencePending" @tap="toggleConversationPreference('pin')"><view class="speech-switch-thumb"></view></button>
                        </view>
                        <text v-if="preferencesError" class="detail-preferences-error">{{ preferencesError }}</text>
                    </view>

                    <button class="detail-danger-btn" :disabled="groupActionPending" @click="handleGroupPrimaryAction">
                        {{ isGroupOwner ? $ui('解散群聊') : $ui('退出群聊') }}
                    </button>
                </scroll-view>

                <view v-else class="private-sheet-body">
                    <view class="private-profile wx-card">
                        <view class="private-person" @tap="openMemberDetail(privateChatUser)"><view class="private-avatar">
                            <image v-if="privateChatUser.avatar" class="private-avatar-image" :src="privateChatUser.avatar" mode="aspectFill" />
                            <text v-else>{{ getAvatarText(privateDisplayName) }}</text>
                        </view>
                        <view class="private-profile-main">
                            <text class="headline private-name">{{ privateDisplayName }}</text>
                            <text class="private-sub">@{{ privateChatUser.username || '-' }}</text>
                        </view>
                        </view>
                        <button v-if="isDesktopLayout" class="member-tile private-add-member" :aria-label="$ui('邀请好友发起群聊')" @tap="openAddMemberSheet"><view class="member-avatar add-member-avatar"><UiIcon name="plus" /></view><text class="member-name">{{ $ui('添加') }}</text></button>
                    </view>

                    <view class="detail-list wx-card private-preferences">
                        <view class="detail-line search-detail-line" @tap="openChatSearch"><text class="detail-line-label">{{ $ui('查找聊天内容') }}</text><text class="detail-chevron">›</text></view>
                        <view class="detail-line preference-line"><text class="detail-line-label">{{ $ui('消息免打扰') }}</text><button class="speech-switch" role="switch" :aria-label="$ui('消息免打扰')" :aria-checked="conversationPreferences.isMuted" :disabled="preferencesLoading || preferencePending" @tap="toggleConversationPreference('mute')"><view class="speech-switch-thumb"></view></button></view>
                        <view class="detail-line preference-line"><text class="detail-line-label">{{ $ui('置顶聊天') }}</text><button class="speech-switch" role="switch" :aria-label="$ui('置顶聊天')" :aria-checked="conversationPreferences.isPinned" :disabled="preferencesLoading || preferencePending" @tap="toggleConversationPreference('pin')"><view class="speech-switch-thumb"></view></button></view>
                        <text v-if="preferencesError" class="detail-preferences-error">{{ preferencesError }}</text>
                    </view>

                    <view v-if="!isSelfConversation" class="wx-card private-form-card">
                        <view class="field-line">
                            <text class="field-label">{{ $ui('好友备注') }}</text>
                            <input v-model.trim="privateAlias" class="field-input" maxlength="24" :placeholder="$ui('设置备注名称')" />
                        </view>
                    </view>

                    <button v-if="!isSelfConversation" class="detail-primary-btn" :disabled="!currentContact" @click="savePrivateAlias">
                        {{ currentContact ? $ui('保存备注') : $ui('当前不是好友') }}
                    </button>

                    <button v-if="currentContact" class="detail-danger-btn" @click="togglePrivateBlock">
                        {{ currentContact.isBlocked ? $ui('移出黑名单') : $ui('加入黑名单') }}
                    </button>
                </view>
            </view>
        </view>
        <!-- #ifdef H5 -->
        </transition>
        <!-- #endif -->

        <view v-if="speechRestriction" class="composer composer-restricted" :style="composerStyle">
            <text role="status">{{ speechRestriction }}</text>
            <text v-if="groupRestrictionEnd" class="group-restriction-end">{{ $ui('解封时间：{n0}', { n0: groupRestrictionEnd }) }}</text>
        </view>
        <view v-else class="composer" :style="composerStyle">
            <!-- #ifdef H5 -->
            <DesktopResizeHandle v-if="isDesktopLayout" axis="y" reverse :label="$ui('调整聊天输入区高度')"
                :value="boundedComposerHeight" :min="136" :max="maxComposerHeight"
                @update:value="desktopComposerHeight = $event" @change="saveComposerHeight" />
            <!-- #endif -->
            <view v-if="replyingTo" class="reply-draft">
                <view class="reply-draft-copy">
                    <text class="reply-draft-label ellipsis">{{ $ui('回复 {n0}', { n0: (replyingTo.senderName || $ui('未知用户')) }) }}</text>
                    <text class="reply-draft-preview ellipsis">{{ messagePreview(replyingTo) }}</text>
                </view>
                <button class="tool-btn reply-cancel" :aria-label="$ui('取消回复')" :disabled="sending" @tap="clearReply">
                    <UiIcon name="close" />
                </button>
            </view>
            <view v-if="showMentionPanel" class="mention-panel">
                <text class="mention-caption">{{ $ui('选择要提及的成员') }}</text>
                <!-- #ifdef H5 -->
                <view class="mention-scroll">
                <!-- #endif -->
                <!-- #ifndef H5 -->
                <scroll-view class="mention-scroll" scroll-y>
                <!-- #endif -->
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
                    <text v-if="!mentionCandidates.length" class="mention-caption">{{ $ui('没有找到符合条件的成员') }}</text>
                <!-- #ifdef H5 -->
                </view>
                <!-- #endif -->
                <!-- #ifndef H5 -->
                </scroll-view>
                <!-- #endif -->
            </view>

            <view v-if="showEmojiPanel" class="emoji-panel" :style="isDesktopLayout ? emojiPopoverStyle : {}">
                <scroll-view class="emoji-panel-scroll" scroll-y>
                <view v-if="emojiTab === 'favorites'" class="favorite-strip">
                    <view
                        v-for="item in favoriteImages"
                        :key="item.reference"
                        class="favorite-image-item"
                        @tap="sendFavoriteImage(item)"
                        @longpress="removeFavoriteImage(item)"
                    >
                        <image v-if="item.content" class="favorite-image" :src="item.content" mode="aspectFill" />
                    </view>
                    <text v-if="!favoriteImages.length" class="emoji-empty">{{ $ui('还没有收藏表情，可在图片消息上选择“添加到表情”') }}</text>
                </view>
                <StickerPanel v-else-if="emojiTab === 'stickers'" :busy="sending" @manage="showStickerLibrary = true" @select="sendSticker" />
                <template v-else>
                <text v-if="recentEmojis.length" class="emoji-section-label">{{ $ui('最近使用') }}</text>
                <view v-if="recentEmojis.length" class="emoji-grid recent-emoji-grid"><button v-for="emoji in recentEmojis" :key="emoji" class="emoji-item" :title="emoji" :aria-label="$ui('插入表情 {n0}', { n0: (emoji) })" @tap="insertEmoji(emoji)"><EmojiText :text="emoji" /></button></view>
                <text class="emoji-section-label">{{ $ui('所有表情') }}</text>
                <view class="emoji-grid">
                    <button
                        v-for="emoji in emojiList"
                        :key="emoji"
                        class="emoji-item"
                        :aria-label="$ui('插入表情 {n0}', { n0: (emoji) })"
                        @tap="insertEmoji(emoji)"
                    >
                        <EmojiText :text="emoji" />
                    </button>
                </view>
                </template>
                </scroll-view>
                <view class="emoji-panel-tabs">
                    <button :class="{ active: emojiTab === 'emoji' }" :aria-label="$ui('所有表情')" @tap="emojiTab = 'emoji'"><UiIcon name="smile" /></button>
                    <button :class="{ active: emojiTab === 'favorites' }" :aria-label="$ui('收藏表情')" @tap="showFavoriteEmojiTab"><UiIcon name="heart" /></button>
                    <button :class="{ active: emojiTab === 'stickers' }" :aria-label="$ui('我的表情')" @tap="emojiTab = 'stickers'"><UiIcon name="image" /></button>
                    <button class="emoji-library-button" :aria-label="$ui('添加和管理表情')" @tap="showStickerLibrary = true"><UiIcon name="plus" /></button>
                </view>
            </view>

            <view class="composer-inner">
                <!-- #ifdef H5 -->
                <view v-if="pendingVideo" class="pending-video-card"><UiIcon name="file" /><text>{{ pendingVideo.file?.name || $ui('已复制的视频') }}</text><button :disabled="mediaSending" :aria-label="$ui('移除视频')" @click="clearPendingVideo">×</button></view>
                <view v-if="pendingImages.length" class="pasted-image-list" :aria-label="$ui('待发送图片')">
                    <view v-for="(image, index) in pendingImages" :key="image.url" class="pasted-image">
                        <image :src="image.url" mode="aspectFit" />
                        <button role="button" :disabled="sending" :aria-label="$ui('移除待发送图片 {n0}', { n0: (index + 1) })" @click="removePendingImage(image)">×</button>
                    </view>
                </view>
                <!-- #endif -->
                <!-- #ifdef H5 -->
                <ChatComposerInput v-if="isDesktopLayout" ref="draftInput" :value="draft" class="composer-input" :maxlength="1000" :aria-label="$ui('发送消息')" @input="handleDraftInput" @focus="handleInputFocus" @blur="handleInputBlur" @keydown.enter="handleComposerEnter" />
                <component
                    v-else
                    :is="'textarea'"
                    ref="draftInput"
                    :value="draft"
                    class="composer-input"
                    maxlength="1000"
                    rows="1"
                    enterkeyhint="send"
                    :placeholder="$ui('发送消息')"
                    :aria-label="$ui('发送消息')"
                    @input="handleDraftInput"
                    @focus="handleInputFocus"
                    @blur="handleInputBlur"
                    @keydown.enter="handleComposerEnter"
                />
                <!-- #endif -->
                <!-- #ifndef H5 -->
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
                <!-- #endif -->
                <view class="composer-toolbar">
                    <view class="composer-tools">
                        <button class="tool-btn emoji-btn" :aria-label="$ui('表情')" :aria-pressed="showEmojiPanel" @tap="toggleEmojiPanel">
                            <UiIcon name="smile" />
                        </button>
                        <button class="tool-btn favorites-btn" :aria-label="$ui('收藏')" :disabled="sending" @tap="openFavoritesModal"><UiIcon name="favorites" /></button>
                        <button class="tool-btn attach-btn" role="button" :aria-label="isDesktopLayout ? $ui('发送文件') : $ui('添加附件')"
                            :title="isDesktopLayout ? $ui('发送文件') : $ui('添加附件')" :disabled="sending || !!filePicker" :aria-disabled="sending || !!filePicker" @tap="openAttachmentSheet">
                            <UiIcon :name="isDesktopLayout ? 'folder' : 'paperclip'" />
                        </button>
                        <button v-if="isGroupConversation" class="tool-btn mention-btn" :aria-label="$ui('提及群成员')" :aria-expanded="showMentionPanel" :disabled="sending" @tap="openMentionPicker">
                            <UiIcon name="at-sign" />
                        </button>
                        <button class="tool-btn voice-btn" :class="{ recording: isRecording }" :aria-label="isRecording ? $ui('结束录音') : $ui('录制语音')" :aria-busy="isStartingRecording" :disabled="sending || isStartingRecording" @tap="toggleVoiceRecording">
                            <UiIcon :name="isRecording ? 'stop' : 'microphone'" />
                        </button>
                    </view>
                    <button class="send-btn" :disabled="mediaSending || (textOutbox?.state.running && (pendingImages.length > 0 || pendingVideo)) || (!draft.trim() && !pendingImages.length && !pendingVideo)" @click="sendMessage">
                        {{ mediaSending ? $ui('发送中') : $ui('发送') }}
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

        <FavoriteCollectionDialog v-if="showFavoritesModal" :items="allFavorites" :loading="favoritesLoading" :busy="sending" :target-title="chatTitle" @close="closeFavoritesModal" @send="sendFavoriteToCurrent" @tags="updateFavoriteTags" @delete="deleteFavoriteItems" @used="markFavoritesUsed" />
        <StickerLibraryDialog v-if="showStickerLibrary && active" :busy="sending" @close="showStickerLibrary = false" @select="sendSticker" />

        <CreateGroupDialog v-if="showAddMemberSheet && isDesktopLayout" select-members-only :title="isGroupConversation ? $ui('添加群成员') : $ui('邀请好友发起群聊')" :supplied-contacts="contactsCache" :supplied-contacts-loading="inviteContactsLoading" :supplied-contacts-error="inviteContactsError" :excluded-user-ids="isGroupConversation ? (conversation.members || []).map(member => member.userId) : []" :fixed-member-ids="isGroupConversation || isSelfConversation ? [] : [privateChatUser.userId]" :minimum-members="addMemberMinimum" :busy="addingMembers" @close="closeAddMemberSheet" @retry-contacts="loadInviteContacts" @confirm-members="confirmDesktopInvite" />
        <view v-if="showAddMemberSheet && !isDesktopLayout" class="add-member-overlay" @tap="closeAddMemberSheet">
            <view class="add-member-sheet" @tap.stop>
                <view class="detail-sheet-head">
                    <text class="headline detail-title">{{ isGroupConversation ? $ui('添加群成员') : $ui('邀请好友发起群聊') }}</text>
                    <text class="detail-close" @tap="closeAddMemberSheet">{{ $ui('关闭') }}</text>
                </view>
                <view class="add-member-search">
                    <UiIcon name="search" class="search-icon" />
                    <input v-model.trim="addMemberKeyword" class="add-member-input" :placeholder="$ui('搜索好友')" />
                </view>
                <view v-if="selectedAddMemberContacts.length" class="selected-add-strip">
                    <text class="selected-add-text">{{ $ui('已选 {n0} 人', { n0: (selectedAddMemberContacts.length) }) }}</text>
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
                    <LoadingSkeleton v-if="inviteContactsLoading && !contactsCache.length" :label="$ui('正在加载联系人')" :rows="4" />
                    <view v-else-if="inviteContactsError" class="message-load-error" role="alert"><text>{{ $ui(inviteContactsError) }}</text><button @tap="loadInviteContacts">{{ $ui('重新加载') }}</button></view>
                    <view v-else-if="!addMemberCandidates.length" class="history-tip">{{ $ui('没有可添加的好友') }}</view>
                </scroll-view>
                <button class="detail-primary-btn" :disabled="selectedAddMemberIds.length < addMemberMinimum || addingMembers || inviteContactsLoading || !!inviteContactsError" @tap="submitAddMembers">
                    {{ addingMembers ? $ui('添加中...') : $ui('完成（{n0}）', { n0: (selectedAddMemberIds.length) }) }}
                </button>
            </view>
        </view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { showLoading, showModal, showActionSheet } from '@/utils/request.js';
import { translateUi } from '@/utils/i18n.js';
import { formatFileSize } from '@/utils/fileSize.js';
import { videoPosterUrl } from '@/utils/chatWire.js';
import { isChatHistoryVerified } from '@/utils/chatRetention.js';

import ContextMenu from '@/components/ContextMenu.vue';
import UiIcon from '@/components/UiIcon.vue';
import EmojiText from '@/components/EmojiText.vue';
import MessageText from '@/components/MessageText.vue';
import { splitMessageLinks } from '@/utils/messageLinks.js';
import { saveDesktopCachedFile, invalidateLiveConversation, desktopVideoSupported, prepareDesktopVideo } from '@/utils/desktopCache.js';
import ProgressiveImage from '@/components/ProgressiveImage.vue';
import FavoriteCollectionDialog from '@/components/FavoriteCollectionDialog.vue';
import CreateGroupDialog from '@/components/CreateGroupDialog.vue';
import StickerPanel from '@/components/StickerPanel.vue';
import StickerLibraryDialog from '@/components/StickerLibraryDialog.vue';
import VideoTransferProgress from './VideoTransferProgress.vue';
// #ifdef H5
import ChatComposerInput from './ChatComposerInput.vue';
import ChatVideoPlayer from './ChatVideoPlayer.vue';
import { copiedDesktopFile } from '@/utils/clipboardFiles.js';
import { copyChatImage, readCopiedChatImage } from '@/utils/imageClipboard.js';
// #endif
import { emojiList, canonicalEmoji, preloadEmojiAssets } from '@/utils/emoji.js';
import { desktopSendShortcut } from '@/utils/desktopPreferences.js';
// #ifdef H5
import UserProfilePopover from '@/components/UserProfilePopover.vue';
// #endif
import { subscribeWebLayout } from '@/utils/webLayout.js';
import signalr from '@/utils/signalr.js';
import { videoContentType, readVideoDuration, readVideoClipboard, copyVideoReference, createVideoUploadJob } from '@/utils/videoMessage.js';
import { markRaw } from 'vue';
import { contactApi, conversationApi, messageApi } from '@/utils/api.js';
import { createClientMessageId, getMessageOutbox } from '@/utils/messageOutbox.js';
import { chooseImage, chooseVideo, chooseFile } from '@/utils/mediaPicker.js';
import { getUserInfo, showToast, request } from '@/utils/request.js';
import { getTimeValue, parseAppDate } from '@/utils/time.js';
import { isTouchContext, locateContextMenu } from '@/utils/contextMenu.js';
// #ifdef H5
import DesktopResizeHandle from '@/components/DesktopResizeHandle.vue';
// #endif

const imageDimensionCache = new Map();

export default {
    components: {
        ContextMenu,
        UiIcon,
        EmojiText,
        MessageText,
        ProgressiveImage,
        FavoriteCollectionDialog,
        CreateGroupDialog,
        StickerPanel,
        StickerLibraryDialog,
        VideoTransferProgress,
        // #ifdef H5
        ChatComposerInput,
        ChatVideoPlayer,
        // #endif
        // #ifdef H5
        UserProfilePopover, DesktopResizeHandle
        // #endif
    },
    props: {
        conversationId: { type: String, required: true },
        routeTitle: { type: String, default: '' },
        initialConversation: { type: Object, default: null },
        embedded: { type: Boolean, default: false },
        active: { type: Boolean, default: true }
    },
    emits: ['close', 'open-chat'],
    data() {
        return {
            statusBarHeight: 0,
            disposed: false,
            conversation: { ...(this.initialConversation || {}) },
            messages: [],
            historyMessageIds: new Set(),
            draft: '',
            replyingTo: null,
            highlightedMessageId: '',
            replyHighlightTimer: null,
            pendingContextPress: '',
            messageMenu: null,
            mediaSending: false,
            textOutbox: null,
            filePicker: null,
            pendingImages: [],
            pendingVideo: null,
            videoUploads: [],
            currentVideoJob: null,
            finishedVideoUploads: new Set(),
            fileDragDepth: 0,
            droppedFiles: [],
            dropSending: false,
            dropError: '',
            downloadingFileId: '',
            historyLoading: false,
            historyAccessReady: isChatHistoryVerified(),
            historySkeletonVisible: false,
            historyError: '',
            historyEpoch: 0,
            historyRequestVersion: 0,
            hasMore: true,
            beforeSequence: null,
            currentUserId: '',
            scrollIntoView: '',
            scrollWithAnimation: false,
            initialScrollPending: true,
            followingLatest: true,
            initialPositionOwner: '',
            bottomAnchorId: 'chat-bottom-anchor-init',
            composerHeight: 118,
            desktopComposerHeight: 144,
            desktopWindowHeight: 800,
            viewportHeight: 0,
            contentHeight: 0,
            keyboardHeight: 0,
            isNearBottom: true,
            newMessageCount: 0,
            aboveUnreadCount: 0,
            initialUnreadPending: false,
            unreadBoundaryLoading: true,
            unreadBoundaryReady: false,
            initialLastReadSequence: 0,
            initialLastMessageSequence: 0,
            unreadHistoryStartSequence: null,
            unreadHistoryHasMore: true,
            unreadLocating: false,
            initialUnreadConsuming: false,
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
            groupActionPending: false,
            detailRefreshTimer: null,
            restrictionRefreshTimer: null,
            restrictionDeadline: 0,
            detailRequestVersion: 0,
            chatUnavailable: false,
            contactsCache: [],
            inviteContactsLoading: false,
            inviteContactsError: '',
            inviteContactsRevision: 0,
            currentContact: null,
            privateAlias: '',
            showMentionPanel: false,
            mentionQuery: '',
            selectedMentions: [],
            mentionResultVisible: false,
            mentionResultLoading: false,
            messageSearchRequest: 0,
            mentionResultTitle: '',
            mentionResults: [],
            showEmojiPanel: false,
            desktop: false,
            windowResizeHandler: null,
            popoverPointerHandler: null,
            popoverKeyHandler: null,
            profilePopover: null,
            showGroupNicknames: true,
            emojiTab: 'emoji',
            showStickerLibrary: false,
            emojiPopoverStyle: {},
            recentEmojis: [],
            favoriteImages: [],
            favoriteMessages: [],
            showFavoritesModal: false,
            favoritesLoading: false,
            favoritesRequest: 0,
            favoriteKeyword: '',
            favoriteFilter: 'all',
            selectedFavoriteId: '',
            favoriteCategories: [
                { id: 'all', label: '全部收藏', icon: 'favorites' },
                { id: 'recent', label: '最近使用', icon: 'clock' },
                { id: 'media', label: '图片与视频', icon: 'image' },
                { id: 'text', label: '文字', icon: 'quote' }
            ],
            conversationPreferences: { isMuted: false, isPinned: false },
            preferencesLoading: false,
            preferencePending: false,
            preferencesError: '',
            preferencesRequest: 0,
            showAddMemberSheet: false,
            addMemberKeyword: '',
            selectedAddMemberIds: [],
            addedMemberIds: [],
            addingMembers: false,
            detailMemberExpanded: false,
            detailMemberKeyword: '',
            isRecording: false,
            recordingSeconds: 0,
            recordTimer: null,
            recorderManager: null,
            recordingCanceled: false,
            h5MediaRecorder: null,
            h5RecordStream: null,
            recordingRequestRevision: 0,
            isStartingRecording: false,
            voiceAudio: null,
            voiceMessageId: '',
            playingVoiceMessageId: '',
            nativeVideoId: '',
            voicePlaybackRevision: 0,
            voicePlaybackTimer: null,
            pasteHandler: null,
            emojiList
        };
    },
    computed: {
        sending: {
            get() { return this.mediaSending || !!this.textOutbox?.state.running; },
            set(value) { this.mediaSending = value; }
        },
        displayedMessages() {
            if (!this.historyAccessReady) return [];
            if (this.isDissolved) return this.messages;
            const known = new Set(this.messages.map(item => item.id));
            const outgoing = (this.textOutbox?.state.entries || []).filter(item => item.deliveryState !== 'sent' && !known.has(item.id));
            return [...this.messages, ...outgoing];
        },
        isDesktopLayout() {
            return this.desktop;
        },
        allFavorites() {
            const messages = this.favoriteMessages.map(item => ({ ...item, id: item.messageId }));
            const ids = new Set(messages.map(item => item.messageId));
            return [...messages, ...this.favoriteImages.filter(item => !ids.has(item.messageId)).map(item => ({
                ...item, id: item.messageId || item.reference, type: 2,
                sourceName: '收藏的图片', available: !!item.content, savedAt: item.savedAt || ''
            }))].sort((left, right) => Date.parse(right.savedAt || 0) - Date.parse(left.savedAt || 0));
        },
        filteredFavorites() {
            const keyword = this.favoriteKeyword.trim().toLowerCase();
            const items = this.allFavorites.filter(item => {
                if (this.favoriteFilter === 'recent' && !item.lastUsedAt) return false;
                if (this.favoriteFilter === 'media' && ![2, 5].includes(item.type)) return false;
                if (this.favoriteFilter === 'text' && item.type !== 1) return false;
                return !keyword || [item.type === 1 ? item.content : '', item.sourceName].some(value => String(value || '').toLowerCase().includes(keyword));
            });
            return this.favoriteFilter === 'recent' ? items.sort((left, right) => Date.parse(right.lastUsedAt) - Date.parse(left.lastUsedAt)) : items;
        },
        selectedFavorite() {
            return this.allFavorites.find(item => item.id === this.selectedFavoriteId && item.available) || null;
        },
        chatTitle() {
            if (!this.isGroupConversation && this.privateChatUser.userId) {
                return this.privateDisplayName;
            }
            const title = this.conversation.title || this.routeTitle || '聊天';
            return this.isDissolved ? translateUi('{n0}（已解散）', { n0: (title) }) : title;
        },

        isGroupConversation() {
            return Number(this.conversation.type) === 2;
        },

        isGroupOwner() {
            return this.isGroupConversation && this.conversation.creatorId === this.currentUserId;
        },

        isDissolved() { return !!(this.conversation.isDissolved || this.initialConversation?.isDissolved); },

        currentGroupMember() {
            return (this.conversation.members || []).find(member => member.userId === this.currentUserId) || {};
        },

        speechRestriction() {
            return this.isDissolved ? translateUi('群聊已解散，无法发送消息') : translateUi(this.conversation.speechRestriction || '');
        },
        groupRestrictionEnd() {
            if (this.isDissolved || !this.conversation.isAdministrativelyRestricted) return '';
            return parseAppDate(this.conversation.administrativeRestrictionUntil)?.toLocaleString() || '';
        },

        privateChatUser() {
            if (this.isGroupConversation) {
                return {};
            }

            const members = this.conversation.members || [];
            return members.find(item => item.userId !== this.currentUserId)
                || (members.length === 1 && members[0].userId === this.currentUserId ? members[0] : {});
        },

        isSelfConversation() {
            return !this.isGroupConversation && this.privateChatUser.userId === this.currentUserId;
        },

        addMemberMinimum() {
            return this.isGroupConversation || this.isSelfConversation ? 1 : 2;
        },

        privateDisplayName() {
            return this.currentContact?.alias || this.privateChatUser.nickname || this.privateChatUser.username || this.routeTitle || translateUi('聊天对象');
        },

        groupMembers() {
            return (this.conversation.members || []).filter((item) => item.userId !== this.currentUserId);
        },

        visibleDetailMembers() {
            const keyword = this.detailMemberKeyword.toLowerCase();
            const members = (this.conversation.members || []).filter(member => !keyword || [this.memberDisplayName(member), member.username].some(value => String(value || '').toLowerCase().includes(keyword)));
            return this.detailMemberExpanded || keyword ? members : members.slice(0, this.isDesktopLayout ? 15 : 20);
        },

        hasMoreDetailMembers() {
            return !this.detailMemberKeyword && !this.detailMemberExpanded && (this.conversation.members || []).length > (this.isDesktopLayout ? 15 : 20);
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
                bottom: `${this.keyboardHeight}px`,
                ...(this.isDesktopLayout ? { height: `${Math.max(this.boundedComposerHeight, this.pendingImages.length ? 230 : 0)}px` } : {})
            };
        },
        maxComposerHeight() { return Math.max(136, Math.min(420, this.desktopWindowHeight - 264)); },
        boundedComposerHeight() { return Math.max(136, Math.min(this.maxComposerHeight, this.desktopComposerHeight)); },

        pillStyle() {
            return {
                bottom: `${this.keyboardHeight + this.composerHeight + (this.isDesktopLayout ? 22 : 18)}px`
            };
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
        conversationId() {
            this.nativeVideoId = '';
            this.stopVoicePlayback();
        },
        historyLoading(loading) {
            clearTimeout(this.historySkeletonTimer);
            this.historySkeletonVisible = false;
            if (loading) this.historySkeletonTimer = setTimeout(() => {
                if (!this.disposed && this.historyLoading) this.historySkeletonVisible = true;
            }, 180);
        },
        'initialConversation.isDissolved'(value) {
            if (value && !this.conversation.isDissolved) this.applyGroupDissolution();
        },
        speechRestriction(restriction) {
            if (restriction) {
                if (this.isRecording) this.cancelVoiceRecording();
                this.showMentionPanel = false;
                this.showEmojiPanel = false;
                this.closeFavoritesModal();
                this.inputFocused = false;
                this.keyboardHeight = 0;
            }
            this.scheduleLayoutMeasure(this.isNearBottom);
        },
        active(visible) {
            if (this.restrictionDeadline) this.scheduleRestrictionRefresh();
            if (visible && this.initialScrollPending) void this.positionInitialHistory();
            if (visible && this.isNearBottom) {
                this.queueMarkAllRead();
            }
            if (!visible) {
                this.nativeVideoId = '';
                this.clearVideoUploads();
                this.stopVoicePlayback();
                this.fileDragDepth = 0;
                if (!this.dropSending) this.clearDroppedFiles();
                this.profilePopover = null;
                this.closeMessageMenu();
                this.closeMoreSheet();
                this.closeFavoritesModal();
                this.showEmojiPanel = false;
                this.pendingContextPress = '';
                if (this.isRecording) this.cancelVoiceRecording();
            }
        }
    },
    mounted() {
        const info = uni.getSystemInfoSync();
        this.statusBarHeight = info.statusBarHeight || 0;
        // #ifdef H5
        const savedHeight = Number(uni.getStorageSync('im-desktop-composer-height'));
        if (savedHeight >= 136 && savedHeight <= 420) this.desktopComposerHeight = savedHeight;
        this.windowResizeHandler = subscribeWebLayout(({ desktop, height }) => {
            this.desktopWindowHeight = height;
            if (this.desktop && !desktop) {
                this.profilePopover = null;
                this.closeMoreSheet();
            }
            this.desktop = desktop;
            this.showEmojiPanel = false;
            this.scheduleLayoutMeasure();
        });
        window.addEventListener('focus', this.resumeReadTracking);
        document.addEventListener('visibilitychange', this.resumeReadTracking);
        this.stopDesktopFocusTracking = window.imDesktop?.onWindowFocused?.(this.resumeReadTracking);
        // #endif
        const user = getUserInfo();
        this.textOutbox = getMessageOutbox(this.conversationId);
        uni.$on('outgoing-message-sent', this.handleRealtimeMessage);
        this.currentUserId = user?.id || user?.userId || '';
        // #ifdef H5
        this.showGroupNicknames = uni.getStorageSync(`group-nickname-display:${this.currentUserId}:${this.conversationId}`) !== false;
        // #endif

        signalr.on('ReceiveMessage', this.handleRealtimeMessage);
        signalr.on('MessageRecalled', this.handleMessageRecalled);
        signalr.on('ConversationChanged', this.handleConversationChanged);
        signalr.on('ConversationRead', this.handleConversationRead);
        signalr.on('Reconnected', this.handleRealtimeReconnected);
        signalr.on('MessageUploadProgress', this.handleVideoUploadProgress);
        signalr.on('Reconnecting', this.clearVideoUploads);
        signalr.on('Closed', this.clearVideoUploads);
        this.videoUploadSweep = setInterval(() => { this.videoUploads = this.videoUploads.filter(item => Date.now() - item.receivedAt < 45000); }, 5000);
        uni.$on('chat-history-access-changed', this.handleHistoryAccessChanged);
        this.loadFavoriteImages();
        this.loadFavoriteMessages();
        this.loadRecentEmojis();
        this.initVoiceRecorder();
        this.bindPasteFiles();
        this.bindPopoverDismiss();
        this.bindKeyboardEvents();
        // #ifdef H5
        this.messageDoubleClickHandler = event => {
            const element = event.target.closest?.('.bubble.selectable-message');
            if (!element || !this.$el.contains(element)) return;
            const messageId = element.closest('.message-row')?.id.slice('message-'.length);
            const message = this.messages.find(item => item.id === messageId);
            if (message) this.selectMessageText(event, message, element);
        };
        this.$el.addEventListener('dblclick', this.messageDoubleClickHandler);
        this.messageSelectionCopyHandler = this.copySelectedMessage;
        document.addEventListener('copy', this.messageSelectionCopyHandler);
        // #endif
        this.bindFileDrop();
        this.bindHistoryScroll();

        this.initPage();
    },
    beforeUnmount() {
        this.clearVideoUploads();
        clearInterval(this.videoUploadSweep);
        this.stopNativeFilePaste?.();
        this.clearDroppedFiles();
        this.clearPendingVideo();
        clearTimeout(this.historySkeletonTimer);
        // #ifdef H5
        this.pendingImages.forEach(image => URL.revokeObjectURL(image.url));
        // #endif
        this.unbindFileDrop?.();
        this.unbindHistoryScroll?.();
        this.filePicker?.cancel?.();
        this.mediaPicker?.cancel?.();
        this.filePicker = null;
        this.disposed = true;
        uni.$off('outgoing-message-sent', this.handleRealtimeMessage);
        this.stopVoicePlayback();
        this.favoritesRequest += 1;
        this.preferencesRequest += 1;
        // #ifdef H5
        this.windowResizeHandler?.();
        window.removeEventListener('focus', this.resumeReadTracking);
        this.$el.removeEventListener('dblclick', this.messageDoubleClickHandler);
        document.removeEventListener('copy', this.messageSelectionCopyHandler);
        document.removeEventListener('visibilitychange', this.resumeReadTracking);
        this.stopDesktopFocusTracking?.();
        // #endif
        if (this.isRecording) {
            this.cancelVoiceRecording();
        }
        signalr.off('ReceiveMessage', this.handleRealtimeMessage);
        signalr.off('MessageRecalled', this.handleMessageRecalled);
        signalr.off('ConversationChanged', this.handleConversationChanged);
        signalr.off('ConversationRead', this.handleConversationRead);
        signalr.off('Reconnected', this.handleRealtimeReconnected);
        signalr.off('MessageUploadProgress', this.handleVideoUploadProgress);
        signalr.off('Reconnecting', this.clearVideoUploads);
        signalr.off('Closed', this.clearVideoUploads);
        uni.$off('chat-history-access-changed', this.handleHistoryAccessChanged);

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
        clearTimeout(this.detailRefreshTimer);
        clearTimeout(this.restrictionRefreshTimer);

        if (this.recordTimer) {
            clearInterval(this.recordTimer);
        }

        this.unbindPasteFiles();
        // #ifdef H5
        if (this.popoverPointerHandler) {
            document.removeEventListener('pointerdown', this.popoverPointerHandler, true);
        }
        if (this.popoverKeyHandler) document.removeEventListener('keydown', this.popoverKeyHandler);
        // #endif

        if (typeof uni.offKeyboardHeightChange === 'function' && this.keyboardHandler) {
            uni.offKeyboardHeightChange(this.keyboardHandler);
        }
    },
    methods: {
        selectMessageText(event, item, element) {
            // #ifdef H5
            if (!this.active || !this.isDesktopLayout || Number(item.type) !== 1 || item.recalledAt) return;
            event.preventDefault();
            this.closeMessageMenu();
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection.removeAllRanges(); selection.addRange(range);
            this.messageTextSelection = { messageId: item.id, content: item.content, element, range: range.cloneRange() };
            // #endif
        },
        copySelectedMessage(event) {
            // #ifdef H5
            const chosen = this.messageTextSelection, selection = window.getSelection();
            if (!this.active || this.disposed || !chosen || !selection?.rangeCount || selection.isCollapsed || !event.clipboardData || !this.$el.contains(chosen.element)) return;
            const range = selection.getRangeAt(0), message = this.messages.find(item => item.id === chosen.messageId);
            if (!message || message.recalledAt || message.content !== chosen.content || range.compareBoundaryPoints(0, chosen.range) !== 0 || range.compareBoundaryPoints(2, chosen.range) !== 0) return;
            event.preventDefault(); event.clipboardData.setData('text/plain', message.content);
            // #endif
        },
        bindHistoryScroll() {
            // #ifdef H5
            // Uni-app's view event normalizes target; read native scroll metrics from the DOM.
            const container = this.getH5ScrollContainer();
            if (!container) return;
            const scroll = event => this.handleNativeScroll(event);
            const wheel = event => {
                if (event.deltaY < 0) this.followingLatest = false;
                if (this.isDesktopLayout && this.active && event.deltaY < 0 && container.scrollTop <= 80 && !this.initialScrollPending && !this.shouldHoldHistoryPosition()) this.loadMore();
            };
            const touchMove = () => { this.followingLatest = false; };
            const pointerDown = event => {
                if (event.clientX >= container.getBoundingClientRect().right - 14) this.followingLatest = false;
            };
            const keyDown = event => {
                if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) this.followingLatest = false;
            };
            container.addEventListener('scroll', scroll, { passive: true });
            container.addEventListener('wheel', wheel, { passive: true });
            container.addEventListener('touchmove', touchMove, { passive: true });
            container.addEventListener('pointerdown', pointerDown, { passive: true });
            container.addEventListener('keydown', keyDown);
            const resizeObserver = new ResizeObserver(() => this.handleViewportContentResize());
            resizeObserver.observe(container);
            const stack = container.querySelector('.message-stack-wrap');
            if (stack) resizeObserver.observe(stack);
            this.unbindHistoryScroll = () => {
                resizeObserver.disconnect();
                container.removeEventListener('scroll', scroll);
                container.removeEventListener('wheel', wheel);
                container.removeEventListener('touchmove', touchMove);
                container.removeEventListener('pointerdown', pointerDown);
                container.removeEventListener('keydown', keyDown);
            };
            // #endif
        },
        bindFileDrop() {
            // #ifdef H5
            const root = this.$el;
            const hasFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
            const preventNavigation = event => { if (hasFiles(event)) event.preventDefault(); };
            const reset = () => { this.fileDragDepth = 0; };
            const enter = event => { if (this.isDesktopLayout && this.active && hasFiles(event)) { event.preventDefault(); this.fileDragDepth += 1; } };
            const over = event => { if (this.isDesktopLayout && this.active && hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = this.sending || this.speechRestriction ? 'none' : 'copy'; } };
            const leave = event => { if (hasFiles(event)) this.fileDragDepth = Math.max(0, this.fileDragDepth - 1); };
            const drop = event => {
                if (!hasFiles(event)) return;
                event.preventDefault(); reset();
                if (!this.isDesktopLayout || !this.active || this.disposed) return;
                if (Array.from(event.dataTransfer.items || []).some(item => item.webkitGetAsEntry?.()?.isDirectory)) return showToast('暂不支持文件夹，请先压缩后发送');
                this.queueDroppedFiles(Array.from(event.dataTransfer.files || []));
            };
            for (const [name, handler] of [['dragenter', enter], ['dragover', over], ['dragleave', leave], ['drop', drop]]) root.addEventListener(name, handler);
            document.addEventListener('dragover', preventNavigation);
            document.addEventListener('drop', preventNavigation);
            window.addEventListener('blur', reset);
            this.unbindFileDrop = () => {
                for (const [name, handler] of [['dragenter', enter], ['dragover', over], ['dragleave', leave], ['drop', drop]]) root.removeEventListener(name, handler);
                document.removeEventListener('dragover', preventNavigation); document.removeEventListener('drop', preventNavigation); window.removeEventListener('blur', reset);
            };
            // #endif
        },
        queueDroppedFiles(files) {
            if (!files.length) return false;
            if (this.sending || this.droppedFiles.length) { showToast('请先完成当前文件发送'); return false; }
            if (this.speechRestriction) { showToast(this.speechRestriction); return false; }
            if (files.length > 10) { showToast('一次最多发送 10 个文件'); return false; }
            if (files.some(file => !file.size)) { showToast('不能发送空文件'); return false; }
            this.showEmojiPanel = false;
            this.dropError = '';
            this.droppedFiles = files.map(file => ({ file, status: 'pending' }));
            // #ifdef H5
            this.$nextTick(() => this.$el.querySelector('.file-drop-dialog')?.focus({ preventScroll: true }));
            // #endif
            return true;
        },
        removeDroppedFile(index) {
            this.droppedFiles.splice(index, 1)[0]?.file.release?.();
            if (!this.droppedFiles.length) this.restoreComposerFocus();
        },
        clearDroppedFiles() {
            this.droppedFiles.forEach(entry => entry.file.release?.());
            this.droppedFiles = [];
            this.dropError = '';
        },
        cancelDroppedFiles() {
            if (this.dropSending) return;
            this.clearDroppedFiles();
            this.restoreComposerFocus();
        },
        async sendDroppedFiles() {
            if (this.dropSending || this.sending || this.speechRestriction) return;
            this.dropSending = true; this.dropError = '';
            const conversationId = this.conversationId;
            try {
                for (const entry of this.droppedFiles) {
                    if (this.disposed || !this.active || conversationId !== this.conversationId) break;
                    if (entry.status === 'sent') continue;
                    entry.status = 'sending';
                    const sent = await this.sendFileMessage(entry.file);
                    entry.status = sent ? 'sent' : 'failed';
                    if (!sent) { this.dropError = '发送未完成，请重试剩余文件'; break; }
                    entry.file.release?.();
                }
                if (this.droppedFiles.every(entry => entry.status === 'sent')) this.clearDroppedFiles();
            } finally { this.dropSending = false; }
        },
        saveComposerHeight() {
            uni.setStorageSync('im-desktop-composer-height', this.boundedComposerHeight);
            this.scheduleLayoutMeasure(this.isNearBottom);
        },
        async initPage() {
            if (this.disposed || this.chatUnavailable || this.historyLoading) return;
            const epoch = this.historyEpoch;
            const conversationId = this.conversationId;
            this.initialScrollPending = true;
            this.followingLatest = true;
            // Details and read progress refresh independently. A validated live
            // history page should become visible without waiting on either.
            void this.loadConversationDetail();
            void this.loadInitialUnreadBoundary();
            const history = this.loadHistory();
            const requestVersion = this.historyRequestVersion;
            await history;

            if (this.disposed || epoch !== this.historyEpoch || conversationId !== this.conversationId || requestVersion !== this.historyRequestVersion) {
                return;
            }
            await this.positionInitialHistory();
        },

        async positionInitialHistory() {
            const epoch = this.historyEpoch, requestVersion = this.historyRequestVersion, conversationId = this.conversationId;
            const isCurrent = () => !this.disposed && !this.chatUnavailable && this.active && this.historyAccessReady &&
                this.initialScrollPending && !this.historyLoading && epoch === this.historyEpoch &&
                requestVersion === this.historyRequestVersion && conversationId === this.conversationId;
            if (!isCurrent()) return;
            const owner = `${epoch}:${requestVersion}:${conversationId}`;
            if (this.initialPositionOwner === owner) return;
            this.initialPositionOwner = owner;
            try {
                this.scrollWithAnimation = false;
                this.ensureBottomVisible(true);
                // Revalidation and retries replace the first page too. Position it while
                // concealed, including mobile H5 and panels returning from another tab.
                // #ifdef H5
                await this.$nextTick();
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                if (!isCurrent() || !(this.getH5ScrollContainer()?.clientHeight > 0)) return;
                this.forceH5ScrollToBottom();
                // #endif
                if (!isCurrent()) return;
                this.initialScrollPending = false;
                this.queueMarkAllRead();
            } finally {
                if (this.initialPositionOwner === owner) this.initialPositionOwner = '';
            }
        },

        async loadInitialUnreadBoundary() {
            const epoch = this.historyEpoch;
            // #ifndef H5
            this.unreadBoundaryLoading = false;
            this.unreadBoundaryReady = true;
            return;
            // #endif
            try {
                const boundary = await this.readUnreadBoundary();
                if (!this.disposed && epoch === this.historyEpoch) this.applyUnreadBoundary(boundary);
            } catch (error) {
                console.error('读取会话未读位置失败', error);
            } finally {
                if (!this.disposed && epoch === this.historyEpoch) {
                    this.unreadBoundaryLoading = false;
                    if (!this.initialScrollPending) this.queueMarkAllRead();
                }
            }
        },

        async readUnreadBoundary() {
            const boundary = await conversationApi.getReadPosition(this.conversationId);
            if (!boundary || !Number.isSafeInteger(boundary.lastReadSequence) || !Number.isSafeInteger(boundary.lastMessageSequence) ||
                boundary.lastReadSequence < 0 || boundary.lastMessageSequence < 0 || !Number.isSafeInteger(boundary.unreadCount) || boundary.unreadCount < 0) {
                throw new Error('未读位置暂不可用，请稍后重试');
            }
            return boundary;
        },

        applyUnreadBoundary(boundary, displayedThrough = null) {
            this.initialLastReadSequence = Math.max(this.initialLastReadSequence, boundary.lastReadSequence);
            this.initialLastMessageSequence = boundary.lastMessageSequence;
            this.unreadBoundaryReady = true;
            const unreadCount = Math.min(boundary.unreadCount, Math.max(0, boundary.lastMessageSequence - this.initialLastReadSequence));
            const remainingBelow = displayedThrough !== null && this.initialLastReadSequence >= displayedThrough;
            this.initialUnreadPending = unreadCount > 0 && !remainingBelow;
            this.aboveUnreadCount = this.initialUnreadPending ? unreadCount : 0;
            if (remainingBelow && unreadCount > 0) this.newMessageCount = Math.max(this.newMessageCount, unreadCount);
        },

        mergeUnreadHistory(page, contiguous = false) {
            if (this.isDissolved) return;
            const incoming = page.messages || [];
            const known = new Set(this.messages.map(item => item.id));
            this.messages = [...incoming.filter(item => !known.has(item.id)), ...this.messages].sort((left, right) => left.sequence - right.sequence);
            if (contiguous && incoming.length) {
                this.unreadHistoryStartSequence = Math.min(...incoming.map(item => item.sequence));
                this.unreadHistoryHasMore = !!page.hasMore;
                this.beforeSequence = this.unreadHistoryStartSequence;
                this.hasMore = !!page.hasMore;
            }
        },

        async jumpToFirstUnread() {
            this.followingLatest = false;
            if (this.unreadLocating || this.historyLoading || !this.initialUnreadPending) return;
            const epoch = this.historyEpoch;
            const requestVersion = ++this.historyRequestVersion;
            const isCurrent = () => !this.disposed && !this.chatUnavailable && epoch === this.historyEpoch && requestVersion === this.historyRequestVersion;
            this.unreadLocating = true;
            this.historyLoading = true;
            this.historyRestoring = true;
            this.pendingScrollToBottom = false;
            clearTimeout(this.followScrollTimer);
            clearTimeout(this.markReadTimer);
            try {
                // A cached conversation can retain a count after another window has
                // advanced its read position. Revalidate before locating or consuming it.
                const boundary = await this.readUnreadBoundary();
                if (!isCurrent()) return;
                this.applyUnreadBoundary(boundary);
                if (!boundary.unreadCount) {
                    uni.$emit('conversation-refresh');
                    return;
                }
                const latest = this.messages[this.messages.length - 1]?.sequence || 0;
                if (latest < boundary.lastMessageSequence || this.unreadHistoryStartSequence === null) {
                    const tail = await messageApi.getHistory(this.conversationId, null, 100);
                    if (!isCurrent()) return;
                    this.mergeUnreadHistory(tail, true);
                }
                while (this.unreadHistoryHasMore && this.unreadHistoryStartSequence > this.initialLastReadSequence + 1) {
                    const before = this.unreadHistoryStartSequence;
                    const page = await messageApi.getHistory(this.conversationId, before, 100);
                    if (!isCurrent()) return;
                    const previous = page.messages || [];
                    if (!previous.length || previous.every(item => item.sequence >= before)) break;
                    this.mergeUnreadHistory(page, true);
                }
                // Read progress is a conversation sequence watermark. Own and recalled
                // rows still occupy that sequence and must remain valid anchors.
                const first = this.messages.find(item => item.sequence > this.initialLastReadSequence && item.sequence <= this.initialLastMessageSequence);
                if (!first) throw new Error('未读消息暂不可定位，已保留未读状态，请刷新后重试');
                await this.$nextTick();
                if (!isCurrent()) return;
                this.scrollToMessage(first.id);
                await this.$nextTick();
                if (!isCurrent()) return;
                await this.markAllRead({ consumeInitial: true });
            } catch (error) {
                if (isCurrent()) showToast(error.message || '定位未读消息失败');
            } finally {
                if (isCurrent()) {
                    this.unreadLocating = false;
                    this.historyLoading = false;
                    this.finishHistoryPreserve(180);
                }
            }
        },

        reconcileInitialUnreadVisibility() {
            // #ifdef H5
            if (!this.initialUnreadPending || this.unreadBoundaryLoading || this.unreadLocating || this.initialUnreadConsuming || !this.messages.length) return;
            if (this.unreadHistoryStartSequence === null || this.unreadHistoryStartSequence > this.initialLastReadSequence + 1) return;
            const first = this.messages.find(item => item.sequence > this.initialLastReadSequence && item.sequence <= this.initialLastMessageSequence);
            const container = this.getH5ScrollContainer();
            const target = first && container?.querySelector(`#message-${first.id}`);
            if (!target) return;
            const viewport = container.getBoundingClientRect();
            const rect = target.getBoundingClientRect();
            if (rect.bottom > viewport.top && rect.top < viewport.bottom) {
                this.initialUnreadConsuming = true;
                this.markAllRead({ consumeInitial: true }).finally(() => { this.initialUnreadConsuming = false; });
            }
            // #endif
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

        bindPopoverDismiss() {
            // #ifdef H5
            // Uni-app normalizes template event targets into plain objects. Listen to
            // the native event so the opener and popover can be identified reliably.
            this.popoverPointerHandler = (event) => {
                const target = event.target;
                if (!target?.closest) return;
                if (this.showEmojiPanel && target?.closest && !target.closest('.emoji-panel, .emoji-btn, .sticker-library-overlay')) {
                    this.showEmojiPanel = false;
                }
                if (this.isDesktopLayout && this.showMoreSheet && !target.closest('.desktop-detail-overlay, .more-btn, .add-member-overlay, .uni-modal, [role="dialog"]')) {
                    this.closeMoreSheet();
                }
            };
            document.addEventListener('pointerdown', this.popoverPointerHandler, true);
            this.popoverKeyHandler = (event) => {
                if (event.key !== 'Escape') return;
                if (document.fullscreenElement) {
                    event.preventDefault();
                    void document.exitFullscreen().catch(() => {});
                    return;
                }
                this.profilePopover = null;
                this.showEmojiPanel = false;
                this.closeMoreSheet();
            };
            document.addEventListener('keydown', this.popoverKeyHandler);
            // #endif
        },

        loadRecentEmojis() {
            try {
                const saved = uni.getStorageSync('recentEmojis:' + this.currentUserId);
                const values = typeof saved === 'string' ? JSON.parse(saved) : saved;
                this.recentEmojis = Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string').map(canonicalEmoji).filter(value => this.emojiList.includes(value)))].slice(0, 10) : [];
            } catch {
                this.recentEmojis = [];
            }
        },

        loadFavoriteMessages() {
            try {
                const saved = uni.getStorageSync('favoriteMessages:' + this.currentUserId);
                const values = typeof saved === 'string' ? JSON.parse(saved) : saved;
                this.favoriteMessages = Array.isArray(values) ? values.filter(item => item?.messageId && item.conversationId && Number.isSafeInteger(item.sequence) && [1, 2, 3, 5].includes(item.type)).slice(0, 48) : [];
            } catch {
                this.favoriteMessages = [];
            }
        },

        saveFavoriteMessages() {
            // Persist source references only; decrypted text and temporary media URLs stay in memory.
            const saved = this.favoriteMessages.slice(0, 48).map(({ messageId, conversationId, sequence, type, sourceName, savedAt, lastUsedAt, tags }) => ({ messageId, conversationId, sequence, type, sourceName, savedAt, lastUsedAt, tags }));
            uni.setStorageSync('favoriteMessages:' + this.currentUserId, JSON.stringify(saved));
        },

        addFavoriteMessage(item) {
            if (!item || item.recalledAt || ![1, 2, 3, 5].includes(Number(item.type))) return;
            if (this.favoriteMessages.some(favorite => favorite.messageId === item.id)) {
                showToast('已收藏过这条消息');
                return;
            }
            this.favoriteMessages = [{
                messageId: item.id, conversationId: item.conversationId, sequence: Number(item.sequence),
                type: Number(item.type), sourceName: item.senderName, savedAt: new Date().toISOString(),
                content: item.content, reference: item.mediaReference, mediaExpiresAt: item.mediaExpiresAt, available: true
            }, ...this.favoriteMessages].slice(0, 48);
            this.saveFavoriteMessages();
            showToast('已收藏', 'success');
        },

        async readFavoriteSource(item) {
            const page = await messageApi.getHistory(item.conversationId, Number(item.sequence) + 1, 1);
            const source = page.messages.find(message => message.id === item.messageId);
            if (!source || source.recalledAt) throw new Error('原消息已撤回或无法访问');
            return source;
        },

        async openFavoritesModal() {
            this.showEmojiPanel = false;
            this.showMentionPanel = false;
            this.favoriteKeyword = '';
            this.favoriteFilter = 'all';
            this.selectedFavoriteId = '';
            this.showFavoritesModal = true;
            this.favoritesLoading = true;
            const request = ++this.favoritesRequest;
            const hydrated = [];
            for (const item of this.favoriteMessages) {
                try {
                    const source = await this.readFavoriteSource(item);
                    hydrated.push({ ...item, content: source.content, reference: source.mediaReference, extraData: source.extraData, mediaExpiresAt: source.mediaExpiresAt, available: true });
                } catch {
                    hydrated.push({ ...item, content: '', available: false });
                }
                if (this.disposed || request !== this.favoritesRequest) return;
            }
            await Promise.all(this.favoriteImages.map(async item => {
                const available = await this.ensureMediaLink(item);
                if (!available) item.content = '';
            }));
            if (this.disposed || request !== this.favoritesRequest) return;
            this.favoriteMessages = hydrated;
            this.favoritesLoading = false;
        },

        closeFavoritesModal() {
            if (this.sending) return;
            this.showFavoritesModal = false;
            this.selectedFavoriteId = '';
            this.favoritesRequest += 1;
        },

        sendFavoriteToCurrent(id) {
            this.selectedFavoriteId = id;
            return this.sendSelectedFavorite();
        },

        updateFavoriteTags({ ids, tags }) {
            for (const item of [...this.favoriteMessages, ...this.favoriteImages]) {
                if (ids.includes(item.messageId || item.reference)) item.tags = tags.slice();
            }
            this.saveFavoriteMessages(); this.saveFavoriteImages();
        },

        deleteFavoriteItems(ids) {
            this.favoriteMessages = this.favoriteMessages.filter(item => !ids.includes(item.messageId));
            this.favoriteImages = this.favoriteImages.filter(item => !ids.includes(item.messageId || item.reference));
            this.saveFavoriteMessages(); this.saveFavoriteImages();
        },

        markFavoritesUsed(ids) {
            for (const item of [...this.favoriteMessages, ...this.favoriteImages]) {
                if (ids.includes(item.messageId || item.reference)) item.lastUsedAt = new Date().toISOString();
            }
            this.saveFavoriteMessages(); this.saveFavoriteImages();
        },

        async sendSelectedFavorite() {
            const item = this.selectedFavorite;
            if (!item || this.sending || this.speechRestriction) return;
            const conversationId = this.conversationId;
            this.sending = true;
            try {
                const source = item.conversationId ? await this.readFavoriteSource(item) : null;
                const type = Number(source?.type || item.type);
                const reference = source?.mediaReference || item.reference;
                if (type !== 1 && !reference) throw new Error('收藏附件不可用');
                const result = await messageApi.send({
                    conversationId, messageType: type,
                    content: type === 1 ? source.content : reference,
                    extraData: source?.extraData
                });
                if (this.disposed || conversationId !== this.conversationId) return;
                this.upsertMessage(result);
                const saved = this.favoriteMessages.find(favorite => favorite.messageId === item.messageId);
                if (saved) {
                    saved.lastUsedAt = new Date().toISOString();
                    this.saveFavoriteMessages();
                } else {
                    const image = this.favoriteImages.find(favorite => favorite.messageId === item.messageId);
                    if (image) {
                        image.lastUsedAt = new Date().toISOString();
                        this.saveFavoriteImages();
                    }
                }
                this.showFavoritesModal = false;
                this.newMessageCount = 0;
                this.ensureBottomVisible(true);
                this.queueMarkAllRead();
                uni.$emit('conversation-refresh');
            } catch (error) {
                showToast(error.message || '发送收藏失败');
            } finally {
                this.sending = false;
            }
        },

        showFavoriteEmojiTab() {
            this.emojiTab = 'favorites';
            void this.refreshFavoriteImages();
        },

        loadFavoriteImages() {
            const raw = uni.getStorageSync('favoriteImages:' + this.currentUserId);
            try {
                const saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
                this.favoriteImages = Array.isArray(saved) ? saved.filter(item => typeof item?.reference === 'string').slice(0, 48) : [];
            } catch (error) {
                this.favoriteImages = [];
            }
            void this.refreshFavoriteImages();
        },

        async refreshFavoriteImages() {
            for (const item of this.favoriteImages.slice()) {
                if (this.disposed) return;
                await this.ensureMediaLink(item, { force: true });
            }
        },

        saveFavoriteImages() {
            const saved = this.favoriteImages.slice(0, 48).map(({ reference, messageId, independent, savedAt, lastUsedAt, tags }) => ({ reference, messageId, independent, savedAt, lastUsedAt, tags }));
            uni.setStorageSync('favoriteImages:' + this.currentUserId, JSON.stringify(saved));
        },

        async addFavoriteImage(item) {
            if (!item?.mediaReference) {
                return;
            }

            const exists = this.favoriteImages.some((favorite) => favorite.messageId === item.id);
            if (!exists) {
                let saved;
                try { saved = await messageApi.saveFavoriteImage(item.mediaReference); }
                catch (error) { showToast(error.message || '收藏表情失败'); return; }
                if (this.disposed) return;
                this.favoriteImages = [
                    {
                        reference: saved.reference,
                        independent: true,
                        messageId: item.id,
                        content: saved.url,
                        mediaExpiresAt: saved.expiresAt,
                        savedAt: new Date().toISOString()
                    },
                    ...this.favoriteImages
                ].slice(0, 48);
                this.saveFavoriteImages();
            }

            showToast(exists ? '已收藏过' : '已添加到表情');
        },

        removeFavoriteImage(item) {
            showActionSheet({
                itemList: ['移除表情'],
                success: () => {
                    this.favoriteImages = this.favoriteImages.filter((favorite) => favorite.reference !== item.reference);
                    this.saveFavoriteImages();
                }
            });
        },

        async sendFavoriteImage(item) {
            if (!item?.reference || this.sending || this.speechRestriction) {
                return;
            }

            this.sending = true;
            try {
                if (!await this.ensureMediaLink(item, { force: true })) throw Error('原图片已清理，旧收藏无法恢复，请重新添加');
                await this.sendUploadedMediaMessage({
                    mediaReference: item.reference,
                    fileName: 'favorite-image',
                    contentType: 'image/favorite',
                    fileSize: 0
                }, 2, {
                    favorite: true,
                    ...(await this.readImageDimensions(item.content))
                });
                item.lastUsedAt = new Date().toISOString();
                this.saveFavoriteImages();
            } catch (error) {
                console.error('发送表情失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
            }
        },

        bindPasteFiles() {
            // #ifdef H5
            if (typeof window === 'undefined') {
                return;
            }

            this.pasteHandler = (event) => {
                if (!this.active || this.disposed || (this.embedded && !this.$el.contains(document.activeElement))) {
                    return;
                }

                const html = event.clipboardData?.getData('text/html');
                const copiedImage = readCopiedChatImage(html);
                if (copiedImage) { event.preventDefault(); this.queueClipboardImage(copiedImage); return; }
                const copiedVideo = readVideoClipboard(html, location.origin, this.currentUserId);
                if (copiedVideo) { event.preventDefault(); this.queueVideo(copiedVideo); return; }
                const clipboard = event.clipboardData;
                const files = clipboard?.files?.length ? Array.from(clipboard.files)
                    : Array.from(clipboard?.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean);
                if (!files.length) return;
                event.preventDefault();
                if (files.length === 1 && videoContentType(files[0])) this.queueVideo({ file: files[0] });
                else if (files.every(file => file.type?.startsWith('image/'))) files.forEach(this.queueClipboardImage);
                else this.queueDroppedFiles(files);
            };

            window.addEventListener('paste', this.pasteHandler, { passive: false, capture: true });
            const receive = ({ files, error }) => {
                if (!this.active || this.disposed || !this.$el.contains(document.activeElement)) return;
                if (error) { showToast(error); return; }
                const selected = files.map(value => markRaw(copiedDesktopFile(value)));
                const queued = selected.length === 1 && videoContentType(selected[0])
                    ? this.queueVideo({ file: selected[0] })
                    : this.queueDroppedFiles(selected);
                if (!queued) selected.forEach(file => file.release());
            };
            this.stopNativeFilePaste = window.imDesktop?.onPasteFiles?.(receive)
                || window.imDesktop?.onPasteVideo?.(file => receive({ files: [file] }));
            // #endif
        },

        unbindPasteFiles() {
            // #ifdef H5
            if (typeof window !== 'undefined' && this.pasteHandler) {
                window.removeEventListener('paste', this.pasteHandler, { capture: true });
            }
            // #endif
        },

        queueClipboardImage(file) {
            // #ifdef H5
            if (!file || this.sending || this.speechRestriction || this.disposed) return;
            if (!file.size || file.size > 100 * 1024 * 1024) return showToast('图片不能为空，且不能超过 100 MB');
            if (this.pendingImages.length >= 9) return showToast('一次最多发送 9 张图片');
            this.pendingImages.push({ file, url: URL.createObjectURL(file), uploaded: null });
            this.showEmojiPanel = false;
            this.restoreComposerFocus();
            // #endif
        },

        clearPendingVideo() {
            this.pendingVideo?.file?.release?.();
            this.pendingVideo = null;
        },

        queueVideo(video) {
            if (this.sending || this.speechRestriction || this.disposed) return false;
            if (video.file && (!video.file.size || video.file.size > Number.MAX_SAFE_INTEGER)) {
                showToast('视频文件大小无效');
                return false;
            }
            this.clearPendingVideo();
            this.pendingVideo = video;
            this.showEmojiPanel = false;
            this.restoreComposerFocus();
            return true;
        },

        handleVideoUploadProgress(value) {
            if (this.disposed || value?.conversationId !== this.conversationId || !value.uploadId || !value.senderId) return;
            const key = value.senderId + ':' + value.uploadId;
            if (Number(value.stage) >= 2) {
                this.finishedVideoUploads.add(key);
                if (this.finishedVideoUploads.size > 128) this.finishedVideoUploads.delete(this.finishedVideoUploads.values().next().value);
                this.videoUploads = this.videoUploads.filter(item => item.senderId + ':' + item.uploadId !== key);
                return;
            }
            if (this.finishedVideoUploads.has(key)) return;
            const previous = this.videoUploads.find(item => item.senderId + ':' + item.uploadId === key);
            const entry = { ...value, percent: Math.max(previous?.percent || 0, Math.min(99, Math.max(0, Number(value.percent) || 0))), receivedAt: Date.now() };
            this.videoUploads = [...this.videoUploads.filter(item => item.senderId + ':' + item.uploadId !== key), entry].slice(-32);
            if (!previous && this.followingLatest) this.ensureBottomVisible(true);
        },

        clearVideoUploads() {
            void this.currentVideoJob?.cancel();
            this.videoUploads = [];
        },

        async uploadVideo(video) {
            if (video.reference) return this.sendUploadedMediaMessage({ mediaReference: video.reference, fileName: 'video', contentType: video.contentType }, 5, { duration: video.duration });
            const file = video.file;
            if (!file?.size || !Number.isSafeInteger(file.size)) throw Error('视频文件大小无效');
            const conversationId = this.conversationId;
            const duration = video.duration ?? (file instanceof Blob ? await readVideoDuration(file) : 0);
            if (this.disposed || !this.active || conversationId !== this.conversationId) throw Error('上传已取消');
            const user = getUserInfo();
            const job = createVideoUploadJob({ conversationId, totalBytes: file.size, duration,
                report: value => signalr.reportUploadProgress(value),
                update: value => this.handleVideoUploadProgress({ ...value, senderId: this.currentUserId, senderName: user?.nickname || user?.username, senderAvatar: user?.avatar }) });
            this.currentVideoJob = markRaw(job);
            try {
                await job.start();
                const uploaded = await messageApi.uploadMediaFile(file, { contentType: videoContentType(file), signal: job.signal, onProgress: job.progress });
                if (job.signal.aborted || this.disposed || !this.active || conversationId !== this.conversationId) throw Error('上传已取消');
                const result = await this.sendUploadedMediaMessage(uploaded, 5, { duration, uploadId: job.uploadId });
                await job.finish(4);
                return result;
            } catch (error) { await job.finish(job.signal.aborted ? 3 : 2); throw error; }
            finally { if (this.currentVideoJob === job) this.currentVideoJob = null; }
        },
        removePendingImage(image) {
            // #ifdef H5
            URL.revokeObjectURL(image.url);
            this.pendingImages = this.pendingImages.filter(item => item !== image);
            // #endif
        },

        async loadConversationDetail() {
            clearTimeout(this.detailRefreshTimer);
            this.detailRefreshTimer = null;
            clearTimeout(this.restrictionRefreshTimer);
            const epoch = this.historyEpoch;
            const requestVersion = ++this.detailRequestVersion;
            try {
                const detail = await conversationApi.getDetail(this.conversationId);
                if (this.disposed || this.chatUnavailable || epoch !== this.historyEpoch || requestVersion !== this.detailRequestVersion) return;
                const scrollState = this.captureNativeScrollState();
                const wasAtBottom = scrollState && scrollState.scrollHeight - scrollState.container.clientHeight - scrollState.scrollTop <= 2;
                const becameDissolved = detail.isDissolved && !this.conversation.isDissolved;
                this.conversation = detail;
                const remaining = detail.administrativeRestrictionRemainingMs;
                this.restrictionDeadline = detail.isAdministrativelyRestricted && remaining > 0 ? Date.now() + remaining : 0;
                this.scheduleRestrictionRefresh();
                if (becameDissolved) this.applyGroupDissolution();
                // A fast cached page can precede group metadata. Sender names and
                // restrictions change row/viewport heights; restore before that patch paints.
                if (scrollState && !becameDissolved) {
                    await this.$nextTick();
                    if (this.disposed || epoch !== this.historyEpoch || requestVersion !== this.detailRequestVersion) return;
                    if (!this.initialScrollPending) {
                        if (wasAtBottom && !this.shouldHoldHistoryPosition()) this.forceH5ScrollToBottom();
                        else this.applyNativeScrollState(scrollState);
                    }
                }
                if (!this.isGroupConversation) {
                    await this.preparePrivateContext();
                }
            } catch (error) {
                if (this.disposed || this.isDissolved || epoch !== this.historyEpoch || requestVersion !== this.detailRequestVersion) return;
                if (['会话不存在', '你已不在当前会话中'].includes(error.message)) {
                    this.closeUnavailableChat(error.message);
                } else {
                    console.error('加载会话详情失败', error);
                    this.scheduleRestrictionRefresh(15_000);
                }
            }
        },

        scheduleRestrictionRefresh(minimumDelay = 150) {
            clearTimeout(this.restrictionRefreshTimer);
            if (!this.active || !this.restrictionDeadline || this.disposed || this.chatUnavailable || this.isDissolved) return;
            const wait = Math.max(minimumDelay, this.restrictionDeadline - Date.now());
            this.restrictionRefreshTimer = setTimeout(() => {
                if (Date.now() < this.restrictionDeadline) this.scheduleRestrictionRefresh(minimumDelay);
                else this.loadConversationDetail();
            }, Math.min(wait, 86_400_000));
        },

        async loadHistory(options = {}) {
            const { preservePosition = false } = options;
            if (this.historyLoading || !this.hasMore) {
                return;
            }

            const shouldPreservePosition = preservePosition && this.messages.length > 0;
            let nativeScrollState = null;
            this.historyLoading = true;
            this.historyError = '';
            if (shouldPreservePosition) {
                this.beginHistoryPreserve();
            }
            const anchorMessageId = shouldPreservePosition ? this.messages[0]?.id : '';
            const previousBeforeSequence = this.beforeSequence;
            const conversationId = this.conversationId;
            const epoch = this.historyEpoch;
            const requestVersion = ++this.historyRequestVersion;
            const isCurrent = () => !this.disposed && !this.chatUnavailable && conversationId === this.conversationId &&
                epoch === this.historyEpoch && requestVersion === this.historyRequestVersion;

            try {
                const result = await messageApi.getHistory(conversationId, previousBeforeSequence, 30);
                if (!isCurrent()) return;
                // The reader may keep scrolling or receive new messages while the request is pending.
                // Capture their current visible row immediately before this DOM update.
                nativeScrollState = shouldPreservePosition ? this.captureNativeScrollState() : null;
                const incoming = result?.messages || [];

                if (!incoming.length) {
                    this.hasMore = false;
                    return;
                }

                const deduped = incoming.filter((incomingItem) => !this.messages.some((existing) => existing.id === incomingItem.id));
                const incomingMinSequence = incoming.reduce((min, item) => Math.min(min, Number(item.sequence) || min), Number.MAX_SAFE_INTEGER);
                if (this.unreadHistoryStartSequence === null || previousBeforeSequence === this.unreadHistoryStartSequence) {
                    this.unreadHistoryStartSequence = incomingMinSequence;
                    this.unreadHistoryHasMore = !!result?.hasMore;
                }
                if (!deduped.length && previousBeforeSequence && incomingMinSequence >= previousBeforeSequence) {
                    this.hasMore = false;
                    return;
                }
                if (deduped.length) {
                    deduped.forEach(item => this.historyMessageIds.add(item.id));
                    this.messages = [...deduped, ...this.messages].sort((left, right) => left.sequence - right.sequence);
                }
                this.beforeSequence = Number.isFinite(incomingMinSequence) && incomingMinSequence !== Number.MAX_SAFE_INTEGER
                    ? incomingMinSequence
                    : this.messages[0]?.sequence || null;
                this.hasMore = !!result?.hasMore;

                if (!shouldPreservePosition) {
                    this.ensureBottomVisible(true);
                }
            } catch (error) {
                console.error('加载历史消息失败', error);
                if (!isCurrent()) return;
                this.historyError = error.message || '加载消息失败';
                if (this.messages.length) showToast(this.historyError);
            } finally {
                if (isCurrent()) {
                    if (shouldPreservePosition && !nativeScrollState) nativeScrollState = this.captureNativeScrollState();
                    this.historyLoading = false;
                    if (shouldPreservePosition) {
                        if (this.disposed || this.chatUnavailable) this.finishHistoryPreserve();
                        else if (!this.restoreNativeScrollState(nativeScrollState)) {
                            if (anchorMessageId) this.scrollToMessage(anchorMessageId, { preserveHistoryPosition: true });
                            else this.finishHistoryPreserve();
                        }
                    }
                }
            }
        },

        beginHistoryPreserve() {
            this.followingLatest = false;
            this.historyPreserveActive = true;
            this.historyRestoring = true;
            this.pendingScrollToBottom = false;
            this.scrollPulse += 1;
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
            if (this.disposed || !this.active || !this.hasMore || this.historyLoading || this.loadingMoreLocked || (!this.isDesktopLayout && now - this.lastHistoryLoadAt < 360)) {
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
            const draft = this.draft;
            const content = draft.trim();
            const images = this.pendingImages.slice();
            const video = this.pendingVideo;
            const conversationId = this.conversationId;
            if ((!content && !images.length && !video) || this.mediaSending || this.speechRestriction || this.disposed || !this.active) {
                return;
            }

            if (!images.length && !video) {
                try {
                    this.enqueueComposerText(content, conversationId);
                    this.clearSubmittedDraft();
                    this.newMessageCount = 0;
                    this.ensureBottomVisible(true);
                    this.restoreComposerFocus();
                } catch (error) { showToast(error.message || '发送失败'); }
                return;
            }
            if (this.sending) return;

            this.sending = true;

            try {
                const textEntry = content ? this.enqueueComposerText(content, conversationId) : null;
                this.clearSubmittedDraft();
                if (content) {
                    await this.textOutbox.flush();
                    if (textEntry.deliveryState === 'failed') return;
                }
                for (const image of images) {
                    if (this.disposed || !this.active || conversationId !== this.conversationId) return;
                    image.uploaded ||= await messageApi.uploadMediaFile(image.file);
                    if (this.disposed || !this.active || conversationId !== this.conversationId) return;
                    const dimensions = await this.readImageDimensions(image.url);
                    if (this.disposed || !this.active || conversationId !== this.conversationId) return;
                    await this.sendUploadedMediaMessage(image.uploaded, 2, { pasted: true, ...dimensions });
                    this.removePendingImage(image);
                }
                if (video && !this.disposed && this.active && conversationId === this.conversationId) {
                    await this.uploadVideo(video);
                    if (this.pendingVideo === video) this.clearPendingVideo();
                }
            } catch (error) {
                console.error('发送消息失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
            }
        },

        enqueueComposerText(content, conversationId) {
            this.textOutbox = getMessageOutbox(conversationId);
            return this.textOutbox.enqueue({
                clientMessageId: createClientMessageId(), conversationId, messageType: 1, content,
                replyToMessageId: this.replyingTo?.id, extraData: this.buildMessageExtraData()
            }, getUserInfo(), this.replyingTo);
        },

        clearSubmittedDraft() {
            this.draft = ''; this.replyingTo = null; this.selectedMentions = [];
            this.showMentionPanel = false; this.showEmojiPanel = false;
            // #ifdef H5
            const input = this.$refs.draftInput;
            if (input?.clear) input.clear();
            else if (input) input.value = '';
            // #endif
        },

        retryOutgoingMessage(item) {
            if (this.speechRestriction || this.mediaSending || this.disposed || !this.active) return;
            this.textOutbox?.retry(item.id);
        },

        canMarkRead() {
            if (!this.active || this.disposed) return false;
            // #ifdef H5
            if (document.visibilityState === 'hidden') return false;
            // #endif
            return true;
        },

        resumeReadTracking() {
            if (this.isNearBottom) this.queueMarkAllRead();
        },

        async markAllRead({ consumeInitial = false } = {}) {
            if (!this.canMarkRead() || this.unreadBoundaryLoading || !this.unreadBoundaryReady ||
                (this.initialUnreadPending && !consumeInitial)) return false;
            let messageIds = [];
            const latestDisplayed = this.messages[this.messages.length - 1];
            if (!latestDisplayed) return false;
            messageIds = [latestDisplayed.id];
            try {
                // #ifdef H5
                const host = window.imDesktop;
                if (host?.canReadMessages && (!(await host.canReadMessages()) || !this.canMarkRead())) return false;
                // #endif
                await messageApi.markRead(this.conversationId, messageIds);
                if (this.disposed) return false;
                if (consumeInitial) {
                    const boundary = await this.readUnreadBoundary();
                    if (this.disposed) return false;
                    this.applyUnreadBoundary(boundary, latestDisplayed.sequence);
                    if (this.initialUnreadPending) throw new Error('已读位置尚未更新，请重试');
                } else {
                    this.initialLastReadSequence = Math.max(this.initialLastReadSequence, latestDisplayed?.sequence || 0);
                }
                uni.$emit('conversation-refresh');
                return true;
            } catch (error) {
                console.error('标记已读失败', error);
                if (consumeInitial) showToast(error.message || '标记已读失败，请重试');
                return false;
            }
        },

        queueMarkAllRead() {
            if (!this.canMarkRead() || this.unreadBoundaryLoading || !this.unreadBoundaryReady || this.initialUnreadPending) {
                return;
            }

            if (this.markReadTimer) {
                clearTimeout(this.markReadTimer);
            }

            this.markReadTimer = setTimeout(() => this.markAllRead(), 180);
        },

        handleMessageLongPress(item, kind = 'message') {
            if (kind === 'avatar' && !this.isGroupConversation) return;
            // #ifdef H5
            this.pendingContextPress = `${kind}:${item.id}`;
            // #endif
            // #ifndef H5
            this.openMessageMenu(item, kind, true);
            // #endif
        },

        finishMessageLongPress(event, item, kind = 'message') {
            if (this.pendingContextPress === `${kind}:${item.id}`) {
                this.pendingContextPress = '';
                // Prevent the touch release from dismissing the new menu.
                event.preventDefault?.();
                this.openMessageMenu(item, kind, true);
            }
        },

        handleMessageContextMenu(event, item, kind = 'message') {
            if (kind === 'avatar' && !this.isGroupConversation) return;
            event.preventDefault?.();
            if (!isTouchContext(event) && !this.pendingContextPress) {
                this.openMessageMenu(item, kind, false);
            }
        },

        async openMessageMenu(item, kind, grid) {
            if (item.deliveryState && item.deliveryState !== 'sent') return;
            if (kind === 'message' && item.recalledAt) return;

            const member = this.isGroupConversation && this.groupMembers.find(candidate => candidate.userId === item.senderId);
            const actions = [];
            if (kind === 'avatar') {
                if (member) {
                    actions.push({
                        id: 'mention', label: grid ? '@成员' : `@ ${this.memberDisplayName(member)}`,
                        icon: grid ? 'at-sign' : null, disabled: !!this.speechRestriction
                    });
                }
                actions.push({ id: 'profile', label: '查看资料', icon: 'person' });
            } else {
                let canCopy = [1, 5].includes(Number(item.type));
                // #ifdef H5
                if (Number(item.type) === 2 && item.mediaReference) canCopy = true;
                // #endif
                if (canCopy) actions.push({ id: 'copy', label: '复制', icon: 'copy' });
                actions.push({ id: 'quote', label: '引用', icon: 'quote', disabled: !!this.speechRestriction });
                if ([1, 2, 3, 5].includes(Number(item.type))) actions.push({ id: 'collect', label: '收藏', icon: 'favorites' });
                if (Number(item.type) === 2) actions.push({ id: 'favorite', label: '添加到表情', icon: 'smile' });
                if (member) actions.push({ id: 'mention', label: '@成员', icon: 'at-sign', disabled: !!this.speechRestriction });
                if (item.senderId === this.currentUserId && !this.isRecallExpired(item)) {
                    actions.push({ id: 'recall', label: '撤回', icon: 'undo', danger: true });
                }
            }

            const selector = `#message-${item.id} .${kind === 'avatar' ? 'avatar' : 'bubble'}`;
            const menu = await locateContextMenu(this, selector, actions, {
                grid,
                alignEnd: item.senderId === this.currentUserId,
                bottomInset: grid ? this.composerHeight + this.keyboardHeight : 0
            });
            if (menu && this.active && !this.disposed) this.messageMenu = { ...menu, item, kind };
        },

        closeMessageMenu() {
            this.messageMenu = null;
        },

        async selectMessageAction(action) {
            const context = this.messageMenu;
            this.closeMessageMenu();
            if (!context || (context.kind === 'message' && context.item.recalledAt)) return;
            const { item } = context;
            switch (action) {
                case 'copy': {
                    // #ifdef H5
                    const copyRequest = Symbol();
                    this.latestCopyRequest = copyRequest;
                    if (Number(item.type) === 2) {
                        const conversation = this.conversationId;
                        const inConversation = () => this.latestCopyRequest === copyRequest && this.active && !this.disposed && this.conversationId === conversation;
                        const available = () => inConversation() && this.messages.some(message =>
                            message.id === item.id && !message.recalledAt && !!message.mediaReference);
                        try {
                            await copyChatImage(item.mediaReference, available);
                            if (available()) showToast('已复制');
                        } catch (error) {
                            if (inConversation()) showToast(error.name === 'NotAllowedError' ? '请允许浏览器复制图片后重试' : error.message || '复制失败，请重试');
                        }
                        break;
                    }
                    // #endif
                    if (Number(item.type) === 5) {
                        try { await copyVideoReference(item, location.origin, this.currentUserId, this.getMessageExtra(item).duration); showToast('已复制'); }
                        catch (error) { showToast(error.message || '复制失败'); }
                    } else uni.setClipboardData({ data: item.content });
                    break;
                }
                case 'quote':
                    if (!this.sending && !this.speechRestriction) {
                        this.replyingTo = item;
                        this.showEmojiPanel = false;
                        this.scheduleLayoutMeasure();
                        this.restoreComposerFocus();
                    }
                    break;
                case 'favorite':
                    this.addFavoriteImage(item);
                    break;
                case 'collect':
                    this.addFavoriteMessage(item);
                    break;
                case 'mention': {
                    const member = this.groupMembers.find(candidate => candidate.userId === item.senderId);
                    if (member && !this.speechRestriction) this.insertMention(member);
                    break;
                }
                case 'profile':
                    this.openMessageSenderDetail(item);
                    break;
                case 'recall':
                    try {
                        await messageApi.recall(item.id);
                    } catch (error) {
                        showToast(error.message || '撤回失败');
                    }
                    break;
            }
        },

        clearReply() {
            this.replyingTo = null;
            this.scheduleLayoutMeasure(this.isNearBottom);
        },

        messagePreview(item) {
            if (item.recalledAt) {
                return translateUi('原消息已撤回');
            }
            const mediaLabels = { 2: '[图片]', 3: '[文件]', 4: '[语音]', 5: '[视频]' };
            return mediaLabels[item.type] || item.content || translateUi('消息');
        },

        quotePreview(item) {
            if (!item || item.recalledAt) {
                return item ? translateUi('原消息已撤回') : translateUi('原消息不可用');
            }
            return `${item.senderName || translateUi('未知用户')}：${this.messagePreview(item)}`;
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
                showModal({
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
            const uploadId = this.getMessageExtra(payload).uploadId;
            if (uploadId) this.handleVideoUploadProgress({ uploadId, senderId: payload.senderId, conversationId: payload.conversationId, stage: 4 });

            const isOwnMessage = payload.senderId === this.currentUserId;
            if (isOwnMessage) this.textOutbox?.acknowledge(payload);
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

        handleConversationRead(payload) {
            if (payload?.conversationId !== this.conversationId || this.disposed ||
                !Number.isSafeInteger(payload.lastReadSequence) || payload.lastReadSequence < this.initialLastReadSequence) return;
            this.initialLastReadSequence = payload.lastReadSequence;
            if (this.initialUnreadPending) {
                this.aboveUnreadCount = Math.min(this.aboveUnreadCount, Math.max(0, this.initialLastMessageSequence - payload.lastReadSequence));
                this.initialUnreadPending = this.aboveUnreadCount > 0;
            }
            const remaining = this.messages.filter(message => message.sequence > payload.lastReadSequence && message.senderId !== this.currentUserId).length;
            this.newMessageCount = Math.min(this.newMessageCount, remaining);
        },

        handleConversationChanged(payload) {
            if (payload?.conversationId !== this.conversationId || this.chatUnavailable) return;
            if (payload.type === 'MemberRemoved' && payload.userId === this.currentUserId) {
                this.closeUnavailableChat('你已被移出群聊');
                return;
            }
            if (payload.type === 'GroupDissolved') {
                this.conversation = { ...this.conversation, dissolvedByAdministrator: !!payload.dissolvedByAdministrator };
                this.applyGroupDissolution({ isOwner: !payload.dissolvedByAdministrator && payload.creatorId === this.currentUserId });
                return;
            }
            if (!this.detailRefreshTimer) {
                this.detailRefreshTimer = setTimeout(() => this.loadConversationDetail(), 100);
            }
        },

        handleHistoryAccessChanged(payload) {
            if (this.disposed) return;
            this.historyAccessReady = !!payload?.ready;
            if (!payload?.ready) {
                this.clearVideoUploads();
                this.stopVoicePlayback();
                this.historyEpoch++;
                this.historyRequestVersion++;
                this.initialScrollPending = true; this.scrollWithAnimation = false;
                this.followingLatest = true;
                this.pendingScrollToBottom = false; this.scrollPulse++;
                this.messages = []; this.historyMessageIds.clear();
                this.historyLoading = false; this.hasMore = true; this.historyError = payload?.error || '';
                this.beforeSequence = null; this.unreadHistoryStartSequence = null; this.unreadLocating = false;
                this.finishHistoryPreserve();
                this.replyingTo = null; this.newMessageCount = 0; this.aboveUnreadCount = 0;
                this.closeMentionResults(); this.closeMessageMenu(); this.showFavoritesModal = false; this.favoritesRequest++;
                this.favoriteMessages = this.favoriteMessages.map(item => ({ ...item, content: '', reference: null, available: false }));
                this.favoriteImages = this.favoriteImages.map(item => ({ ...item, content: '', available: false }));
                return;
            }
            if (this.historyLoading) return;
            this.beforeSequence = null; this.hasMore = true;
            if (this.conversationId && !this.chatUnavailable) {
                if (this.initialScrollPending) void this.initPage();
                else {
                    void this.loadConversationDetail();
                    void this.loadInitialUnreadBoundary();
                    void this.loadHistory();
                }
            }
        },

        closeUnavailableChat(message) {
            if (this.disposed || this.chatUnavailable) return;
            this.chatUnavailable = true;
            showToast(message);
            this.goBack();
        },

        async applyGroupDissolution({ isOwner = this.isGroupOwner && !(this.conversation.dissolvedByAdministrator || this.initialConversation?.dissolvedByAdministrator) } = {}) {
            this.stopVoicePlayback();
            invalidateLiveConversation(this.conversationId);
            clearTimeout(this.detailRefreshTimer); this.detailRefreshTimer = null;
            clearTimeout(this.restrictionRefreshTimer); this.restrictionDeadline = 0;
            const epoch = ++this.historyEpoch;
            this.conversation = { ...this.conversation, isDissolved: true, members: [], memberCount: 0 };
            this.messages = []; this.historyMessageIds.clear(); this.hasMore = false;
            this.historyLoading = false; this.historyError = ''; this.initialScrollPending = false;
            this.aboveUnreadCount = 0; this.initialUnreadPending = false; this.newMessageCount = 0;
            this.replyingTo = null; this.closeMoreSheet(); this.closeMessageMenu();
            if (isOwner) return;
            try {
                const page = await messageApi.getHistory(this.conversationId, null, 1);
                if (this.disposed || epoch !== this.historyEpoch) return;
                this.messages = page.messages || []; this.isNearBottom = true;
                this.ensureBottomVisible(true); this.queueMarkAllRead();
            } catch (error) { showToast(error.message || '加载解散提示失败'); }
        },

        handleMessageRecalled(payload) {
            if (payload.conversationId !== this.conversationId) {
                return;
            }

            if (payload.messageId === this.voiceMessageId) this.stopVoicePlayback();

            const recalledAt = payload.recalledAt || new Date().toISOString();
            for (const message of this.messages) {
                if (message.id === payload.messageId) {
                    message.recalledAt = recalledAt;
                    message.content = ''; message.mediaReference = null; message.extraData = null;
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
            const epoch = this.historyEpoch;
            try {
                await this.loadConversationDetail();
                if (this.chatUnavailable || this.disposed || epoch !== this.historyEpoch) return;
                const oldestVisible = this.messages[0]?.sequence || Number.MAX_SAFE_INTEGER;
                let before = null;
                // Reconcile every loaded page, including older recalled messages and
                // reply previews missed while this client was disconnected.
                do {
                    const result = await messageApi.getHistory(this.conversationId, before, 30);
                    if (this.disposed || this.chatUnavailable || epoch !== this.historyEpoch) return;
                    const incoming = result?.messages || [];
                    incoming.forEach(item => this.upsertMessage(item));
                    const oldest = incoming[0]?.sequence;
                    if (!result?.hasMore || !oldest || oldest <= oldestVisible || (before && oldest >= before)) break;
                    before = oldest;
                } while (true);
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

            this.viewportHeight = target.clientHeight;
            if (target.scrollHeight - target.clientHeight - target.scrollTop <= 2 && !this.shouldHoldHistoryPosition()) this.followingLatest = true;
            if (!this.initialScrollPending && !this.followingLatest && !this.shouldHoldHistoryPosition() && target.scrollHeight - target.clientHeight - target.scrollTop > 2) {
                this.pendingScrollToBottom = false;
                clearTimeout(this.followScrollTimer);
                this.scrollPulse += 1;
            }

            this.updateScrollMetrics(target.scrollHeight || 0, target.scrollTop || 0);

            if (this.active && !this.initialScrollPending && !this.followingLatest && target.scrollTop <= 80 && !this.historyPulling && !this.shouldHoldHistoryPosition()) {
                this.loadMore();
            }
        },

        handleViewportContentResize() {
            if (this.disposed || !this.active || !this.historyAccessReady || this.chatUnavailable || this.shouldHoldHistoryPosition()) return;
            const container = this.getH5ScrollContainer();
            if (!container || container.clientHeight <= 0) return;
            if (this.initialScrollPending) void this.positionInitialHistory();
            else if (this.followingLatest) this.forceH5ScrollToBottom();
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
            this.reconcileInitialUnreadVisibility();

            if (nearBottom && this.newMessageCount > 0) {
                this.newMessageCount = 0;
                this.queueMarkAllRead();
            }
        },

        handleDraftInput(event) {
            // #ifdef H5
            this.draft = event.target.value;
            // #endif
            this.syncMentionPanel();
            this.syncSelectedMentions();
            if (!this.isDesktopLayout) this.scheduleLayoutMeasure(this.isNearBottom);
        },

        handleComposerEnter(event) {
            const shortcutMatches = desktopSendShortcut.value === 'modifier-enter' ? event.ctrlKey || event.metaKey : !event.ctrlKey && !event.metaKey;
            if (shortcutMatches && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                if (!event.repeat) this.sendMessage();
            }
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

            // #ifdef H5
            if (this.isDesktopLayout) {
                this.chooseDesktopFile();
                return;
            }
            // #endif

            const actions = ['发送图片', '发送视频', this.isRecording ? '停止录音并发送' : '录制语音'];
            // #ifdef H5
            actions.push('发送文件');
            // #endif
            showActionSheet({
                itemList: actions,
                success: ({ tapIndex }) => {
                    if (tapIndex === 0) {
                        this.chooseImageMessage();
                        return;
                    }

                    if (tapIndex === 1) {
                        this.chooseVideoMessage();
                        return;
                    }

                    // #ifdef H5
                    if (tapIndex === 3) {
                        this.chooseDesktopFile();
                        return;
                    }
                    // #endif

                    this.toggleVoiceRecording();
                }
            });
        },

        chooseDesktopFile() {
            // #ifdef H5
            if (this.filePicker || this.sending || this.speechRestriction) return;
            this.showEmojiPanel = false;
            this.showMentionPanel = false;
            const conversationId = this.conversationId;
            const selection = chooseFile({ count: 1,
                success: ({ tempFiles }) => {
                    const file = tempFiles?.[0];
                    if (file && !this.disposed && conversationId === this.conversationId) this.sendFileMessage(file);
                },
                fail: error => { if (!error.errMsg?.includes('cancel')) showToast(error.errMsg || '选择文件失败'); },
                complete: () => { this.filePicker = null; }
            });
            this.filePicker = selection?.pending ? selection : null;
            // #endif
        },

        async sendFileMessage(file) {
            if (!file || this.sending || this.speechRestriction || this.disposed || !this.active) return false;
            if (videoContentType(file)) {
                this.sending = true;
                try { await this.uploadVideo({ file }); return true; }
                catch (error) { showToast(error.message || '视频发送失败'); return false; }
                finally { this.sending = false; }
            }
            const extension = file.name.split('.').pop().toLowerCase();
            const imageTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
            const videoTypes = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm' };
            const imageType = Object.prototype.hasOwnProperty.call(imageTypes, extension) ? imageTypes[extension] : '';
            const videoType = Object.prototype.hasOwnProperty.call(videoTypes, extension) ? videoTypes[extension] : '';
            const contentType = imageType || videoType;
            const messageType = imageType ? 2 : videoType ? 5 : 3;
            if (!file.size || messageType === 2 && file.size > 20 * 1024 * 1024) {
                showToast(file.size ? '图片不能超过 20 MB' : '不能发送空文件');
                return false;
            }
            const conversationId = this.conversationId;
            const isActive = () => !this.disposed && this.active && conversationId === this.conversationId && !this.speechRestriction;
            this.sending = true;
            showLoading({ title: '文件发送中...' });
            let mediaUrl;
            try {
                let dimensions = {};
                // A dropped File can have an empty MIME type. Match the supported extension before upload.
                if (messageType === 2) {
                    file = file.toFile ? await file.toFile() : file;
                    mediaUrl = URL.createObjectURL(file);
                    dimensions = await this.readImageDimensions(mediaUrl);
                }
                if (!isActive()) return false;
                const options = { contentType, isActive, onProgress: (received, total) => {
                    if (isActive()) showLoading(received === total ? { title: '正在校验文件...' } : {
                        title: translateUi('上传中 {n0}%', { n0: Math.floor(received / total * 100) })
                    });
                } };
                const result = messageType === 3 ? await messageApi.uploadFile(file, options) : await messageApi.uploadMediaFile(file, options);
                if (isActive()) {
                    await this.sendUploadedMediaMessage(result, messageType, dimensions);
                    return true;
                }
                return false;
            } catch (error) {
                console.error('文件发送失败', error);
                if (isActive()) showToast(error.message || '文件发送失败，请重试');
                return false;
            } finally {
                if (mediaUrl) URL.revokeObjectURL(mediaUrl);
                this.sending = false;
                uni.hideLoading();
            }
        },

        getFileName(item) {
            return String(this.getMessageExtra(item).fileName || '文件').replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').slice(0, 180);
        },

        formatFileSize,

        async downloadFileMessage(item) {
            if (item.recalledAt || this.downloadingFileId || !item.mediaReference) return;
            this.downloadingFileId = item.id;
            try {
                // #ifdef H5
                const link = await messageApi.renewMedia(item.mediaReference);
                if (this.disposed) return;
                const size = Number(this.getMessageExtra(item).fileSize);
                if (size > 0 && size <= 100 * 1024 * 1024 && window.imDesktop?.chatCache?.saveFile) {
                    if (await saveDesktopCachedFile(item, link.url)) return;
                }
                const download = document.createElement('a');
                download.href = link.url;
                download.download = this.getFileName(item);
                download.hidden = true;
                document.body.appendChild(download);
                download.click();
                download.remove();
                // #endif
                // #ifndef H5
                const filePath = await messageApi.downloadFileToTemp(item.mediaReference);
                if (this.disposed) return;
                uni.openDocument({ filePath, fileType: this.getFileName(item).split('.').pop().toLowerCase(), showMenu: true,
                    fail: () => showToast('文件已下载，当前设备无法预览该格式') });
                // #endif
            } catch (error) {
                showToast(error.message || '文件下载失败，请重试');
            } finally {
                this.downloadingFileId = '';
            }
        },

        chooseImageMessage() {
            const conversationId = this.conversationId;
            this.mediaPicker = chooseImage({
                count: 1,
                sizeType: ['compressed', 'original'],
                sourceType: ['album', 'camera'],
                success: async result => {
                    try {
                        const filePath = result.tempFilePaths?.[0];
                        if (filePath && !this.disposed && conversationId === this.conversationId) await this.sendMediaMessage(filePath, 2);
                    } finally { result.release?.(); }
                },
                fail: error => { if (!error.errMsg?.includes('cancel')) showToast(error.errMsg || '选择图片失败'); }
            });
        },

        chooseVideoMessage() {
            const conversationId = this.conversationId;
            this.mediaPicker = chooseVideo({
                sourceType: ['album', 'camera'],
                compressed: true,
                maxDuration: 60,
                success: async result => {
                    try {
                        // #ifdef H5
                        if (result.tempFiles?.[0] && !this.disposed && conversationId === this.conversationId) {
                            await this.sendFileMessage(result.tempFiles[0]);
                            return;
                        }
                        // #endif
                        if (result.tempFilePath && !this.disposed && conversationId === this.conversationId) await this.sendMediaMessage(result.tempFilePath, 5);
                    } finally { result.release?.(); }
                },
                fail: error => { if (!error.errMsg?.includes('cancel')) showToast(error.errMsg || '选择视频失败'); }
            });
        },

        async sendMediaMessage(filePath, messageType, duration = 0) {
            if (this.speechRestriction) return;
            if (!filePath || this.sending) {
                return;
            }

            this.sending = true;
            showLoading({
                title: messageType === 2 ? '图片发送中...' : messageType === 4 ? '语音发送中...' : '视频发送中...'
            });

            try {
                const dimensions = messageType === 2 ? await this.readImageDimensions(filePath) : {};
                const uploadResult = await messageApi.uploadMedia(filePath);
                await this.sendUploadedMediaMessage(uploadResult, messageType, { duration, ...dimensions });
            } catch (error) {
                console.error('发送媒体消息失败', error);
                showToast(error.message || '发送失败');
            } finally {
                this.sending = false;
                uni.hideLoading();
            }
        },

        async sendSticker(sticker) {
            if (this.sending || this.speechRestriction) return;
            const conversationId = this.conversationId;
            this.sending = true;
            try {
                let uploaded;
                // #ifdef H5
                const response = await fetch(sticker.url);
                if (!response.ok) throw Error('表情加载失败');
                const blob = await response.blob();
                const extension = sticker.url.split('.').pop();
                uploaded = await messageApi.uploadMediaFile(new File([blob], sticker.id + '.' + extension, { type: blob.type }));
                // #endif
                // #ifndef H5
                const temporary = await request.downloadFile(sticker.url);
                uploaded = await messageApi.uploadMedia(temporary);
                // #endif
                if (this.disposed || conversationId !== this.conversationId) return;
                if (uploaded.sha256 && uploaded.sha256 !== sticker.sha256) throw Error('表情加载失败');
                await this.sendUploadedMediaMessage(uploaded, 2, { width: sticker.width, height: sticker.height, stickerId: sticker.id });
                this.showStickerLibrary = false;
            } catch (error) { showToast(error.message || '表情发送失败'); }
            finally { this.sending = false; }
        },

        async sendUploadedMediaMessage(uploadResult, messageType, extra = {}) {
            if (this.speechRestriction) throw new Error(this.speechRestriction);
            const conversationId = this.conversationId;
            const replyToMessageId = this.replyingTo?.id;
            const result = await messageApi.send({
                conversationId,
                messageType,
                content: uploadResult.mediaReference,
                replyToMessageId,
                extraData: JSON.stringify({
                    fileName: uploadResult.fileName,
                    fileSize: uploadResult.fileSize,
                    contentType: uploadResult.contentType,
                    duration: extra.duration || 0,
                    ...extra
                })
            });
            if (this.disposed || conversationId !== this.conversationId) return result;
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
            if (this.sending || this.isRecording || this.isStartingRecording) {
                return;
            }
            this.stopVoicePlayback();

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
            const recordingRevision = ++this.recordingRequestRevision;
            this.isStartingRecording = true;
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (this.disposed || !this.active || recordingRevision !== this.recordingRequestRevision) {
                    stream.getTracks().forEach((track) => track.stop());
                    return;
                }
                const recorder = markRaw(new MediaRecorder(stream));
                const chunks = [];
                this.h5MediaRecorder = recorder;
                this.h5RecordStream = markRaw(stream);
                this.startRecordingTimer();
                this.isRecording = true;
                recorder.ondataavailable = (event) => {
                    if (this.h5MediaRecorder === recorder && event.data?.size) chunks.push(event.data);
                };
                recorder.onstop = () => {
                    stream.getTracks().forEach((track) => track.stop());
                    if (this.h5MediaRecorder !== recorder || this.recordingCanceled || this.disposed || !this.active) return;
                    const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
                    const blob = new Blob(chunks, { type });
                    if (!blob.size) {
                        this.resetRecordingState();
                        showToast('录音失败');
                        return;
                    }
                    const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
                    const file = new File([blob], `voice-${Date.now()}.${extension}`, { type: blob.type });
                    this.finishVoiceFile(file, this.recordingSeconds);
                };
                recorder.onerror = () => {
                    if (this.h5MediaRecorder !== recorder) return;
                    this.resetRecordingState();
                    showToast('录音失败');
                };
                recorder.start();
                return;
            } catch (error) {
                stream?.getTracks().forEach((track) => track.stop());
                if (recordingRevision === this.recordingRequestRevision) {
                    this.resetRecordingState();
                    showToast(error?.name === 'NotAllowedError' ? '请允许浏览器访问麦克风' : '无法使用麦克风');
                }
                return;
            } finally {
                if (recordingRevision === this.recordingRequestRevision) this.isStartingRecording = false;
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
                return translateUi('线上录音需要 HTTPS 环境');
            }

            if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                return translateUi('当前浏览器不支持录音');
            }

            return translateUi('当前环境不支持语音上传');
            // #endif

            return translateUi('当前环境不支持录音');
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
            this.recordingRequestRevision += 1;
            this.isStartingRecording = false;
            this.isRecording = false;
            const recorder = this.h5MediaRecorder;
            this.h5MediaRecorder = null;
            this.h5RecordStream?.getTracks().forEach((track) => track.stop());
            this.h5RecordStream = null;
            if (recorder?.state === 'recording') recorder.stop();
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
            showLoading({ title: '语音发送中...' });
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
            this.inputFocused = true;
            // #ifdef H5
            const textarea = this.$refs.draftInput;
            textarea?.focus({ preventScroll: true });
            this.$nextTick(() => {
                const cursor = this.draft.length;
                textarea?.setSelectionRange(cursor, cursor);
            });
            // #endif
            this.ensureBottomVisible(true);
        },

        jumpToLatest() {
            this.followingLatest = true;
            this.newMessageCount = 0;
            this.ensureBottomVisible(true);
            this.queueMarkAllRead();
        },

        upsertMessage(message) {
            if (this.isDissolved && Number(message.type) !== 99) return;
            const index = this.messages.findIndex((item) => item.id === message.id);
            const recalledAt = message.recalledAt || this.messages[index]?.recalledAt;
            if (recalledAt) message = { ...message, recalledAt, content: '', mediaReference: null, extraData: null };
            if (index >= 0 && this.messages[index].sequence === message.sequence) {
                this.messages.splice(index, 1, {
                    ...this.messages[index],
                    ...message
                });
            } else {
                if (index >= 0) this.messages.splice(index, 1);
                const last = this.messages[this.messages.length - 1];
                if (!last || last.sequence <= message.sequence) this.messages.push(message);
                else {
                    let low = 0, high = this.messages.length;
                    while (low < high) {
                        const middle = (low + high) >>> 1;
                        if (this.messages[middle].sequence < message.sequence) low = middle + 1;
                        else high = middle;
                    }
                    this.messages.splice(low, 0, message);
                }
            }
            this.beforeSequence = this.messages[0]?.sequence || null;
        },

        readImageDimensions(src) {
            return new Promise(resolve => {
                uni.getImageInfo({ src, success: ({ width, height }) => resolve({ width, height }), fail: () => resolve({}) });
            });
        },

        imageDimensions(item) {
            const extra = this.getMessageExtra(item);
            const dimensions = extra.width && extra.height ? extra : this.imageThumbs[item.id] || imageDimensionCache.get(item.id);
            const width = Number(dimensions?.width), height = Number(dimensions?.height);
            return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 && width <= 100000 && height <= 100000
                ? { width, height } : null;
        },

        handleImageLoad(event, item) {
            const detail = event.detail || {};
            const width = Number(detail.width || detail.naturalWidth), height = Number(detail.height || detail.naturalHeight);
            if (!item?.id || !(width > 0 && height > 0) || this.imageDimensions(item)) return;
            // Legacy images have no dimensions. Keep the visible row anchored when their
            // fallback frame changes; new images reserve their final ratio before loading.
            let container, anchor, anchorTop, wasAtBottom;
            // #ifdef H5
            container = this.getH5ScrollContainer();
            if (container) {
                const top = container.getBoundingClientRect().top;
                anchor = [...container.querySelectorAll('.message-row')].find(row => row.getBoundingClientRect().bottom > top);
                anchorTop = anchor?.getBoundingClientRect().top;
                wasAtBottom = container.scrollHeight - container.clientHeight - container.scrollTop <= 2;
            }
            // #endif
            this.imageThumbs[item.id] = { width, height };
            imageDimensionCache.set(item.id, { width, height });
            if (imageDimensionCache.size > 500) imageDimensionCache.delete(imageDimensionCache.keys().next().value);
            // #ifdef H5
            this.$nextTick(() => {
                if (this.disposed || !container?.isConnected) return;
                if ((this.followingLatest || wasAtBottom) && !this.shouldHoldHistoryPosition()) container.scrollTop = container.scrollHeight;
                else if (anchor?.isConnected) container.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
            });
            // #endif
        },

        getImageThumbStyle(item) {
            const dimensions = this.imageDimensions(item) || { width: 240, height: 180 };
            const sticker = !!this.getMessageExtra(item).stickerId;
            const maxWidth = sticker ? (this.isDesktopLayout ? 168 : 300) : this.isDesktopLayout ? 320 : 420;
            const maxHeight = sticker ? (this.isDesktopLayout ? 168 : 300) : this.isDesktopLayout ? 360 : 520;
            const scale = Math.min(maxWidth / dimensions.width, maxHeight / dimensions.height, sticker ? 1 : Infinity);
            const width = dimensions.width * scale, height = dimensions.height * scale;
            if (this.isDesktopLayout) return {
                width: 'min(' + width + 'px, 35vw)', height: 'auto', aspectRatio: dimensions.width + ' / ' + dimensions.height
            };
            return { width: width + 'rpx', height: height + 'rpx' };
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
            this.followingLatest = true;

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
                    // #ifdef H5
                    const textarea = this.$refs.draftInput;
                    if (textarea && !this.isDesktopLayout) {
                        textarea.style.height = '0px';
                        textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
                    }
                    // #endif
                    const query = uni.createSelectorQuery().in(this);
                    query.select('.composer').boundingClientRect();
                    query.select('.message-scroll').boundingClientRect();
                    query.select('.message-stack-wrap').boundingClientRect();
                    query.exec((result) => {
                        if (this.disposed) return;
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
                        if (this.active && this.initialScrollPending && !this.historyLoading && scrollRect?.height > 0) {
                            void this.positionInitialHistory();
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
            this.followingLatest = false;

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
                if (this.disposed || !this.active || scrollPulse !== this.scrollPulse || this.shouldHoldHistoryPosition()) {
                    return;
                }

                const container = this.getH5ScrollContainer();
                if (!container) {
                    return;
                }
                const targetTop = Math.max(container.scrollHeight - container.clientHeight, 0);
                container.scrollTop = targetTop;
                this.reconcileInitialUnreadVisibility();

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

            const viewport = container.getBoundingClientRect();
            const anchor = [...container.querySelectorAll('.message-row, .system-message')].find(row => {
                const bounds = row.getBoundingClientRect();
                return bounds.bottom > viewport.top && bounds.top < viewport.bottom;
            });
            return {
                container, anchor,
                anchorTop: anchor?.getBoundingClientRect().top - viewport.top,
                scrollHeight: container.scrollHeight || 0,
                scrollTop: container.scrollTop || 0
            };
            // #endif

            return null;
        },

        applyNativeScrollState(state) {
            // #ifdef H5
            const container = this.getH5ScrollContainer();
            if (!state || this.disposed || !container?.isConnected || state.container !== container) return;
            if (state.anchor?.isConnected && container.contains(state.anchor)) {
                const currentTop = state.anchor.getBoundingClientRect().top - container.getBoundingClientRect().top;
                container.scrollTop += currentTop - state.anchorTop;
            } else {
                container.scrollTop = Math.max(container.scrollHeight - state.scrollHeight + state.scrollTop, 0);
            }
            // #endif
        },

        restoreNativeScrollState(state) {
            // #ifdef H5
            if (!state) return false;
            this.historyRestoring = true;
            this.$nextTick(() => {
                // Vue's DOM patch is complete, but the browser has not painted this update.
                // Restore once here; delayed writes would override subsequent wheel/touch input.
                this.applyNativeScrollState(state);
                this.finishHistoryPreserve();
            });
            return true;
            // #endif

            return false;
        },

        async openMoreSheet() {
            this.showEmojiPanel = false;
            this.showMentionPanel = false;
            this.inputFocused = false;
            this.detailMemberKeyword = '';
            this.detailMemberExpanded = false;
            const conversationId = this.conversationId;
            this.showMoreSheet = true;
            this.loadConversationPreferences();

            if (!this.isGroupConversation) {
                try {
                    await this.preparePrivateContext();
                } catch (error) {
                    console.error('加载私聊详情失败', error);
                    showToast('好友资料加载失败');
                }
            }

            if (this.disposed || conversationId !== this.conversationId) return;
        },

        closeMoreSheet() {
            this.showMoreSheet = false;
            this.preferencesRequest += 1;
            this.scheduleLayoutMeasure();
        },

        settleDetailLayout() {
            if (this.isDesktopLayout) this.scheduleLayoutMeasure(this.isNearBottom && !this.initialUnreadPending);
        },

        toggleGroupNicknameDisplay() {
            this.showGroupNicknames = !this.showGroupNicknames;
            uni.setStorageSync(`group-nickname-display:${this.currentUserId}:${this.conversationId}`, this.showGroupNicknames);
        },

        async loadConversationPreferences() {
            const request = ++this.preferencesRequest;
            this.preferencesLoading = true;
            this.preferencesError = '';
            const conversationId = this.conversationId;
            try {
                const conversations = await conversationApi.getMine();
                if (this.disposed || request !== this.preferencesRequest || conversationId !== this.conversationId) return;
                const item = conversations.find(conversation => conversation.id === conversationId);
                if (!item) throw new Error('无法读取会话设置');
                this.conversationPreferences = { isMuted: !!item.isMuted, isPinned: !!item.isPinned };
            } catch (error) {
                if (request === this.preferencesRequest) this.preferencesError = error.message || '加载会话设置失败';
            } finally {
                if (request === this.preferencesRequest) this.preferencesLoading = false;
            }
        },

        async toggleConversationPreference(kind) {
            if (this.preferencePending || this.preferencesLoading || this.preferencesError) return;
            const field = kind === 'mute' ? 'isMuted' : 'isPinned';
            const value = !this.conversationPreferences[field];
            const conversationId = this.conversationId;
            this.preferencePending = true;
            try {
                if (kind === 'mute') await conversationApi.setMute(conversationId, value);
                else await conversationApi.setPin(conversationId, value);
                if (this.disposed || conversationId !== this.conversationId) return;
                this.conversationPreferences[field] = value;
                uni.$emit('conversation-refresh');
            } catch (error) {
                showToast(error.message || '保存会话设置失败');
            } finally {
                this.preferencePending = false;
            }
        },

        async preparePrivateContext() {
            if (this.isGroupConversation) {
                return;
            }

            const conversationId = this.conversationId;
            if (!this.contactsCache.length) {
                const contacts = await contactApi.getMine();
                if (this.disposed || conversationId !== this.conversationId) return;
                this.contactsCache = contacts;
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
            if (this.groupActionPending) return;
            showModal({
                title: this.isGroupOwner ? '解散群聊' : '退出群聊',
                content: this.isGroupOwner ? '解散后群成员将无法继续访问该群聊，确定继续吗？' : '退出后将不再接收该群的消息，确定退出吗？',
                success: async ({ confirm }) => {
                    if (!confirm) {
                        return;
                    }

                    if (this.groupActionPending) return;
                    this.groupActionPending = true;
                    try {
                        if (this.isGroupOwner) {
                            const result = await conversationApi.remove(this.conversationId, true);
                            await this.applyGroupDissolution({ isOwner: true });
                            showToast(result.message || '群聊已解散', 'success');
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
                    } finally {
                        this.groupActionPending = false;
                    }
                }
            });
        },

        expandDetailMembers() {
            this.detailMemberExpanded = !this.detailMemberExpanded;
        },

        async openAddMemberSheet() {
            if (!this.isGroupConversation && !this.privateChatUser.userId) {
                showToast('正在加载会话资料，请稍后重试');
                return;
            }
            this.selectedAddMemberIds = this.isGroupConversation || this.isSelfConversation ? [] : [this.privateChatUser.userId].filter(id => typeof id === 'string' && id && id !== this.currentUserId);
            this.addMemberKeyword = '';
            this.addedMemberIds = [];
            this.showAddMemberSheet = true;
            if (!this.contactsCache.length) await this.loadInviteContacts();
        },

        async loadInviteContacts() {
            if (this.inviteContactsLoading) return;
            const request = ++this.inviteContactsRevision;
            this.inviteContactsLoading = true;
            this.inviteContactsError = '';
            try {
                const contacts = await contactApi.getMine();
                if (this.disposed || request !== this.inviteContactsRevision) return;
                this.contactsCache = contacts || [];
            } catch (error) {
                if (!this.disposed && request === this.inviteContactsRevision) this.inviteContactsError = error.message || '加载好友失败';
            } finally {
                if (request === this.inviteContactsRevision) this.inviteContactsLoading = false;
            }
        },

        closeAddMemberSheet() {
            if (this.addingMembers) return;
            this.showAddMemberSheet = false;
            this.inviteContactsRevision += 1;
            this.inviteContactsLoading = false;
            this.inviteContactsError = '';
            this.selectedAddMemberIds = [];
            this.addMemberKeyword = '';
        },

        toggleAddMember(contact) {
            if (this.addingMembers) return;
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

        confirmDesktopInvite(ids) {
            if (this.addingMembers) return;
            this.selectedAddMemberIds = [...ids];
            this.submitAddMembers();
        },

        async submitAddMembers() {
            const selectedIds = [...new Set(this.selectedAddMemberIds.filter(id => typeof id === 'string' && id && id !== this.currentUserId))];
            if (selectedIds.length < this.addMemberMinimum || this.addingMembers || this.inviteContactsLoading || this.inviteContactsError) {
                return;
            }

            this.addingMembers = true;

            try {
                if (!this.isGroupConversation) {
                    const created = await conversationApi.createGroup({ title: `${this.privateDisplayName}的群聊`, initialMembers: selectedIds });
                    this.addingMembers = false;
                    this.closeAddMemberSheet();
                    this.closeMoreSheet();
                    uni.$emit('conversation-refresh');
                    uni.navigateTo({ url: `/pages/chat/chat?id=${created.id}&title=${encodeURIComponent(created.title || '群聊')}` });
                    return;
                }
                for (const userId of selectedIds) {
                    if (this.addedMemberIds.includes(userId)) continue;
                    await conversationApi.addMember(this.conversationId, userId);
                    this.addedMemberIds.push(userId);
                }

                await this.loadConversationDetail();
                this.addingMembers = false;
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

        openMemberAction(member, event) {
            if (this.isDesktopLayout) {
                this.openMemberDetail(member, event);
                return;
            }
            this.openMemberManagement(member);
        },

        openDesktopMemberMenu(member) {
            if (this.isDesktopLayout) this.openMemberManagement(member);
        },

        openMemberManagement(member) {
            if (!this.isGroupOwner || member.userId === this.currentUserId) {
                this.openMemberDetail(member);
                return;
            }

            showActionSheet({
                itemList: ['查看资料', member.isSpeechRestricted ? '解除禁言' : '禁言', '移出群聊'],
                success: ({ tapIndex }) => {
                    if (tapIndex === 0) this.openMemberDetail(member);
                    if (tapIndex === 1) {
                        this.runGroupAction(() => conversationApi.restrictSpeech(
                            this.conversationId, !member.isSpeechRestricted, member.userId));
                    }
                    if (tapIndex === 2) {
                        showModal({
                            title: '移出群聊',
                            content: `确定将 ${this.memberDisplayName(member)} 移出群聊？`,
                            confirmText: '移出',
                            success: ({ confirm }) => {
                                if (confirm) this.runGroupAction(() => conversationApi.removeMember(this.conversationId, member.userId));
                            }
                        });
                    }
                }
            });
        },

        changeGroupSpeech() {
            this.runGroupAction(() => conversationApi.restrictSpeech(this.conversationId, !this.conversation.isGroupMuted));
        },

        async runGroupAction(update) {
            if (!this.isGroupOwner || this.groupActionPending) return;
            this.groupActionPending = true;
            try {
                const result = await update();
                await this.loadConversationDetail();
                showToast(result?.message || '已保存', 'success');
            } catch (error) {
                showToast(error.message || '操作失败');
            } finally {
                this.groupActionPending = false;
            }
        },

        editGroupField(field) {
            const isTitle = field === 'title';
            const label = isTitle ? '群聊名称' : '群公告';
            const value = this.conversation[field] || '';
            if (!this.isGroupOwner) {
                if (!isTitle) showModal({ title: label, content: value || '未设置群公告', showCancel: false });
                return;
            }
            showModal({
                title: label,
                editable: true,
                content: value,
                placeholderText: isTitle ? '输入群聊名称' : '输入群公告',
                success: ({ confirm, content }) => {
                    if (!confirm) return;
                    const next = (content || '').trim();
                    if ((isTitle && !next) || next.length > (isTitle ? 200 : 500)) {
                        showToast(isTitle ? '群聊名称需为 1 至 200 个字符' : '群公告最多 500 个字符');
                        return;
                    }
                    this.runGroupAction(() => conversationApi.update(this.conversationId, { [field]: next }));
                }
            });
        },

        openChatSearch() {
            showModal({
                title: '查找聊天内容',
                editable: true,
                placeholderText: '输入关键词',
                success: ({ confirm, content }) => {
                    const keyword = (content || '').trim();
                    if (!confirm || !keyword) return;
                    this.closeMoreSheet();
                    this.searchChatMessages(keyword);
                }
            });
        },

        openMessageSenderDetail(item) {
            if (this.messageMenu) return;
            if (this.isDesktopLayout) {
                const member = (this.conversation.members || []).find(user => user.userId === item.senderId);
                this.openAvatarProfile({ userId: item.senderId, username: member?.username || '', nickname: member?.nickname || item.senderName, avatar: item.senderAvatar || member?.avatar }, `#message-${item.id} .avatar`);
                return;
            }
            this.openUserDetailPayload({
                id: item.senderId,
                userId: item.senderId,
                nickname: item.senderName,
                username: item.senderName,
                avatar: item.senderAvatar
            });
        },

        openMemberDetail(member) {
            if (this.isDesktopLayout) {
                this.openAvatarProfile(member, this.isGroupConversation ? `#detail-member-${member.userId} .member-avatar` : '.private-avatar');
                return;
            }
            this.openUserDetailPayload(member);
        },

        openAvatarProfile(user, selector) {
            // #ifdef H5
            const avatar = this.$el.querySelector(selector);
            const rect = avatar?.getBoundingClientRect();
            if (!rect || !rect.width || !rect.height) return;
            this.profilePopover = {
                userId: user.userId || user.id,
                user,
                groupId: this.isGroupConversation ? this.conversationId : '',
                anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
            };
            // #endif
        },

        handleProfileOpenChat(payload) {
            this.profilePopover = null;
            this.closeMoreSheet();
            const conversation = payload;
            if (!conversation?.id) return;
            if (this.embedded) {
                this.$emit('open-chat', payload);
            } else {
                uni.redirectTo({ url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(payload.title || conversation.title || '聊天')}` });
            }
        },

        handleProfileOpenMoments(userId) {
            this.profilePopover = null;
            this.closeMoreSheet();
            if (typeof userId === 'string' && userId) uni.navigateTo({ url: `/pages/moments/moments?userId=${encodeURIComponent(userId)}` });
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
            return member.nicknameInGroup || member.nickname || member.username || translateUi('成员');
        },

        displayContactName(contact) {
            return contact.alias || contact.nickname || contact.username || translateUi('好友');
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
                const extra = JSON.parse(item.extraData);
                return extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {};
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
            let linkOffset = 0;
            const linkRanges = splitMessageLinks(content).flatMap(part => {
                const start = linkOffset; linkOffset += part.text.length;
                return part.href ? [{ start, end: linkOffset }] : [];
            });
            const pattern = this.mentionPattern(names);
            let match;

            while ((match = pattern.exec(content)) !== null) {
                if (linkRanges.some(link => match.index >= link.start && match.index < link.end)) continue;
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

        openMentionMessages(part) {
            this.searchChatMessages(part.text || `@${part.displayName}`);
        },

        async searchChatMessages(keyword) {
            const conversationId = this.conversationId;
            const request = ++this.messageSearchRequest;
            this.mentionResultVisible = true;
            this.mentionResultLoading = true;
            this.mentionResultTitle = `${keyword} 的相关消息`;
            this.mentionResults = [];

            try {
                const results = await messageApi.search(conversationId, keyword);
                if (this.disposed || conversationId !== this.conversationId || request !== this.messageSearchRequest) return;
                this.mentionResults = results;
            } catch (error) {
                if (this.disposed || request !== this.messageSearchRequest) return;
                console.error('查找聊天消息失败', error);
                showToast(error.message || '查找失败');
            } finally {
                if (request === this.messageSearchRequest) this.mentionResultLoading = false;
            }
        },

        closeMentionResults() {
            this.messageSearchRequest += 1;
            this.mentionResultVisible = false;
            this.mentionResultLoading = false;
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
            if (this.isDesktopLayout) {
                this.pendingScrollToBottom = false;
                clearTimeout(this.followScrollTimer);
                this.scrollPulse += 1;
            }
            this.showEmojiPanel = !this.showEmojiPanel;
            if (this.showEmojiPanel) {
                void preloadEmojiAssets();
                this.emojiTab = 'emoji';
                this.showMentionPanel = false;
                this.inputFocused = false;
                this.favoriteImages.slice(0, 12).forEach(item => this.ensureMediaLink(item));
                // #ifdef H5
                if (this.isDesktopLayout) {
                    const anchor = this.$el.querySelector('.emoji-btn')?.getBoundingClientRect();
                    if (anchor) this.emojiPopoverStyle = {
                        left: `${Math.max(12, Math.min(window.innerWidth - 478, anchor.left - 210))}px`,
                        bottom: `${Math.max(12, window.innerHeight - anchor.top + 8)}px`
                    };
                }
                // #endif
            }
        },

        insertEmoji(emoji) {
            const editor = this.isDesktopLayout && this.$refs.draftInput;
            if (editor?.insertText) editor.insertText(emoji);
            else this.draft += emoji;
            this.recentEmojis = [emoji, ...this.recentEmojis.filter(value => value !== emoji)].slice(0, 10);
            uni.setStorageSync('recentEmojis:' + this.currentUserId, JSON.stringify(this.recentEmojis));
            // #ifdef H5
            if (this.isDesktopLayout) {
                this.showEmojiPanel = false;
                this.inputFocused = true;
                this.pendingScrollToBottom = false;
                clearTimeout(this.followScrollTimer);
                this.scrollPulse += 1;
                this.$nextTick(() => {
                    const textarea = this.$refs.draftInput;
                    textarea?.focus({ preventScroll: true });
                    if (!editor?.insertText) {
                        const cursor = this.draft.length;
                        textarea?.setSelectionRange(cursor, cursor);
                    }
                });
            }
            // #endif
            this.syncMentionPanel();
            // Desktop composer height is fixed; inserting text must not move history.
            this.scheduleLayoutMeasure(!this.isDesktopLayout && this.isNearBottom);
        },

        formatMessageContent(item) {
            if (!item.recalledAt) {
                return item.content;
            }

            return item.senderId === this.currentUserId ? translateUi('你撤回了一条消息') : translateUi('对方撤回了一条消息');
        },

        isMediaMessage(item) {
            return [2, 3, 4, 5].includes(Number(item.type));
        },

        isMissingMedia(item) {
            // #ifdef H5
            if (Number(item.type) === 5 && item.mediaReference) return false;
            // #endif
            return this.isMediaMessage(item) && !item.content;
        },

        getMessageExtra(item) {
            if (!item?.extraData) {
                return {};
            }
            if (typeof item.extraData === 'object') return item.extraData;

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

        async ensureMediaLink(item, { force = false, minimumValidityMs = 5000 } = {}) {
            const reference = item.mediaReference || item.reference;
            if (!reference || item.recalledAt) return false;
            if (!force && item.content && Date.parse(item.mediaExpiresAt) > Date.now() + minimumValidityMs) return true;
            if (!item.pendingMediaLink) {
                const favorite = this.favoriteImages.includes(item);
                const renew = favorite ? (item.independent ? messageApi.renewFavoriteImage(reference) : messageApi.saveFavoriteImage(reference)) : messageApi.renewMedia(reference);
                item.pendingMediaLink = renew.then(({ url, expiresAt, reference: savedReference }) => {
                    if (this.disposed) return false;
                    if (favorite && savedReference) { item.reference = savedReference; item.independent = true; this.saveFavoriteImages(); }
                    item.content = url;
                    item.mediaExpiresAt = expiresAt;
                    return !!url;
                }).catch(error => {
                    if (!this.disposed && favorite && [404, 410].includes(error.statusCode)) {
                        // Only a definitive server response removes dead entries; timeouts remain retryable.
                        this.favoriteImages = this.favoriteImages.filter(candidate => candidate !== item);
                        this.saveFavoriteImages();
                    }
                    return false;
                }).finally(() => {
                    item.pendingMediaLink = null;
                });
            }
            return item.pendingMediaLink;
        },

        videoPosterUrl,

        async openNativeVideo(item) {
            const conversation = this.conversationId;
            if (item.mediaReference && !await this.ensureMediaLink(item)) return;
            if (this.active && !this.disposed && !item.recalledAt && this.conversationId === conversation) {
                this.nativeVideoId = item.id;
            }
        },

        async resolveVideoPoster(item) {
            if (!this.active || this.disposed || item.recalledAt) return '';
            if (item.mediaReference && !await this.ensureMediaLink(item, { minimumValidityMs: 15000 })) return '';
            return this.active && !this.disposed && !item.recalledAt ? videoPosterUrl(item.content) : '';
        },

        async resolveVideoSource(item, force, signal) {
            if (!this.active || this.disposed || item.recalledAt) return null;
            if (desktopVideoSupported()) {
                return prepareDesktopVideo(item, async () => {
                    if (item.recalledAt) return null;
                    if (!item.mediaReference || (!force && item.content && Date.parse(item.mediaExpiresAt) > Date.now() + 60000)) return item.content;
                    return (await messageApi.renewMedia(item.mediaReference)).url;
                });
            }
            if (item.mediaReference && !await this.ensureMediaLink(item, { force, minimumValidityMs: 60000 })) return null;
            if (!this.active || this.disposed || item.recalledAt || signal.aborted || !item.content) return null;
            return { url: item.content };
        },

        stopVoicePlayback() {
            this.voicePlaybackRevision += 1;
            this.voiceMessageId = '';
            this.playingVoiceMessageId = '';
            this.releaseVoiceAudio();
        },

        releaseVoiceAudio() {
            clearTimeout(this.voicePlaybackTimer);
            this.voicePlaybackTimer = null;
            const audio = this.voiceAudio;
            this.voiceAudio = null;
            if (!audio) return;
            // #ifdef H5
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            // #endif
            // #ifndef H5
            audio.stop();
            audio.destroy();
            // #endif
        },

        async playVoiceMessage(item) {
            if (this.messageMenu || this.disposed || !this.active || this.chatUnavailable || item.recalledAt) return;
            if (this.voiceMessageId === item.id) { this.stopVoicePlayback(); return; }
            this.stopVoicePlayback();
            const revision = this.voicePlaybackRevision, conversationId = this.conversationId;
            this.voiceMessageId = item.id;
            const valid = () => revision === this.voicePlaybackRevision && !this.disposed && this.active &&
                conversationId === this.conversationId && !item.recalledAt;
            let recovered = false;
            const attempt = async (force = false) => {
                try {
                    // Keep a cached source on the original click stack. Renew before a 60s clip can outlive its ticket.
                    const cached = !force && item.content && Date.parse(item.mediaExpiresAt) > Date.now() + 65000;
                    const ready = cached || await this.ensureMediaLink(item, { force, minimumValidityMs: 65000 });
                    if (!valid()) return;
                    if (!ready) { this.stopVoicePlayback(); showToast('语音暂不可用'); return; }
                    // H5 uses actual "playing" events and the play promise, so buffering or rejected autoplay never fakes animation.
                    // #ifdef H5
                    const audio = markRaw(new Audio());
                    // #endif
                    // #ifndef H5
                    const audio = markRaw(uni.createInnerAudioContext());
                    // #endif
                    this.voiceAudio = audio;
                    const current = () => valid() && this.voiceAudio === audio;
                    const playing = () => {
                        if (!current()) return;
                        clearTimeout(this.voicePlaybackTimer);
                        this.voicePlaybackTimer = null;
                        this.playingVoiceMessageId = item.id;
                    };
                    const watchLoading = () => {
                        clearTimeout(this.voicePlaybackTimer);
                        this.voicePlaybackTimer = setTimeout(() => { void failed({ name: 'TimeoutError' }); }, 10000);
                    };
                    const waiting = () => { if (current()) { this.playingVoiceMessageId = ''; watchLoading(); } };
                    const finished = () => { if (current()) this.stopVoicePlayback(); };
                    const failed = async (error) => {
                        if (!current()) return;
                        // Invalidate this audio before resetting it: both the error event and play rejection may arrive.
                        this.releaseVoiceAudio();
                        this.playingVoiceMessageId = '';
                        if (!recovered && error?.name !== 'NotAllowedError') {
                            recovered = true;
                            return attempt(true);
                        }
                        this.stopVoicePlayback();
                        showToast(error?.name === 'NotAllowedError' ? '请再次点击播放语音' : error?.name === 'TimeoutError' ? '语音加载超时，请重试' : '语音播放失败');
                    };
                    watchLoading();
                    // #ifdef H5
                    audio.addEventListener('playing', playing);
                    audio.addEventListener('waiting', waiting);
                    audio.addEventListener('pause', finished);
                    audio.addEventListener('ended', finished);
                    audio.addEventListener('error', failed);
                    audio.src = item.content;
                    await audio.play().catch(failed);
                    // #endif
                    // #ifndef H5
                    audio.onPlay(playing);
                    audio.onWaiting(waiting);
                    audio.onCanplay(() => { if (!audio.paused) playing(); });
                    audio.onPause(finished);
                    audio.onStop(finished);
                    audio.onEnded(finished);
                    audio.onError(failed);
                    audio.src = item.content;
                    audio.play();
                    // #endif
                } catch (error) {
                    if (valid()) {
                        this.stopVoicePlayback();
                        showToast('语音播放失败');
                    }
                }
            };
            await attempt();
        },

        async previewImageMessage(item) {
            if (this.messageMenu) return;
            if (!await this.ensureMediaLink(item)) {
                showToast('图片暂不可用');
                return;
            }
            const imageUrls = this.messages
                .filter((message) => Number(message.type) === 2 && !message.recalledAt)
                .filter((message) => Date.parse(message.mediaExpiresAt) > Date.now())
                .map((message) => message.content)
                .filter(Boolean);

            if (!imageUrls.includes(item.content)) imageUrls.push(item.content);

            // #ifdef H5
            if (this.isDesktopLayout && window.imDesktop?.previewImages) {
                try { await window.imDesktop.previewImages({ current: item.content, urls: imageUrls }); }
                catch (error) { showToast(error.message || '图片预览失败，请重试'); }
                return;
            }
            // #endif
            uni.previewImage({
                current: item.content,
                urls: imageUrls
            });
            // #ifdef H5
            if (this.isDesktopLayout) this.$nextTick(() => requestAnimationFrame(() => {
                const close = document.querySelector('#u-a-p > div > div:last-child');
                if (!close) return;
                close.setAttribute('role', 'button'); close.setAttribute('aria-label', '关闭图片'); close.tabIndex = 0;
                close.addEventListener('keydown', event => {
                    if (['Escape', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); uni.closePreviewImage(); }
                });
                close.focus({ preventScroll: true });
            }));
            // #endif
        },

        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        },

        showTimestamp(message, index) {
            return index === 0 || getTimeValue(message.createdAt) - getTimeValue(this.displayedMessages[index - 1].createdAt) >= 5 * 60 * 1000;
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
            this.stopVoicePlayback();
            this.$emit('close');
        }
    }
};
</script>

<style lang="scss" scoped src="./chat-panel.scss"></style>
