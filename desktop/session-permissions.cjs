const { isSameOrigin } = require('./server-url.cjs');

function configureSessionPermissions({ session, dialog, getWindow, getOrigin, development = false }) {
    let microphoneOrigin = '';
    let pendingMicrophone;

    function trustedFrame(requester, origin, details) {
        const target = getWindow();
        const activeOrigin = getOrigin();
        return !!target && !target.isDestroyed() && requester === target.webContents &&
            !requester.isDestroyed() && details?.isMainFrame === true &&
            isSameOrigin(requester.getURL(), activeOrigin) && isSameOrigin(origin, activeOrigin) &&
            (!details.requestingUrl || isSameOrigin(details.requestingUrl, activeOrigin)) &&
            (!details.securityOrigin || isSameOrigin(details.securityOrigin, activeOrigin));
    }

    function secureMicrophoneOrigin() {
        try {
            const origin = new URL(getOrigin());
            return origin.protocol === 'https:' || (development && origin.protocol === 'http:' &&
                ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname));
        } catch { return false; }
    }

    session.setPermissionCheckHandler((requester, permission, origin, details) => {
        if (!trustedFrame(requester, origin, details)) return false;
        if (permission === 'notifications') return true;
        return permission === 'media' && details.mediaType === 'audio' && secureMicrophoneOrigin() &&
            microphoneOrigin === getOrigin();
    });

    session.setPermissionRequestHandler((requester, permission, callback, details) => {
        if (!trustedFrame(requester, details?.requestingUrl, details)) { callback(false); return; }
        if (permission === 'notifications') { callback(true); return; }
        if (permission !== 'media' || !secureMicrophoneOrigin() ||
            details.mediaTypes?.length !== 1 || details.mediaTypes[0] !== 'audio') {
            callback(false);
            return;
        }
        const origin = getOrigin();
        if (microphoneOrigin === origin) { callback(true); return; }
        if (!pendingMicrophone || pendingMicrophone.origin !== origin) {
            const prompt = { origin };
            pendingMicrophone = prompt;
            prompt.result = Promise.resolve().then(() => dialog.showMessageBox(getWindow(), {
                type: 'question', title: '麦克风权限', message: '允许 IM 使用麦克风吗？',
                detail: '仅用于录制您主动发送的语音消息。本次启动期间有效。',
                buttons: ['允许', '不允许'], defaultId: 0, cancelId: 1, noLink: true
            })).then(result => result.response === 0, () => false).finally(() => {
                if (pendingMicrophone === prompt) pendingMicrophone = undefined;
            });
        }
        pendingMicrophone.result.then(allowed => {
            const valid = allowed && getOrigin() === origin &&
                trustedFrame(requester, details.requestingUrl, details) && secureMicrophoneOrigin();
            if (valid) microphoneOrigin = origin;
            callback(valid);
        });
    });
}

module.exports = { configureSessionPermissions };
