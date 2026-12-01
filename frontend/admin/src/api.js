import { endSession, session } from './session.js';

async function request(path, { method = 'GET', body, signal, signedIn = true } = {}) {
    const headers = { Accept: 'application/json' };
    const token = signedIn ? session.value?.token : null;
    if (token) headers.Authorization = 'Bearer ' + token;
    const multipart = body instanceof FormData;
    if (body && !multipart) headers['Content-Type'] = 'application/json';

    const response = await fetch('/api/admin' + path, {
        method,
        headers,
        body: body ? multipart ? body : JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.success) return payload.data;

    const statusMessages = {
        401: signedIn ? '会话已过期，请重新登录' : '账号或密码错误，或该账号未获后台访问授权',
        403: '此账号没有管理台访问权限',
        429: '请求过于频繁，请稍后重试'
    };
    const message = payload?.message || statusMessages[response.status] || '操作未完成，请重试';
    if (token && token === session.value?.token && [401, 403].includes(response.status)) {
        endSession(message);
    }
    throw new Error(message);
}

export const administration = {
    feedback: (filters, signal) => request('/feedback?' + new URLSearchParams(filters), { signal }),
    handleFeedback: (id, body) => request('/feedback/' + encodeURIComponent(id), { method: 'PUT', body }),
    releases: (pageNumber, pageSize, signal) => request('/desktop-releases?' + new URLSearchParams({ pageNumber, pageSize }), { signal }),
    createRelease: (body) => request('/desktop-releases', { method: 'POST', body }),
    uploadRelease: (id, kind, file, signal) => {
        const body = new FormData(); body.append('file', file);
        return request('/desktop-releases/' + encodeURIComponent(id) + '/artifacts/' + kind, { method: 'POST', body, signal });
    },
    publishRelease: (id) => request('/desktop-releases/' + encodeURIComponent(id) + '/publish', { method: 'POST' }),
    withdrawRelease: (id) => request('/desktop-releases/' + encodeURIComponent(id) + '/withdraw', { method: 'POST' }),
    login: (body) => request('/auth/login', { method: 'POST', body, signedIn: false }),
    overview: (signal) => request('/overview', { signal }),
    directory: (kind, filters, signal) => request('/' + kind + '?' + new URLSearchParams(filters), { signal }),
    suspend: (id, body) => request('/users/' + encodeURIComponent(id) + '/suspension', { method: 'PUT', body }),
    async rename(kind, id, name) {
        const field = kind === 'users' ? 'nickname' : 'title';
        const result = await request('/' + kind + '/' + encodeURIComponent(id) + '/' + field, {
            method: 'PUT',
            body: { name }
        });
        if (!result.success) throw new Error(result.message || '保存失败');
        return result;
    }
};
