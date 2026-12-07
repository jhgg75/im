import { getBaseUrl, getToken, getUserInfo, request } from './request.js';
import { clearLocalChatCache, resetLiveHistory, setCacheReadValidator } from './desktopCache.js';
import { conversationCache } from './conversationCache.js';
import { getTimeValue } from './time.js';
import { tokenSessionId } from './clientSession.js';

let owner = '', verified = false, expiresAt = 0, cutoff = 0, epoch = 0, pending, timer, renewal;
const monotonicNow = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
const identity = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}:${tokenSessionId(getToken()) || getToken()}`;
const metadataKey = () => `im-chat-retention:${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}`;

function syncOwner() {
    const current = identity();
    if (current !== owner) {
        owner = current; verified = false; expiresAt = 0; pending = null; epoch++;
        cutoff = Number(uni.getStorageSync(metadataKey())) || 0;
        clearTimeout(timer); clearTimeout(renewal);
    }
    return current;
}

export function isChatHistoryVerified() {
    syncOwner();
    return !!getToken() && verified && monotonicNow() < expiresAt;
}

export function lockChatHistory(reason = '') {
    syncOwner(); verified = false; expiresAt = 0; epoch++;
    clearTimeout(timer); clearTimeout(renewal); resetLiveHistory();
    // Conversation previews are decrypted in-memory data, too.
    for (const item of conversationCache.items) {
        item.lastMessageContent = null; item.lastMessageId = null; item.lastMessageTime = null;
        item.unreadCount = 0; item.hasUnreadMention = false;
    }
    conversationCache.dirty = true; conversationCache.revision++;
    uni.$emit('chat-history-access-changed', { ready: false, purgedBefore: cutoff, error: reason });
    if (typeof window !== 'undefined') window.imDesktop?.closeImageViewer?.();
    // Closing an already-closed uni preview reports failure; it is an expected no-op here.
    uni.closePreviewImage?.({ fail: () => {} });
}

export function filterRetainedMessages(messages = []) {
    if (!isChatHistoryVerified()) return [];
    return messages.filter(message => getTimeValue(message.createdAt) >= cutoff).map(message => {
        if (message.replyToMessage && getTimeValue(message.replyToMessage.createdAt) < cutoff) {
            return { ...message, replyToMessageId: null, replyToMessage: null };
        }
        return message;
    });
}

export function filterRetainedConversations(items = []) {
    if (!isChatHistoryVerified()) return [];
    return items.map(item => cutoff > 0 && item.lastMessageContent && getTimeValue(item.lastMessageTime) < cutoff
        ? { ...item, lastMessageContent: null, lastMessageId: null, lastMessageType: null, lastMessageSenderName: null,
            lastMessageTime: null, unreadCount: 0, hasUnreadMention: false }
        : item);
}

export async function ensureChatRetention(force = false) {
    const requestOwner = syncOwner();
    if (!getToken()) throw Error('请先登录');
    if (!force && isChatHistoryVerified()) return;
    if (pending?.owner === requestOwner && pending.epoch === epoch) return pending.task;
    const current = { owner: requestOwner, epoch, startedAt: monotonicNow(), task: null };
    current.task = (async () => {
        const state = await request.get('/api/messages/retention');
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        if (current.epoch !== epoch) throw Error('聊天缓存状态已变化，请重试');
        const serverTime = Date.parse(state.serverTimeUtc), deadline = Date.parse(state.cacheValidUntilUtc);
        const serverCutoff = state.purgedBeforeUtc ? Date.parse(state.purgedBeforeUtc) : 0;
        if (!Number.isFinite(serverTime) || !Number.isFinite(deadline) || !Number.isFinite(serverCutoff) ||
            serverCutoff > serverTime || deadline <= serverTime || deadline - serverTime > 130000) {
            throw Error('聊天缓存校验失败，请重新连接服务器');
        }
        const wasVerified = isChatHistoryVerified();
        const cutoffChanged = serverCutoff > cutoff;
        if (cutoffChanged) {
            lockChatHistory();
            current.epoch = epoch;
            // Remove all dated history/media for this account; other accounts and user exports stay separate.
            if (typeof window !== 'undefined' && window.imDesktop?.chatCache) await clearLocalChatCache();
            cutoff = serverCutoff;
            uni.setStorageSync(metadataKey(), cutoff);
        }
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        if (current.epoch !== epoch) throw Error('聊天缓存状态已变化，请重试');
        expiresAt = current.startedAt + Math.max(1, deadline - serverTime - 1000);
        if (expiresAt <= monotonicNow()) throw Error('聊天缓存状态已变化，请重试');
        verified = true; resetLiveHistory(true);
        clearTimeout(timer); clearTimeout(renewal);
        const duration = expiresAt - monotonicNow();
        timer = setTimeout(() => {
            if (identity() !== requestOwner) return;
            lockChatHistory();
            void ensureChatRetention(true).catch(error => console.warn('聊天缓存仍未通过校验', error.message));
        }, Math.max(1, duration));
        renewal = setTimeout(() => {
            if (identity() !== requestOwner) return;
            void ensureChatRetention(true).catch(error => console.warn('聊天缓存校验暂未完成', error.message));
        }, Math.max(1, duration - 15000));
        if (!wasVerified || cutoffChanged) uni.$emit('chat-history-access-changed', { ready: true, purgedBefore: cutoff });
    })().catch(error => {
        if (pending === current && identity() === requestOwner && !isChatHistoryVerified()) lockChatHistory(error.message);
        throw error;
    }).finally(() => { if (pending === current) pending = null; });
    pending = current;
    return current.task;
}

setCacheReadValidator(ensureChatRetention);
