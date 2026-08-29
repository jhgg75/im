import { request } from './request.js';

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
    getMine() {
        return request.get('/api/conversations');
    },

    getDetail(conversationId) {
        return request.get(`/api/conversations/${conversationId}`);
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
    getHistory(conversationId, beforeSequence = null, count = 30) {
        return request.post('/api/messages/history', {
            conversationId,
            beforeSequence,
            count
        });
    },

    search(conversationId, keyword) {
        return request.post('/api/messages/search', {
            conversationId,
            keyword
        });
    },

    send(payload) {
        return request.post('/api/messages', payload);
    },

    uploadMedia(filePath) {
        return request.upload('/api/messages/upload', filePath, 'file');
    },

    uploadMediaFile(file) {
        return request.uploadBlob('/api/messages/upload', file, 'file');
    },

    markRead(conversationId, messageIds = []) {
        return request.post('/api/messages/read', {
            conversationId,
            messageIds
        });
    },

    recall(messageId) {
        return request.post('/api/messages/recall', {
            messageId
        });
    },

    getOffline() {
        return request.get('/api/messages/offline');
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
