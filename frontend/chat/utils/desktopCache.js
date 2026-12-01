import { getBaseUrl, getToken, getUserInfo } from './request.js';

let session, stateOwner = '';
const recalls = new Map(), revisions = new Map();
const host = () => typeof window !== 'undefined' ? window.imDesktop?.chatCache : null;
const identity = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}:${getToken()}`;
function syncOwner() {
    const owner = identity();
    if (owner !== stateOwner) { stateOwner = owner; recalls.clear(); revisions.clear(); }
    return owner;
}

export async function desktopCacheContext() {
    const api = host(), owner = syncOwner();
    if (!api || !getToken()) return null;
    if (session?.owner !== owner) {
        const pending = { owner, task: null };
        pending.task = api.open(getToken()).then(handle => handle ? { api, handle, owner } : null).catch(error => {
            if (session === pending) session = null;
            console.warn('本地缓存暂不可用', error.message); return null;
        });
        session = pending;
    }
    const context = await session.task;
    return context?.owner === identity() ? context : null;
}

export async function resetDesktopCacheSession() {
    session = null; recalls.clear(); revisions.clear();
    try { await host()?.reset(); } catch (error) { console.warn('重置缓存会话失败', error.message); }
}

export function applyCachedRecalls(messages) {
    syncOwner();
    for (const message of messages) {
        const recalledAt = recalls.get(message.id);
        if (message.recalledAt || recalledAt) {
            message.recalledAt ||= recalledAt; message.content = ''; message.mediaReference = null; message.extraData = null;
        }
        if (message.replyToMessage && recalls.has(message.replyToMessageId)) {
            message.replyToMessage = { ...message.replyToMessage, recalledAt: recalls.get(message.replyToMessageId), content: '' };
        }
    }
    return messages;
}

export function rememberMessageRecall(payload) {
    syncOwner();
    if (!payload?.conversationId || !payload.messageId) return;
    recalls.set(payload.messageId, payload.recalledAt || new Date().toISOString());
    revisions.set(payload.conversationId, (revisions.get(payload.conversationId) || 0) + 1);
    desktopCacheContext().then(context => context?.api.invalidate(context.handle, payload.conversationId)).catch(error => console.warn('撤回缓存失效处理失败', error.message));
}

export async function readCachedPage(query) {
    const context = await desktopCacheContext(); if (!context) return null;
    try {
        const record = await context.api.getPage(context.handle, query);
        return { ...record, context, frontendRevision: revisions.get(query.conversationId) || 0 };
    } catch (error) { console.warn('读取本地消息缓存失败', error.message); return null; }
}

export async function writeCachedPage(query, page, record) {
    if (!record?.context || record.context.owner !== identity() || (revisions.get(query.conversationId) || 0) !== record.frontendRevision) return;
    try { await record.context.api.putPage(record.context.handle, query, JSON.parse(JSON.stringify(page)), record.revision); }
    catch (error) { console.warn('保存本地消息缓存失败', error.message); }
}

export async function resolveCachedImage(image) {
    const context = await desktopCacheContext(); if (!context) return null;
    const result = await context.api.image(context.handle, image);
    return context.owner === identity() ? result : null;
}

export async function clearLocalChatCache() {
    const context = await desktopCacheContext();
    if (!context) throw Error('当前客户端尚不支持本地缓存，请更新客户端');
    await context.api.clear(context.handle);
}

export async function localChatCacheStats() {
    const context = await desktopCacheContext();
    return context ? context.api.stats(context.handle) : null;
}
