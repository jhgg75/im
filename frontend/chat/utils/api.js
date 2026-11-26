import { request } from './request.js';
import { absoluteMediaUrl, normalizeChatMessage, openChatEnvelope, postEncrypted } from './chatWire.js';

export const authApi = {
    login(payload) {
        return request.post('/api/auth/login', payload, { withAuth: false });
    },

    register(payload) {
        return request.post('/api/auth/register', payload, { withAuth: false });
    },

    logout() {
        return request.post('/api/auth/logout');
    }
};

export const userApi = {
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

export const momentApi = {
    getTimeline(page = 1, pageSize = 20) {
        return request.get('/api/moments', {
            page,
            pageSize
        });
    },

    create(payload) {
        return request.post('/api/moments', payload);
    },

    toggleLike(momentId) {
        return request.post(`/api/moments/${momentId}/like`);
    },

    comment(momentId, payload) {
        return request.post(`/api/moments/${momentId}/comments`, payload);
    },

    getNotifications() {
        return request.get('/api/moments/notifications');
    },

    getStats() {
        return request.get('/api/moments/stats');
    },

    markNotificationsRead() {
        return request.post('/api/moments/notifications/read');
    }
};
