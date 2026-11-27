const { isIP } = require('node:net');

function normalizeServerUrl(value, development = false, allowInsecureHttp = false) {
    if (typeof value !== 'string' || value.length > 2048) throw new Error('请输入有效的服务器地址');
    let url;
    try { url = new URL(value.trim()); } catch { throw new Error('请输入完整的 HTTPS 地址'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (allowInsecureHttp || (development && local)))) {
        throw new Error('服务器地址必须使用 HTTPS');
    }
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
        throw new Error('请输入站点根地址，不包含账号、路径或参数');
    }
    if (!url.hostname || (!isIP(url.hostname) && url.hostname.includes('*'))) throw new Error('服务器地址无效');
    return url.origin;
}

function isSameOrigin(value, origin) {
    try { return new URL(value).origin === origin; } catch { return false; }
}

module.exports = { normalizeServerUrl, isSameOrigin };
