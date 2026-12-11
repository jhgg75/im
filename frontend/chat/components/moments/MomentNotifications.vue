<template>
    <view class="notification-float" role="dialog" :aria-label="$ui('朋友圈互动消息')" @tap.stop>
        <view class="notification-float-head">
            <text>{{ $ui('全部互动消息') }}</text>
            <view class="notification-head-actions">
                <button class="notification-icon-button" :aria-label="$ui('互动消息菜单')" :aria-expanded="menuOpen" @tap="menuOpen = !menuOpen"><view class="notification-icon icon-more" aria-hidden="true"></view></button>
                <button class="notification-icon-button" :aria-label="$ui('关闭互动消息')" @tap="$emit('close')"><view class="notification-icon icon-close" aria-hidden="true"></view></button>
            </view>
            <view v-if="menuOpen" class="notification-menu">
                <button :disabled="loading" @tap="refresh"><view class="notification-icon icon-refresh" aria-hidden="true"></view><text>{{ $ui('刷新互动消息') }}</text></button>
                <button :disabled="markingRead || !unreadCount" @tap="markRead"><view class="notification-icon icon-check" aria-hidden="true"></view><text>{{ markingRead ? $ui('更新中...') : $ui('全部标为已读') }}</text></button>
            </view>
        </view>
        <scroll-view class="notification-float-list" scroll-y>
            <LoadingSkeleton v-if="loading && !items.length" :label="$ui('正在加载朋友圈互动')" :rows="4" />
            <view v-else-if="error" class="notification-float-state"><text>{{ $ui(error) }}</text><button class="notification-retry" @tap="$emit('refresh')">{{ $ui('重新加载') }}</button></view>
            <view v-else-if="!items.length" class="notification-float-state">{{ $ui('暂无互动消息') }}</view>
            <button v-for="item in items" :key="item.id" class="notification-event" :class="{ unread: !item.isRead, locating: locatingId === item.id }" :disabled="!!locatingId" @tap="$emit('select', item)">
                <view class="notification-event-avatar"><image v-if="item.actorAvatar" :src="item.actorAvatar" mode="aspectFill" /><text v-else>{{ avatarText(item) }}</text></view>
                <view class="notification-event-main">
                    <text class="notification-event-name">{{ item.actorNickname || item.actorUsername }}</text>
                    <view class="notification-event-summary">
                        <view v-if="Number(item.type) === 1" class="notification-icon icon-heart" aria-hidden="true"></view>
                        <EmojiText :text="notificationSummary(item)" />
                    </view>
                    <EmojiText v-if="Number(item.type) === 3 && item.replyToContent" class="notification-reply-context" :text="item.replyToContent" />
                    <text class="notification-event-time">{{ locatingId === item.id ? $ui('正在定位动态...') : formatTime(item.createdAt) }}</text>
                </view>
                <view class="notification-moment-preview">
                    <image v-if="item.momentThumbnail && !failedThumbnails[item.momentThumbnail]" :src="item.momentThumbnail" mode="aspectFill" @error="failedThumbnails[item.momentThumbnail] = true" />
                    <EmojiText v-else :text="item.momentPreview || $ui('朋友圈动态')" />
                </view>
                <view v-if="!item.isRead" class="notification-unread-dot" :aria-label="$ui('未读')"></view>
            </button>
            <view v-if="items.length && !error" class="notification-pagination">
                <LoadingSkeleton v-if="loadingMore" variant="inline" :rows="1" :label="$ui('正在加载更多互动')" />
                <button v-else-if="moreError" :disabled="loading" @tap="$emit('load-more')">{{ $ui('{n0}，点击重试', { n0: (moreError) }) }}</button>
                <button v-else-if="hasMore" :disabled="loading" @tap="$emit('load-more')">{{ $ui('加载更多') }}</button>
                <text v-else>{{ $ui('已显示全部互动消息') }}</text>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import EmojiText from '@/components/EmojiText.vue';
export default {
    components: { EmojiText },
    props: {
        items: { type: Array, default: () => [] },
        loading: { type: Boolean, default: false },
        error: { type: String, default: '' },
        hasMore: { type: Boolean, default: false },
        loadingMore: { type: Boolean, default: false },
        moreError: { type: String, default: '' },
        unreadCount: { type: Number, default: 0 },
        locatingId: { type: String, default: '' },
        markingRead: { type: Boolean, default: false },
        formatTime: { type: Function, required: true }
    },
    emits: ['close', 'refresh', 'load-more', 'mark-read', 'select'],
    data() {
        return { menuOpen: false, failedThumbnails: {} };
    },
    methods: {
        avatarText(item) {
            return avatarInitial(item.actorNickname || item.actorUsername).toUpperCase();
        },
        notificationSummary(item) {
            if (Number(item.type) === 1) return translateUi('赞了这条动态');
            if (Number(item.type) === 3) return translateUi('回复你：{n0}', { n0: (item.commentContent || '') });
            return `${translateUi(item.typeText || '评论了你')}${item.commentContent ? `：${item.commentContent}` : ''}`;
        },
        refresh() {
            this.menuOpen = false;
            this.$emit('refresh');
        },
        markRead() {
            this.menuOpen = false;
            this.$emit('mark-read');
        }
    }
};
</script>

