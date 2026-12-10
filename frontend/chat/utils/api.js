import { getBaseUrl, getToken, getUserInfo, request } from './request.js';
import { absoluteMediaUrl, normalizeChatMessage, openChatEnvelope, postEncrypted } from './chatWire.js';
import { getClientType } from './clientSession.js';
import { ensureChatRetention, filterRetainedMessages, filterRetainedConversations } from './chatRetention.js';
import { hashUploadFile, localUploadFile } from './fileUploadHash.js';
import { CHUNKED_UPLOAD_THRESHOLD, uploadInParts } from './chunkedUpload.js';
import { readCachedPage, writeCachedPage, applyCachedRecalls, liveHistoryLease, rememberValidatedHistory, cacheReceivedFiles } from './desktopCache.js';
// #ifdef H5
import { optimizeMomentImage } from './momentImageOptimizer.js';
// #endif

export const systemAnnouncementApi = {
    list() {
        return request.get('/api/announcements');
    }
};

export const authApi = {
    oauthStatus(provider) {
        return request.get(`/api/auth/${provider}/status`, {}, { withAuth: false });
    },

    startOAuthLogin(provider) {
        let returnTarget = 'web';
        // #ifdef H5
        if (window.imDesktop?.oauthReturn) returnTarget = 'desktop';
        // #endif
        return request.post(`/api/auth/${provider}/start`, { clientType: getClientType(), returnTarget }, { withAuth: false });
    },

    pollOAuthLogin(provider, payload) {
        return request.post(`/api/auth/${provider}/poll`, payload, { withAuth: false });
    },

    cancelOAuthLogin(provider, payload) {
        return request.post(`/api/auth/${provider}/cancel`, payload, { withAuth: false });
    },

    login(payload) {
        return request.post('/api/auth/login', { ...payload, clientType: getClientType() }, { withAuth: false });
    },

    register(payload) {
        return request.post('/api/auth/register', { ...payload, clientType: getClientType() }, { withAuth: false });
    },

    changePassword(payload) {
        return request.post('/api/auth/change-password', payload);
    },

    logout() {
        return request.post('/api/auth/logout');
    }
};

export const feedbackApi = {
    submit(payload) { return request.post('/api/feedback', payload); }
};

export const stickerApi = {
    catalog() { return request.get('/api/stickers/catalog'); },
    library() { return request.get('/api/stickers/library'); },
    items(query) { return request.get('/api/stickers/items', query); },
    resolve(ids) { return request.post('/api/stickers/resolve', { ids }); },
    packIds(id) { return request.get(`/api/stickers/packs/${encodeURIComponent(id)}/ids`); },
    mine() { return request.get('/api/stickers/mine'); },
    save(payload) { return request.put('/api/stickers/mine', payload); }
};

