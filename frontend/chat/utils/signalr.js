import { getBaseUrl, getToken } from './request.js';
import { ensureChatRetention, lockChatHistory, filterRetainedMessages } from './chatRetention.js';
import { normalizeChatMessage, openChatEnvelope } from './chatWire.js';
import { resetLiveHistory, rememberLiveMessage, rememberMessageRecall, invalidateLiveConversation, cacheReceivedFiles } from './desktopCache.js';

class SignalRManager {
    constructor() {
        this.connection = null;
        this.started = false;
        this.listeners = new Map();
        this.startPromise = null;
    }

    async ensureConnection() {
        if (this.connection) {
            return this.connection;
        }

        const signalR = await import('@microsoft/signalr');
        const hubUrl = `${getBaseUrl()}/hubs/chat`;

        this.connection = new signalR.HubConnectionBuilder()
            .withUrl(hubUrl, {
                accessTokenFactory: () => getToken()
            })
            .withAutomaticReconnect([0, 1500, 4000, 8000])
            .configureLogging(signalR.LogLevel.Warning)
            .build();

        this.bindCoreEvents();
        return this.connection;
    }

    bindCoreEvents() {
        this.connection.on('ReceiveMessage', async (envelope) => {
            try {
                const message = normalizeChatMessage(await openChatEnvelope('realtime', envelope));
                await ensureChatRetention();
                if (!filterRetainedMessages([message]).length) return;
                rememberLiveMessage(message);
                cacheReceivedFiles([message]);
                this.emit('ReceiveMessage', message);
            } catch (error) {
                console.error('实时消息解密失败', error);
                resetLiveHistory();
            }
        });
        this.connection.on('AccountSuspended', (payload) => { resetLiveHistory(); this.emit('AccountSuspended', payload); });
        this.connection.on('SessionReplaced', (payload) => { resetLiveHistory(); this.emit('SessionReplaced', payload); });
        this.connection.on('MessageRecalled', (payload) => { rememberMessageRecall(payload); this.emit('MessageRecalled', payload); });
        this.connection.on('MessageUploadProgress', payload => this.emit('MessageUploadProgress', payload));
        this.connection.on('ChatHistoryRetentionChanged', () => {
            lockChatHistory();
            void ensureChatRetention(true).catch(error => console.error('同步聊天清理规则失败', error.message));
        });
        this.connection.on('ConversationRead', (payload) => {
            this.emit('ConversationRead', payload);
            uni.$emit('conversation-refresh', payload);
        });
        this.connection.on('FriendRequestChanged', (payload) => this.emit('FriendRequestChanged', payload));
        this.connection.on('StickerSelectionChanged', payload => { uni.$emit('sticker-library-changed', payload); });
        this.connection.on('ConversationChanged', (payload) => {
            invalidateLiveConversation(payload.conversationId);
            this.emit('ConversationChanged', payload);
            uni.$emit('conversation-refresh', payload);
        });
        this.connection.on('MomentNotificationChanged', (payload) => {
            this.emit('MomentNotificationChanged', payload);
            uni.$emit('moments-notification-refresh', payload);
        });
        this.connection.on('MomentFeedChanged', payload => this.emit('MomentFeedChanged', payload));
        this.connection.on('SystemAnnouncementsChanged', () => this.emit('SystemAnnouncementsChanged'));

        this.connection.onreconnected(async () => {
            this.started = true;
            try {
                await ensureChatRetention(true);
                resetLiveHistory(true);
                this.emit('Reconnected');
            } catch (error) { lockChatHistory(); console.error('重连后校验聊天缓存失败', error.message); }
        });

        this.connection.onclose(() => {
            this.started = false;
            lockChatHistory();
            resetLiveHistory();
            this.emit('Closed');
        });
        this.connection.onreconnecting(() => {
            lockChatHistory();
            resetLiveHistory();
            this.emit('Reconnecting');
        });
    }

    async start() {
        if (this.started || !getToken()) {
            return;
        }

        if (!this.startPromise) {
            this.startPromise = this.ensureConnection()
                .then((connection) => connection.start())
                .then(async () => { this.started = true; await ensureChatRetention(true); resetLiveHistory(true); })
                .finally(() => { this.startPromise = null; });
        }

        await this.startPromise;
    }

    async stop() {
        lockChatHistory();
        resetLiveHistory();
        await this.startPromise?.catch(() => {});
        if (this.connection) {
            await this.connection.stop();
            this.started = false;
            this.connection = null;
        }
    }

    async reportUploadProgress(payload) {
        await this.start();
        if (!this.started) throw new Error('实时连接已断开，请重试');
        return this.connection.invoke('ReportUploadProgress', payload);
    }

    on(eventName, callback) {
        if (!this.listeners.has(eventName)) {
            this.listeners.set(eventName, new Set());
        }

        this.listeners.get(eventName).add(callback);
    }

    off(eventName, callback) {
        if (!this.listeners.has(eventName)) {
            return;
        }

        this.listeners.get(eventName).delete(callback);
    }

    emit(eventName, payload) {
        const handlers = this.listeners.get(eventName);
        if (!handlers) {
            return;
        }

        handlers.forEach((handler) => {
            try {
                handler(payload);
            } catch (error) {
                console.error(`SignalR 事件 ${eventName} 处理失败`, error);
            }
        });
    }
}

const signalr = new SignalRManager();

export default signalr;
