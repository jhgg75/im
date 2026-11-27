// Device family is independent from viewport width: resizing a PC browser changes only its UI.
export function getClientType() {
    // #ifdef H5
    if (typeof navigator !== 'undefined') {
        if (navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'mobile';
        return 'pc';
    }
    // #endif
    const info = uni.getSystemInfoSync();
    return /android|ios|iphone|ipad/i.test(`${info.platform || ''} ${info.system || ''}`) ? 'mobile' : 'pc';
}

export function tokenSessionId(token) {
    try {
        const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const bytes = new Uint8Array(uni.base64ToArrayBuffer(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
        const value = JSON.parse(decodeURIComponent(Array.from(bytes, byte => '%' + byte.toString(16).padStart(2, '0')).join('')));
        return String(value.im_client_session || '').replace(/-/g, '').toLowerCase();
    } catch { return ''; }
}
