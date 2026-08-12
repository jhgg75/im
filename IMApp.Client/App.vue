<script>
import signalr from './utils/signalr.js';
import { getToken } from './utils/request.js';
import { ensureNotificationPermission, notifyIncomingMessage } from './utils/notifications.js';

export default {
    onLaunch() {
        // #ifdef H5
        if (typeof document !== 'undefined' && (!document.title || document.title === 'undefined')) {
            document.title = 'IM即时通讯';
        }
        // #endif

        if (getToken()) {
            signalr.start().catch((error) => {
                console.error('初始化实时连接失败', error);
            });
        }

        ensureNotificationPermission().catch((error) => {
            console.error('通知权限初始化失败', error);
        });

        signalr.on('ReceiveMessage', this.handleGlobalMessage);
    },

    onUnload() {
        signalr.off('ReceiveMessage', this.handleGlobalMessage);
    },

    methods: {
        handleGlobalMessage(payload) {
            notifyIncomingMessage(payload).catch((error) => {
                console.error('系统通知发送失败', error);
            });
        }
    }
};
</script>

<style lang="scss">
:root {
    --wx-bg: #ededed;
    --wx-card: #ffffff;
    --wx-card-muted: #f7f7f7;
    --wx-line: #e5e5e5;
    --wx-line-soft: #f1f1f1;
    --wx-text: #191919;
    --wx-text-2: #5f5f5f;
    --wx-text-3: #8f8f8f;
    --wx-brand: #07c160;
    --wx-brand-deep: #06ad56;
    --wx-danger: #fa5151;
    --wx-shadow: 0 8rpx 24rpx rgba(0, 0, 0, 0.05);
    --wx-radius-xl: 28rpx;
    --wx-radius-lg: 22rpx;
    --wx-radius-md: 16rpx;
}

page {
    background: var(--wx-bg);
    color: var(--wx-text);
    font-family: 'PingFang SC', 'SF Pro Text', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
}

view,
text,
button,
input,
textarea,
scroll-view {
    box-sizing: border-box;
}

.safe-bottom {
    padding-bottom: env(safe-area-inset-bottom);
}

.wx-card {
    background: var(--wx-card);
    border: 1rpx solid rgba(0, 0, 0, 0.03);
    box-shadow: var(--wx-shadow);
}

.headline {
    color: var(--wx-text);
    font-weight: 600;
}

.muted {
    color: var(--wx-text-2);
}

.ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

button {
    border: 0;
    background: transparent;
    padding: 0;
    margin: 0;
    color: inherit;

    &::after {
        display: none;
    }
}
</style>
