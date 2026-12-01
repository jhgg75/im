import { getBaseUrl, request } from './request.js';
import { absoluteMediaUrl, normalizeChatMessage, openChatEnvelope, postEncrypted } from './chatWire.js';
import { getClientType } from './clientSession.js';

export const authApi = {
    login(payload) {
        return request.post('/api/auth/login', { ...payload, clientType: getClientType() }, { withAuth: false });
    },

    register(payload) {
        return request.post('/api/auth/register', { ...payload, clientType: getClientType() }, { withAuth: false });
    },

    logout() {
        return request.post('/api/auth/logout');
    }
};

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
    async getMine() {
        return openChatEnvelope('conversations', await request.get('/api/conversations'));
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
        return request.delete(`/api/conversations/${conversationId}`, {
            dissolveGroup
        });
    }
};

export const messageApi = {
    async getHistory(conversationId, beforeSequence = null, count = 30) {
        const page = await postEncrypted('/api/messages/history', 'history', {
            conversationId,
            beforeSequence,
            count
        });
        page.messages.forEach(normalizeChatMessage);
        return page;
    },

    async search(conversationId, keyword) {
        const messages = await postEncrypted('/api/messages/search', 'search', {
            conversationId,
            keyword
        });
        return messages.map(normalizeChatMessage);
    },

    async send(payload) {
        return normalizeChatMessage(await postEncrypted('/api/messages', 'send', payload));
    },

    async uploadMedia(filePath) {
        return openChatEnvelope('upload', await request.upload('/api/messages/upload', filePath, 'file'));
    },

    async uploadMediaFile(file) {
        return openChatEnvelope('upload', await request.uploadBlob('/api/messages/upload', file, 'file'));
    },

    async uploadFile(file) {
        return openChatEnvelope('upload', await request.uploadBlob('/api/messages/upload?asFile=true', file, 'file'));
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
            .filter((url) => typeof url === 'string' && url.startsWith('/api/moments/media/'))
            .map((url) => getBaseUrl() + url)
    };
}

export const momentApi = {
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

    async uploadImage(filePath) {
        const uploaded = await request.upload('/api/moments/upload', filePath, 'file');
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
