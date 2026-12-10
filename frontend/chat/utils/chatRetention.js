import { getBaseUrl, getToken, getUserInfo, request } from './request.js';
import { clearLocalChatCache, resetLiveHistory, setCacheReadValidator } from './desktopCache.js';
import { conversationCache } from './conversationCache.js';
import { getTimeValue } from './time.js';
import { tokenSessionId } from './clientSession.js';

let owner = '', verified = false, expiresAt = 0, cutoff = 0, epoch = 0, pending, timer, renewal;
let previewExpiresAt = 0, previewTimer;
const superseded = Symbol('chat-retention-superseded');
const monotonicNow = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
const identity = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}:${tokenSessionId(getToken()) || getToken()}`;
const metadataKey = () => `im-chat-retention:${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}`;

function syncOwner() {
    const current = identity();
    if (current !== owner) {
        owner = current; verified = false; expiresAt = 0; pending = null; epoch++;
        cutoff = Number(uni.getStorageSync(metadataKey())) || 0;
        clearTimeout(timer); clearTimeout(renewal); clearTimeout(previewTimer); previewExpiresAt = 0;
    }
    return current;
}

export function isChatHistoryVerified() {
    syncOwner();
    return !!getToken() && verified && monotonicNow() < expiresAt;
}

function closeImagePreview() {
    clearTimeout(previewTimer); previewExpiresAt = 0;
    if (typeof window !== 'undefined') window.imDesktop?.closeImageViewer?.();
    uni.closePreviewImage?.({ fail: () => {} });
}

export function lockChatHistory(reason = '', { preservePreview = false } = {}) {
    syncOwner(); verified = false; expiresAt = 0; epoch++;
    clearTimeout(timer); clearTimeout(renewal); resetLiveHistory();
    // Conversation previews are decrypted in-memory data, too.
    for (const item of conversationCache.items) {
        item.lastMessageContent = null; item.lastMessageId = null; item.lastMessageTime = null;
        item.unreadCount = 0; item.hasUnreadMention = false;
    }
    conversationCache.dirty = true; conversationCache.revision++;
    uni.$emit('chat-history-access-changed', { ready: false, purgedBefore: cutoff, error: reason });
    // A maximized native preview occludes the chat window. Keep its existing
    // authorization only until that lease expires or the replacement check fails.
    clearTimeout(previewTimer);
    const remaining = previewExpiresAt - monotonicNow();
    if (preservePreview && remaining > 0) previewTimer = setTimeout(closeImagePreview, remaining);
    else closeImagePreview();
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
    for (let attempt = 0; attempt < 3; attempt++) {
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        try { await verifyChatRetention(requestOwner, force); return; }
        catch (error) { if (error !== superseded) throw error; }
        // A foreground/reconnect/cleanup event retired this request. Join the current
        // verification instead of surfacing an internal cancellation as a chat error.
        force = false;
    }
    throw Error('聊天缓存校验失败，请重新连接服务器');
}

async function verifyChatRetention(requestOwner, force) {
    if (!force && isChatHistoryVerified()) return;
    if (pending?.owner === requestOwner && pending.epoch === epoch) return pending.task;
    const current = { owner: requestOwner, epoch, startedAt: monotonicNow(), task: null };
    current.task = (async () => {
        const state = await request.get('/api/messages/retention');
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        if (current.epoch !== epoch) throw superseded;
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
            if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
            if (current.epoch !== epoch) throw superseded;
            cutoff = serverCutoff;
            uni.setStorageSync(metadataKey(), cutoff);
        }
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        if (current.epoch !== epoch) throw superseded;
        expiresAt = current.startedAt + Math.max(1, deadline - serverTime - 1000);
        if (expiresAt <= monotonicNow()) throw superseded;
        previewExpiresAt = expiresAt; clearTimeout(previewTimer);
        verified = true;
        if (!wasVerified || cutoffChanged) resetLiveHistory(true);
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
        if (identity() !== requestOwner) throw Error('账号已切换，请重新同步聊天记录');
        if (current.epoch !== epoch) throw superseded;
        if (pending === current && !isChatHistoryVerified()) lockChatHistory(error === superseded ? '' : error.message);
        throw error;
    }).finally(() => { if (pending === current) pending = null; });
    pending = current;
    return current.task;
}

setCacheReadValidator(ensureChatRetention);
