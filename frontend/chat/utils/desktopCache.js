import { getBaseUrl, getToken, getUserInfo, normalizeResponseAvatars } from './request.js';
import { shallowReactive } from 'vue';

let session, stateOwner = '';
const recalls = new Map(), revisions = new Map();
const livePages = new Map();
const videoDownloads = shallowReactive(new Map());
let liveReady = false, liveEpoch = 0, liveBytes = 0;
let validateCacheRead = async () => {};
export function setCacheReadValidator(validator) { validateCacheRead = validator; }
const clone = value => JSON.parse(JSON.stringify(value));
const liveKey = query => `${query.conversationId}:${query.beforeSequence || 'latest'}:${query.count}`;
const host = () => typeof window !== 'undefined' ? window.imDesktop?.chatCache : null;
const identity = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}:${getToken()}`;
function syncOwner() {
    const owner = identity();
    if (owner !== stateOwner) { cancelVideoDownloads(); stateOwner = owner; recalls.clear(); revisions.clear(); livePages.clear(); liveBytes = 0; liveReady = false; liveEpoch++; }
    return owner;
}

// Only pages validated during an uninterrupted realtime connection can bypass
// another HTTP request. Disk pages still require server validation after restart.
export function resetLiveHistory(connected = false) {
    syncOwner(); livePages.clear(); liveBytes = 0; liveEpoch++; liveReady = connected;
}

function removeLivePage(key) {
    const page = livePages.get(key);
    if (page) liveBytes -= page.bytes;
    livePages.delete(key);
}

export function invalidateLiveConversation(conversationId) {
    syncOwner();
    revisions.set(conversationId, (revisions.get(conversationId) || 0) + 1);
    for (const [key, entry] of livePages) if (entry.query.conversationId === conversationId) removeLivePage(key);
}

export function liveHistoryLease(query) {
    const owner = syncOwner(), key = liveKey(query), entry = livePages.get(key);
    const lease = { owner, epoch: liveEpoch, revision: revisions.get(query.conversationId) || 0 };
    if (!liveReady || !getToken() || !entry) return lease;
    if (Date.now() - entry.validatedAt > 120000 || entry.page.messages.some(message => message.mediaReference && !message.recalledAt &&
        (!message.content || !message.mediaExpiresAt || new Date(message.mediaExpiresAt).getTime() < Date.now() + 30000))) {
        removeLivePage(key); return lease;
    }
    livePages.delete(key); livePages.set(key, entry);
    const page = clone(entry.page);
    applyCachedRecalls(page.messages);
    return { ...lease, page };
}

export function rememberValidatedHistory(query, page, lease) {
    if (!liveReady || lease.owner !== syncOwner() || lease.epoch !== liveEpoch || lease.revision !== (revisions.get(query.conversationId) || 0)) return;
    const key = liveKey(query), snapshot = clone(page), bytes = JSON.stringify(snapshot).length * 2;
    if (bytes > 2 * 1024 * 1024) { removeLivePage(key); return; }
    removeLivePage(key);
    livePages.set(key, { query: { ...query }, page: snapshot, bytes, validatedAt: Date.now() }); liveBytes += bytes;
    while (livePages.size > 24 || liveBytes > 8 * 1024 * 1024) removeLivePage(livePages.keys().next().value);
}

export function rememberLiveMessage(message) {
    syncOwner();
    if (!message?.conversationId) return;
    revisions.set(message.conversationId, (revisions.get(message.conversationId) || 0) + 1);
    for (const [key, entry] of [...livePages]) {
        if (entry.query.conversationId !== message.conversationId || entry.query.beforeSequence) continue;
        const messages = entry.page.messages.filter(item => item.id !== message.id);
        messages.push(clone(message)); messages.sort((left, right) => left.sequence - right.sequence);
        const page = { ...entry.page, messages: applyCachedRecalls(messages.slice(-entry.query.count)), hasMore: entry.page.hasMore || messages.length > entry.query.count };
        const validatedAt = entry.validatedAt;
        rememberValidatedHistory(entry.query, page, liveHistoryLease(entry.query));
        if (livePages.has(key)) livePages.get(key).validatedAt = validatedAt;
    }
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
    cancelVideoDownloads();
    session = null; recalls.clear(); revisions.clear(); resetLiveHistory();
    try { await host()?.reset(); } catch (error) { console.warn('重置缓存会话失败', error.message); }
}

export function applyCachedRecalls(messages) {
    syncOwner();
    normalizeResponseAvatars(messages);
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
    invalidateLiveConversation(payload.conversationId);
    desktopCacheContext().then(context => context?.api.invalidate(context.handle, payload.conversationId)).catch(error => console.warn('撤回缓存失效处理失败', error.message));
}

export async function readCachedPage(query) {
    await validateCacheRead();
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
    await validateCacheRead();
    const context = await desktopCacheContext(); if (!context) return null;
    const result = await context.api.image(context.handle, image);
    return context.owner === identity() ? result : null;
}

export async function clearLocalChatCache() {
    resetLiveHistory(liveReady);
    const context = await desktopCacheContext();
    if (!context) throw Error('当前客户端尚不支持本地缓存，请更新客户端');
    await context.api.clear(context.handle);
}

export async function localChatCacheStats() {
    const context = await desktopCacheContext();
    return context ? context.api.stats(context.handle) : null;
}

export function desktopStorageSupported() { return typeof host()?.storage === 'function'; }

async function storageCall(method, ...args) {
    const context = await desktopCacheContext();
    if (!context || typeof context.api[method] !== 'function') throw Error('请更新客户端后使用存储设置');
    try { return await context.api[method](context.handle, ...args); }
    catch (error) { throw Error(error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')); }
}
export const readDesktopStorage = () => storageCall('storage');
export const configureDesktopStorage = value => storageCall('configureStorage', value);
export const chooseDesktopStorageDirectory = () => storageCall('chooseDirectory');
export const openDesktopStorageDirectory = () => storageCall('openDirectory');

export function fileCacheDescriptor(message, url = message.content) {
    let extra = message.extraData;
    if (typeof extra === 'string') { try { extra = JSON.parse(extra); } catch { extra = {}; } }
    return { id: message.id, conversationId: message.conversationId, url, createdAt: message.createdAt,
        size: Number(extra?.fileSize) || 0, fileName: extra?.fileName || '文件' };
}

export function cacheReceivedFiles(messages) {
    if (!host()?.file || !getToken()) return;
    const userId = getUserInfo()?.id || getUserInfo()?.userId;
    for (const message of messages) {
        if (Number(message.type) !== 3 || message.recalledAt || message.senderId === userId || !message.mediaReference) continue;
        const descriptor = fileCacheDescriptor(message);
        if (!descriptor.size) continue;
        desktopCacheContext().then(context => context?.api.file(context.handle, { ...descriptor, automatic: true }))
            .catch(error => console.warn('文件自动缓存未完成，可手动下载', error.message));
    }
}

export async function saveDesktopCachedFile(message, url) {
    await validateCacheRead();
    if (!host()?.saveFile) return false;
    await storageCall('saveFile', fileCacheDescriptor(message, url));
    return true;
}

export const desktopVideoSupported = () => typeof host()?.video === 'function';

function cancelVideoDownloads() {
    for (const job of videoDownloads.values()) job.controller.abort();
    videoDownloads.clear();
}

export function getDesktopVideoDownload(messageId) {
    const job = videoDownloads.get(messageId);
    return job?.owner === identity() ? job.state : null;
}

export function cancelDesktopVideoDownload(messageId) {
    const job = videoDownloads.get(messageId);
    if (job?.owner === identity()) {
        job.controller.abort();
        videoDownloads.delete(messageId);
    }
}

async function downloadDesktopVideo(message, resolveUrl, job) {
    const signal = job.controller.signal;
    await validateCacheRead();
    const context = await desktopCacheContext();
    if (!context || context.owner !== job.owner) throw Error('本地视频缓存不可用');
    signal.throwIfAborted();
    const url = await resolveUrl();
    signal.throwIfAborted();
    if (!url || context.owner !== identity()) throw Error('视频已撤回或不可用');
    const id = crypto.randomUUID();
    const release = (background = false) => { void context.api.cancelVideo(id, background).catch(() => {}); };
    const cancel = () => release();
    const unsubscribe = context.api.onVideoProgress(id, (percent, received, total) => {
        job.state.percent = percent;
        job.state.received = received;
        job.state.total = total;
    });
    signal.addEventListener('abort', cancel, { once: true });
    try {
        const { url: localUrl } = await context.api.video(context.handle, id, fileCacheDescriptor(message, url));
        signal.throwIfAborted();
        if (context.owner !== identity()) throw Error('账号已切换');
        return { url: localUrl, release };
    } catch (error) {
        release();
        signal.throwIfAborted();
        throw error;
    } finally {
        unsubscribe();
        signal.removeEventListener('abort', cancel);
    }
}

// A chat card can disappear during a tray transition or history revalidation.
// The account owns the download. Cards only own their resulting playback leases.
export async function prepareDesktopVideo(message, resolveUrl) {
    const owner = syncOwner();
    let job = videoDownloads.get(message.id);
    if (!job) {
        job = { owner, controller: new AbortController(), viewers: 0,
            state: shallowReactive({ percent: null, received: undefined, total: undefined }) };
        videoDownloads.set(message.id, job);
        const started = job;
        job.task = downloadDesktopVideo(message, resolveUrl, job).finally(() => {
            if (videoDownloads.get(message.id) === started) videoDownloads.delete(message.id);
        });
    }
    job.viewers++;
    const source = await job.task;
    let released = false;
    return { url: source.url, release(background = false) {
        if (released) return;
        released = true;
        if (--job.viewers === 0) source.release(background);
    } };
}
