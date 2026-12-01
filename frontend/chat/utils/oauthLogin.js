import { getBaseUrl } from './request.js';

const key = 'im-oauth-login-flow';

export function rememberOAuthFlow(flow) {
    // #ifdef H5
    window.sessionStorage.setItem(key, JSON.stringify({ ...flow, server: getBaseUrl() }));
    // #endif
}

export function pendingOAuthFlow() {
    // #ifdef H5
    try {
        const flow = JSON.parse(window.sessionStorage.getItem(key) || 'null');
        if (flow && ['github', 'gitee'].includes(flow.provider) && flow.server === getBaseUrl() && /^[\w-]{43}$/.test(flow.ticket) && /^[\w-]{43}$/.test(flow.secret) && Date.parse(flow.expiresAt) > Date.now()) return flow;
        forgetOAuthFlow();
    } catch { forgetOAuthFlow(); }
    // #endif
    return null;
}

export function forgetOAuthFlow() {
    // #ifdef H5
    try { window.sessionStorage.removeItem(key); } catch { /* A browser may disable session storage. */ }
    // #endif
}

export function prepareOAuthWindow() {
    // #ifdef H5
    if (!window.imDesktop) {
        const popup = window.open('about:blank', '_blank');
        if (popup) popup.opener = null;
        return popup;
    }
    // #endif
    return null;
}

export function openOAuthAuthorization(flow, popup) {
    // #ifdef H5
    const target = new URL(flow.authorizationUrl);
    const server = new URL(getBaseUrl() || window.location.origin);
    if (target.origin !== server.origin || !['github', 'gitee'].includes(flow.provider) || target.pathname !== `/api/auth/${flow.provider}/authorize` || target.username || target.password ||
        target.searchParams.get('ticket') !== flow.ticket) throw Error('第三方授权地址无效，请重新登录');
    if (window.imDesktop) {
        window.open(target.href, '_blank', 'noopener');
    } else if (popup && !popup.closed) {
        popup.location.replace(target.href);
    } else {
        // Session-scoped handoff survives mobile popup blocking and browser back/return.
        window.location.assign(target.href);
    }
    return;
    // #endif
    // #ifdef APP-PLUS
    plus.runtime.openURL(flow.authorizationUrl);
    return;
    // #endif
    throw Error('请在浏览器或 IM 客户端使用第三方登录');
}