async function uploadChatFile(file, asFile, options = {}) {
    const contentType = options.contentType || file.type || '';
    if (file.size > CHUNKED_UPLOAD_THRESHOLD && (asFile || contentType.startsWith('video/'))) {
        return uploadInParts(file, asFile, options);
    }
    if (file.toFile) file = await file.toFile();
    if (contentType && file.type !== contentType) file = new File([file], file.name, { type: contentType });
    const account = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}`;
    const identity = account();
    const fingerprint = await hashUploadFile(file);
    if (identity !== account()) throw Error('账号已切换，请重新选择文件');
    if (fingerprint) {
        try {
            const existing = await openChatEnvelope('upload', await request.post('/api/messages/upload/check', { ...fingerprint, asFile }, { timeout: 10000 }));
            if (identity !== account()) throw Error('账号已切换，请重新选择文件');
            if (existing?.mediaReference) { options.onProgress?.(file.size, file.size); return existing; }
        } catch (error) {
            // Older deployments may not support preflight; the real upload still authenticates and verifies the bytes.
            if (identity !== account()) throw error;
        }
    }
    const header = fingerprint ? { 'X-File-Sha256': fingerprint.sha256, 'X-File-Size': String(fingerprint.size) } : {};
    if (options.signal?.aborted || options.isActive && !options.isActive()) throw Error('上传已取消');
    const result = await request.uploadBlob('/api/messages/upload' + (asFile ? '?asFile=true' : ''), file, 'file', {}, { ...options, header });
    if (identity !== account()) throw Error('账号已切换，请重新选择文件');
    return openChatEnvelope('upload', result);
}

export const userApi = {
    getProfileCard(userId) {
        return request.get(`/api/users/${encodeURIComponent(userId)}/profile-card`);
    },

    getCurrent() {
        return request.get('/api/users/me');
    },

    updateProfile(payload) {
        return request.put('/api/users/me', payload);
    },

    uploadAvatar(filePath) {
        return request.upload('/api/users/me/avatar', filePath, 'file');
    },

    search(keyword, maxResults = 20) {
        return request.get('/api/users/search', {
            keyword,
            maxResults
        });
    }
};

export const contactApi = {
    getMine() {
        return request.get('/api/contacts');
    },

    getBlocked() {
        return request.get('/api/contacts/blocked');
    },

    update(contactId, payload) {
        return request.put(`/api/contacts/${contactId}`, payload);
    },

    block(contactId) {
        return request.post(`/api/contacts/${contactId}/block`);
    },

    unblock(contactId) {
        return request.post(`/api/contacts/${contactId}/unblock`);
    }
};

export const friendRequestApi = {
    getMine() {
        return request.get('/api/friend-requests');
    },

    getStats() {
        return request.get('/api/friend-requests/stats');
    },

    send(payload) {
        return request.post('/api/friend-requests', payload);
    },

    accept(payload) {
        return request.post('/api/friend-requests/accept', payload);
    },

    reject(payload) {
        return request.post('/api/friend-requests/reject', payload);
    },

    ignore(payload) {
        return request.post('/api/friend-requests/ignore', payload);
    }
};

export const conversationApi = {
    getGroups() {
        return request.get('/api/conversations/groups');
    },
    async getMine() {
        const token = getToken();
        await ensureChatRetention();
        const items = await openChatEnvelope('conversations', await request.get('/api/conversations'));
        if (token !== getToken()) throw Error('账号已切换，请重新同步聊天记录');
        await ensureChatRetention();
        return filterRetainedConversations(items);
    },
    getReadPosition(id) {
        return request.get(`/api/conversations/${encodeURIComponent(id)}/read-position`);
    },

    getDetail(conversationId) {
        return request.get(`/api/conversations/${conversationId}`);
    },

    update(conversationId, changes) {
        return request.put(`/api/conversations/${conversationId}`, changes);
    },

    createPrivate(targetUserId) {
        return request.post('/api/conversations/private', {
            targetUserId
        });
    },

    createGroup(payload) {
        return request.post('/api/conversations/group', payload);
    },

    leave(conversationId) {
        return request.post(`/api/conversations/${conversationId}/leave`);
    },

    addMember(conversationId, userId) {
        return request.post(`/api/conversations/${conversationId}/members`, {
            userId
        });
    },

    removeMember(conversationId, userId) {
        return request.delete(`/api/conversations/${conversationId}/members/${userId}`);
    },

    restrictSpeech(conversationId, restricted, userId = null) {
        const member = userId ? `/members/${userId}` : '';
        return request.put(`/api/conversations/${conversationId}${member}/speech`, { restricted });
    },

    setPin(conversationId, isPinned) {
        return request.post(`/api/conversations/${conversationId}/pin`, {
            isPinned
        });
    },

    setMute(conversationId, isMuted) {
        return request.post(`/api/conversations/${conversationId}/mute`, {
            isMuted
        });
    },

    remove(conversationId, dissolveGroup = false) {
        return request.delete(`/api/conversations/${conversationId}?dissolveGroup=${dissolveGroup ? 'true' : 'false'}`);
    }
};

export const messageApi = {
    async getHistory(conversationId, beforeSequence = null, count = 30) {
        await ensureChatRetention();
        const token = getToken();
        const query = { conversationId, beforeSequence, count };
        const lease = liveHistoryLease(query);
        if (lease.page) return { ...lease.page, messages: filterRetainedMessages(lease.page.messages) };
        const cached = await readCachedPage(query);
        // Disk pages deliberately omit signed media URLs. Re-fetch that page in one
        // request instead of renewing every attachment and failing all history if one fails.
        const cachedMediaReady = cached?.page?.messages?.every(item => !item.mediaReference || item.recalledAt ||
            (item.content && Date.parse(item.mediaExpiresAt) > Date.now() + 30000));
        let page = await postEncrypted('/api/messages/history', 'history', {
            ...query, cacheVersion: cachedMediaReady ? cached?.page?.cacheVersion : undefined
        });
        if (page.notModified && cached?.page) {
            page = { ...cached.page, ...page, messages: cached.page.messages };
        } else if (page.notModified) {
            page = await postEncrypted('/api/messages/history', 'history', query);
        }
        if (token !== getToken()) throw Error('账号已切换，请重新加载聊天');
        await ensureChatRetention();
        page.messages = filterRetainedMessages(page.messages);
        if (!page.notModified) page.messages.forEach(normalizeChatMessage);
        applyCachedRecalls(page.messages);
        rememberValidatedHistory(query, page, lease);
        void writeCachedPage(query, page, cached);
        cacheReceivedFiles(page.messages);
        return page;
    },

    async search(conversationId, keyword) {
        await ensureChatRetention();
        const messages = await postEncrypted('/api/messages/search', 'search', {
            conversationId,
            keyword
        });
        await ensureChatRetention();
        return filterRetainedMessages(messages.map(normalizeChatMessage));
    },

    async send(payload) {
        return normalizeChatMessage(await postEncrypted('/api/messages', 'send', payload));
    },

    async saveFavoriteImage(reference) {
        const result = await postEncrypted('/api/messages/favorite-images', 'favorite-image', { reference });
        return { ...result, url: absoluteMediaUrl(result.url) };
    },

    async renewFavoriteImage(reference) {
        const result = await postEncrypted('/api/messages/favorite-images/link', 'favorite-image', { reference });
        return { ...result, url: absoluteMediaUrl(result.url) };
    },

    async uploadMedia(filePath) {
        const file = await localUploadFile(filePath);
        if (file) return this.uploadMediaFile(file);
        return openChatEnvelope('upload', await request.upload('/api/messages/upload', filePath, 'file'));
    },

    async uploadMediaFile(file, options) {
        return uploadChatFile(file, false, options);
    },

    async uploadFile(file, options) {
        return uploadChatFile(file, true, options);
    },

    async downloadFile(reference) {
        const link = await this.renewMedia(reference);
        return request.get(link.url, {}, { responseType: 'arraybuffer', timeout: 120000, withAuth: false });
    },

    async downloadFileToTemp(reference) {
        const link = await this.renewMedia(reference);
        return request.downloadFile(link.url);
    },

    markRead(conversationId, messageIds = []) {
        return postEncrypted('/api/messages/read', 'read', {
            conversationId,
            messageIds
        });
    },

    recall(messageId) {
        return postEncrypted('/api/messages/recall', 'recall', {
            messageId
        });
    },

    async getOffline() {
        const messages = await openChatEnvelope('offline', await request.get('/api/messages/offline'));
        return messages.map(normalizeChatMessage);
    },

    async renewMedia(reference) {
        const link = await postEncrypted('/api/messages/media', 'media', { reference });
        return { ...link, url: absoluteMediaUrl(link.url) };
    }
};

function normalizeMoment(moment) {
    return {
        ...moment,
        images: (moment.images || [])
            .map(url => {
                if (typeof url !== 'string') return '';
                if (url.startsWith('/api/moments/media/')) return getBaseUrl() + url;
                try {
                    const candidate = new URL(url);
                    const origin = getBaseUrl() ? new URL(getBaseUrl()).origin : window.location.origin;
                    return candidate.origin === origin && candidate.pathname.startsWith('/api/moments/media/') && !candidate.username && !candidate.password ? candidate.href : '';
                } catch { return ''; }
            }).filter(Boolean)
    };
}

export const momentApi = {
    getPublishContacts(keyword = '', page = 1, pageSize = 50) {
        return request.get('/api/moments/publish-contacts', { keyword, page, pageSize });
    },
    async getDetail(momentId) {
        return normalizeMoment(await request.get(`/api/moments/${encodeURIComponent(momentId)}`));
    },
    async getTimeline(page = 1, pageSize = 20, userId = null) {
        const moments = await request.get('/api/moments', {
            page,
            pageSize,
            ...(userId ? { userId } : {})
        });
        return moments.map(normalizeMoment);
    },

    async uploadImage(source) {
        let uploaded;
        // #ifdef H5
        if (typeof File !== 'undefined' && source instanceof File) {
            const extension = source.name.split('.').pop().toLowerCase();
            const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[extension];
            if (!mime) throw new Error('请选择 JPG、PNG、GIF 或 WebP 图片');
            if (!source.size || source.size > 20 * 1024 * 1024) throw new Error('图片应为非空文件且不超过20 MB');
            const file = source.type === mime ? source : new File([source], source.name, { type: mime });
            uploaded = await request.uploadBlob('/api/moments/upload', await optimizeMomentImage(file), 'file');
        } else {
        // #endif
            uploaded = await request.upload('/api/moments/upload', source, 'file', {}, { timeout: 180000 });
        // #ifdef H5
        }
        // #endif
        if (typeof uploaded?.reference !== 'string' || !uploaded.reference.startsWith('moment-image1.')) {
            throw new Error('图片上传响应无效，请重新选择');
        }
        return uploaded;
    },

    async create(payload) {
        return normalizeMoment(await request.post('/api/moments', payload));
    },

    async toggleLike(momentId) {
        return normalizeMoment(await request.post(`/api/moments/${momentId}/like`));
    },

    comment(momentId, payload) {
        return request.post(`/api/moments/${momentId}/comments`, payload);
    },

    async getNotifications(page = 1, pageSize = 30) {
        const notifications = await request.get('/api/moments/notifications', { page, pageSize });
        return notifications.map(item => ({
            ...item,
            momentThumbnail: typeof item.momentThumbnail === 'string' && item.momentThumbnail.startsWith('/api/moments/media/')
                ? getBaseUrl() + item.momentThumbnail
                : null
        }));
    },

    getStats() {
        return request.get('/api/moments/stats');
    },

    markNotificationsRead() {
        return request.post('/api/moments/notifications/read');
    },

    markFeedRead(throughMomentId) {
        return request.post('/api/moments/feed/read', { throughMomentId });
    }
};
