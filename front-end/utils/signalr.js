import { getBaseUrl, getToken } from './request.js';

class SignalRManager {
    constructor() {
        this.connection = null;
        this.started = false;
        this.listeners = new Map();
        this.joinedConversations = new Set();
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
        this.connection.on('ReceiveMessage', (payload) => this.emit('ReceiveMessage', payload));
        this.connection.on('MessageRecalled', (payload) => this.emit('MessageRecalled', payload));
        this.connection.on('ConversationChanged', (payload) => {
            this.emit('ConversationChanged', payload);
            uni.$emit('conversation-refresh', payload);
        });
        this.connection.on('MomentNotificationChanged', (payload) => {
            this.emit('MomentNotificationChanged', payload);
            uni.$emit('moments-notification-refresh', payload);
        });

        this.connection.onreconnected(async () => {
            this.started = true;

            for (const conversationId of this.joinedConversations) {
                try {
                    await this.connection.invoke('JoinConversation', conversationId);
                } catch (error) {
                    console.error('重连后重新加入会话失败', error);
                }
            }

            this.emit('Reconnected');
        });

        this.connection.onclose(() => {
            this.started = false;
            this.emit('Closed');
        });
    }

    async start() {
        await this.ensureConnection();

        if (this.started) {
            return;
        }

        if (!getToken()) {
            return;
        }

        await this.connection.start();
        this.started = true;
    }

    async stop() {
        if (!this.connection) {
            return;
        }

        await this.connection.stop();
        this.started = false;
        this.joinedConversations.clear();
        this.connection = null;
    }

    async joinConversation(conversationId) {
        if (!conversationId) {
            return;
        }

        await this.start();
        await this.connection.invoke('JoinConversation', conversationId);
        this.joinedConversations.add(conversationId);
    }

    async leaveConversation(conversationId) {
        if (!this.connection || !this.started || !conversationId) {
            return;
        }

        await this.connection.invoke('LeaveConversation', conversationId);
        this.joinedConversations.delete(conversationId);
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