<style scoped>
.notification-float { position: absolute; z-index: 30; top: 52px; right: 15px; display: flex; flex-direction: column; width: min(360px, calc(100% - 24px)); height: min(520px, calc(100% - 64px)); min-height: 160px; border: 1px solid var(--wx-line); border-radius: 6px; background: var(--wx-card); box-shadow: 0 4px 22px rgba(0, 0, 0, 0.17); color: var(--wx-text); }
.notification-float-head { position: relative; display: flex; align-items: center; justify-content: space-between; flex: 0 0 46px; padding: 0 11px 0 16px; border-bottom: 1px solid var(--wx-line-soft); font-size: 14px; }
.notification-head-actions { display: flex; gap: 3px; }
.notification-icon-button { display: flex; align-items: center; justify-content: center; width: 27px; height: 27px; margin: 0; padding: 0; border-radius: 3px; color: var(--wx-text-2); }
.notification-icon-button:hover, .notification-menu button:hover { background: var(--wx-pressed); }
.notification-icon-button:focus-visible, .notification-event:focus-visible, .notification-menu button:focus-visible, .notification-retry:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
.notification-icon { display: inline-block; width: 15px; height: 15px; flex: 0 0 15px; background: currentColor; }
.icon-more { mask: url('/static/icons/more.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/more.svg') center / contain no-repeat; }
.icon-close { mask: url('/static/icons/close.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/close.svg') center / contain no-repeat; }
.icon-check { mask: url('/static/icons/check.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/check.svg') center / contain no-repeat; }
.icon-heart { mask: url('/static/icons/heart.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/heart.svg') center / contain no-repeat; }
.icon-refresh { mask: url('/static/icons/refresh.svg') center / contain no-repeat; -webkit-mask: url('/static/icons/refresh.svg') center / contain no-repeat; }
.notification-menu { position: absolute; z-index: 2; top: 38px; right: 38px; min-width: 156px; padding: 5px 0; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-card); box-shadow: 0 3px 15px rgba(0, 0, 0, 0.13); }
.notification-menu button { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; margin: 0; padding: 0 13px; border-radius: 0; color: var(--wx-text); font-size: 12px; text-align: left; line-height: 1.4; }
.notification-menu button[disabled] { color: var(--wx-text-3); }
.notification-float-list { flex: 1; min-height: 0; height: 0; }
.notification-float-state { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px 20px; color: var(--wx-text-3); font-size: 12px; text-align: center; }
.notification-retry { margin: 0; padding: 5px 12px; border-radius: 3px; color: var(--wx-link); font-size: 12px; }
.notification-event { position: relative; display: flex; align-items: flex-start; gap: 10px; width: 100%; min-height: 87px; margin: 0; padding: 14px 16px; border-radius: 0; border-bottom: 1px solid var(--wx-line-soft); color: var(--wx-text); line-height: 1.4; text-align: left; }
.notification-event:hover, .notification-event.locating { background: var(--wx-pressed); }
.notification-event[disabled] { opacity: 1; }
.notification-event-avatar { display: flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: 0 0 34px; border-radius: 4px; background: var(--wx-accent-muted); color: var(--wx-brand-deep); font-size: 15px; }
.notification-event-avatar image { width: 100%; height: 100%; border-radius: inherit; }
.notification-event-main { flex: 1; min-width: 0; }
.notification-event-name { display: block; overflow: hidden; color: var(--wx-link); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.notification-event-summary { display: flex; align-items: flex-start; gap: 6px; margin-top: 4px; font-size: 12px; overflow-wrap: anywhere; }
.notification-event-summary .icon-heart { height: 14px; margin-top: 1px; color: var(--wx-link); }
.notification-reply-context { display: block; overflow: hidden; margin-top: 4px; padding-left: 7px; border-left: 2px solid var(--wx-line); color: var(--wx-text-3); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.notification-event-time { display: block; margin-top: 5px; color: var(--wx-text-3); font-size: 10px; }
.notification-moment-preview { display: flex; align-items: center; justify-content: center; width: 42px; height: 42px; flex: 0 0 42px; margin-top: 3px; background: var(--wx-card-muted); color: var(--wx-text-3); }
.notification-moment-preview image { width: 100%; height: 100%; }
.notification-moment-preview > text { display: -webkit-box; overflow: hidden; padding: 3px; font-size: 10px; line-height: 1.4; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.notification-unread-dot { position: absolute; top: 11px; left: 43px; width: 7px; height: 7px; border-radius: 50%; background: var(--wx-badge); }
.notification-pagination { display: flex; justify-content: center; padding: 15px 12px; color: var(--wx-text-3); font-size: 12px; }
.notification-pagination button { margin: 0; padding: 0 8px; color: var(--wx-link); font-size: 12px; line-height: 1.5; }
.notification-pagination button[disabled] { opacity: .55; }
</style>
