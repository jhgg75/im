import { reactive } from 'vue';
import { messageApi } from './api.js';
import { getBaseUrl, getToken, getUserInfo } from './request.js';
import { rememberLiveMessage } from './desktopCache.js';

const outboxes = new Map();

export function createClientMessageId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const value = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

// Accepted messages keep their own snapshot, independently of the editor or mounted panel.
export function createMessageOutbox({ send, canSend, onSent }) {
    const state = reactive({ entries: [], running: false });
    let completion = Promise.resolve();
    function start() { if (!state.running) completion = drain(); return completion; }
    async function drain() {
        if (state.running) return;
        state.running = true;
        try {
            let entry;
            while ((entry = state.entries.find(item => item.deliveryState === 'queued'))) {
                entry.deliveryState = 'sending';
                try {
                    if (!canSend()) throw Error('登录状态已改变，请重新登录后发送');
                    entry.result = await send(entry.request);
                    entry.deliveryState = 'sent';
                } catch (error) {
                    if (!entry.result) {
                        entry.deliveryState = 'failed';
                        entry.error = error.message || '发送失败';
                        continue;
                    }
                    entry.deliveryState = 'sent';
                }
                // A UI listener cannot turn a committed send into a failed request.
                try { if (canSend()) onSent(entry.result); } catch (error) { console.error('更新已发送消息失败', error); }
                const sent = state.entries.filter(item => item.deliveryState === 'sent');
                if (sent.length > 20) state.entries.splice(state.entries.indexOf(sent[0]), 1);
            }
        } finally { state.running = false; }
    }
    return {
        state,
        flush() { return completion; },
        acknowledge(message) {
            const entry = state.entries.find(item => item.id === message.id && item.senderId === message.senderId && item.conversationId === message.conversationId);
            if (entry) { entry.result = message; entry.deliveryState = 'sent'; entry.error = ''; }
        },
        enqueue(request, sender, reply) {
            if (state.entries.filter(item => item.deliveryState !== 'sent').length >= 50) throw Error('待发送消息过多，请稍后再试');
            const entry = {
                id: request.clientMessageId, conversationId: request.conversationId,
                senderId: sender.userId || sender.id, senderName: sender.nickname || sender.username,
                senderAvatar: sender.avatar, type: 1, content: request.content,
                extraData: request.extraData, replyToMessageId: request.replyToMessageId,
                replyToMessage: reply ? { ...reply } : null, createdAt: new Date().toISOString(),
                request: Object.freeze({ ...request }), deliveryState: 'queued', result: null, error: '',
            };
            state.entries.push(entry); void start(); return entry;
        },
        retry(id) {
            const entry = state.entries.find(item => item.id === id);
            if (!entry || entry.deliveryState !== 'failed') return;
            entry.error = ''; entry.deliveryState = 'queued'; void start();
        },
    };
}

export function getMessageOutbox(conversationId) {
    const token = getToken(), base = getBaseUrl(), sender = getUserInfo();
    const key = JSON.stringify([base, sender?.userId || sender?.id, token, conversationId]);
    let box = outboxes.get(key);
    if (!box) {
        box = createMessageOutbox({
            send: payload => messageApi.send(payload),
            canSend: () => getToken() === token && getBaseUrl() === base,
            onSent: message => { rememberLiveMessage(message); uni.$emit('outgoing-message-sent', message); uni.$emit('conversation-refresh'); },
        });
        outboxes.set(key, box);
        if (outboxes.size > 24) {
            for (const [oldKey, oldBox] of outboxes) {
                if (oldKey !== key && !oldBox.state.running && oldBox.state.entries.every(item => item.deliveryState === 'sent')) {
                    outboxes.delete(oldKey); if (outboxes.size <= 24) break;
                }
            }
        }
    }
    return box;
}
