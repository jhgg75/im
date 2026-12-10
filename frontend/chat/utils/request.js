import { clearConversationCache } from './conversationCache.js';
import { translateUi } from './i18n.js';
import { normalizeAvatarFields } from './avatarUrl.js';

const LOCAL_BASE_URL = import.meta.env.VITE_IM_API_URL || 'http://localhost:58034';
const PRODUCTION_BASE_URL = import.meta.env.VITE_IM_API_URL || '';
// #ifdef H5
const PRODUCTION_H5_BASE_URL = '';
// #endif
let productionBaseUrl = PRODUCTION_BASE_URL;
// #ifdef H5
productionBaseUrl = PRODUCTION_H5_BASE_URL;
// #endif
const DEFAULT_BASE_URL = process.env.NODE_ENV === 'production' ? productionBaseUrl : LOCAL_BASE_URL;
const BASE_URL_KEY = 'serverBaseUrl';
const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refreshToken';
const USER_INFO_KEY = 'userInfo';
const TIMEOUT = 30000;

let refreshingPromise = null;

function normalizeBaseUrl(url) {
    if (url === '') {
        return '';
    }

    return (url || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

export function shouldUseStoredBaseUrl(url) {
    return process.env.NODE_ENV !== 'production' || !url || /^https:\/\//i.test(url) || isSameOriginHttpTrial(url);
}

function isSameOriginHttpTrial(base) {
    return typeof window !== 'undefined' && window.__IMAPP_CONFIG__?.allowInsecureHttp === true &&
        window.location?.protocol === 'http:' && (!base || base === window.location.origin);
}

export function getDefaultBaseUrl() {
    const configuredBaseUrl = typeof window !== 'undefined' ? window.__IMAPP_CONFIG__?.baseUrl : undefined;
    return normalizeBaseUrl(configuredBaseUrl ?? DEFAULT_BASE_URL);
}

export function getBaseUrl() {
    const configuredBaseUrl = typeof window !== 'undefined' ? window.__IMAPP_CONFIG__?.baseUrl : undefined;
    const storedBaseUrl = uni.getStorageSync(BASE_URL_KEY);
    const defaultBaseUrl = normalizeBaseUrl(configuredBaseUrl ?? DEFAULT_BASE_URL);
    const shouldIgnoreStoredBaseUrl = !shouldUseStoredBaseUrl(storedBaseUrl);

    if (shouldIgnoreStoredBaseUrl) {
        uni.removeStorageSync(BASE_URL_KEY);
    }

    const base = shouldIgnoreStoredBaseUrl ? defaultBaseUrl : normalizeBaseUrl(storedBaseUrl || defaultBaseUrl);
    if (process.env.NODE_ENV === 'production' && !/^https:\/\//i.test(base)) {
        if (!isSameOriginHttpTrial(base) && (base || typeof window === 'undefined' || window.location?.protocol !== 'https:')) {
            throw new Error('请使用 HTTPS 访问 IM 服务');
        }
    }
    return base;
}

export function setBaseUrl(url) {
    uni.setStorageSync(BASE_URL_KEY, normalizeBaseUrl(url));
}

export function normalizeResponseAvatars(value) {
    const service = getBaseUrl() || (typeof window !== 'undefined' ? window.location?.origin : '');
    return normalizeAvatarFields(value, service);
}

export function getToken() {
    return uni.getStorageSync(TOKEN_KEY) || '';
}

export function setToken(token) {
    uni.setStorageSync(TOKEN_KEY, token || '');
}

export function getRefreshToken() {
    return uni.getStorageSync(REFRESH_TOKEN_KEY) || '';
}

export function setRefreshToken(token) {
    uni.setStorageSync(REFRESH_TOKEN_KEY, token || '');
}

export function getUserInfo() {
    const raw = uni.getStorageSync(USER_INFO_KEY);
    if (!raw) {
        return null;
    }

    if (typeof raw === 'object') {
        return normalizeResponseAvatars(raw);
    }

    try {
        return normalizeResponseAvatars(JSON.parse(raw));
    } catch (error) {
        console.error('解析用户信息失败', error);
        return null;
    }
}

export function setUserInfo(userInfo) {
    uni.setStorageSync(USER_INFO_KEY, JSON.stringify(normalizeResponseAvatars(userInfo || {})));
    uni.$emit('my-profile-changed');
}

export function clearAuth() {
    clearConversationCache();
    // #ifdef H5
    window.imDesktop?.closeImageViewer?.();
    window.imDesktop?.chatCache?.reset?.().catch(error => console.warn('关闭缓存会话失败', error.message));
    // #endif
    uni.removeStorageSync(TOKEN_KEY);
    uni.removeStorageSync(REFRESH_TOKEN_KEY);
    uni.removeStorageSync(USER_INFO_KEY);
    // #ifdef H5
    if (typeof window !== 'undefined') window.imDesktop?.setUnreadSummary?.(0, '');
    if (typeof window !== 'undefined') window.imDesktop?.setPendingFriends?.(0);
    // #endif
    uni.$emit('my-profile-changed');
}

export function showToast(title, icon = 'none') {
    uni.showToast({
        title: translateUi(title),
        icon,
        duration: 1800
    });
}

export function showLoading(options) {
    return uni.showLoading({ ...options, title: translateUi(options.title) });
}

export function showModal(options) {
    return uni.showModal({ ...options, title: translateUi(options.title), content: translateUi(options.content),
        confirmText: translateUi(options.confirmText || '确定'), cancelText: translateUi(options.cancelText || '取消') });
}

export function showActionSheet(options) {
    return uni.showActionSheet({ ...options, itemList: options.itemList.map(item => translateUi(item)) });
}

function redirectToLogin() {
    clearAuth();
    setTimeout(() => {
        uni.reLaunch({
            url: '/pages/login/login'
        });
    }, 120);
}

export function invalidateChatSession(message) {
    if (!getToken()) return;
    clearAuth();
    uni.setStorageSync('chat-session-notice', message);
    uni.$emit('chat-session-invalidated');
    uni.reLaunch({ url: '/pages/login/login' });
}

function buildAuthHeader(header = {}) {
    const requestHeader = {
        ...header
    };

    const token = getToken();
    if (token) {
        requestHeader.Authorization = `Bearer ${token}`;
    }

    return requestHeader;
}

function rawRequest(options) {
    return new Promise((resolve, reject) => {
        const { signal, ...parameters } = options;
        if (signal?.aborted) return reject(new Error('上传已取消'));
        const abort = () => { task.abort(); reject(new Error('上传已取消')); };
        const task = uni.request({
            timeout: TIMEOUT,
            ...parameters,
            success: resolve,
            fail: reject,
            complete: () => signal?.removeEventListener('abort', abort)
        });
        signal?.addEventListener('abort', abort, { once: true });
    });
}

function flattenErrorValues(value) {
    if (!value) {
        return [];
    }

    if (typeof value === 'string') {
        return value.trim() ? [value.trim()] : [];
    }

    if (Array.isArray(value)) {
        return value.flatMap((item) => flattenErrorValues(item));
    }

    if (typeof value === 'object') {
        return Object.values(value).flatMap((item) => flattenErrorValues(item));
    }

    return [];
}

function parsePayload(payload) {
    if (typeof payload !== 'string') {
        return payload;
    }

    try {
        return JSON.parse(payload);
    } catch (error) {
        return payload;
    }
}

function extractPlainTextError(text, fallback = '请求失败') {
    const raw = String(text || '').trim();
    if (!raw) {
        return fallback;
    }

    const firstLine = raw.split(/\r?\n/).find((line) => line.trim())?.trim() || '';
    const exceptionMatch = firstLine.match(/^(?:[\w.]+Exception):\s*(.+)$/);
    if (exceptionMatch?.[1]) {
        return exceptionMatch[1].trim();
    }

    const htmlTitleMatch = raw.match(/<title[^>]*>(.*?)<\/title>/i);
    if (htmlTitleMatch?.[1]) {
        return htmlTitleMatch[1].replace(/\s+/g, ' ').trim();
    }

    if (/ at\s+[\w.]+\(.*\)|--- End of stack trace|HEADERS\s*=+/i.test(raw)) {
        return fallback;
    }

    return firstLine.slice(0, 120) || fallback;
}

function getStatusMessage(statusCode, fallback = '请求失败') {
    const statusMap = {
        400: '请求参数有误',
        401: '登录已过期，请重新登录',
        403: '没有权限执行该操作',
        404: '接口或资源不存在',
        408: '请求超时，请稍后重试',
        409: '操作冲突，请刷新后重试',
        413: '上传内容过大',
        415: '文件类型不支持',
        422: '提交内容校验失败',
        429: '操作太频繁，请稍后再试',
        500: '服务器内部异常',
        502: '网关异常，请稍后重试',
        503: '服务暂不可用，请稍后重试',
        504: '服务响应超时，请稍后重试'
    };

    return statusMap[statusCode] || fallback;
}

function extractErrorMessage(payload, fallback = '请求失败', statusCode = 0) {
    const data = parsePayload(payload);

    if (!data) {
        return statusCode ? getStatusMessage(statusCode, fallback) : fallback;
    }

    if (typeof data === 'string') {
        return extractPlainTextError(data, statusCode ? getStatusMessage(statusCode, fallback) : fallback);
    }

    if (typeof data !== 'object') {
        return fallback;
    }

    const nestedMessage = data.data && typeof data.data === 'object'
        ? extractErrorMessage(data.data, '', statusCode)
        : '';

    const errorItems = flattenErrorValues(data.errors || data.Errors);
    const validationItems = flattenErrorValues(data.validationErrors || data.ValidationErrors);
    const detail = data.detail || data.Detail;
    const message = data.message || data.Message || data.error || data.Error || data.title || data.Title || nestedMessage;
    const merged = [...errorItems, ...validationItems].filter(Boolean);

    if (merged.length) {
        return merged.slice(0, 3).join('；');
    }

    if (message) {
        return String(message);
    }

    if (detail) {
        return String(detail);
    }

    return statusCode ? getStatusMessage(statusCode, fallback) : fallback;
}

function normalizeNetworkError(error) {
    const raw = String(error?.errMsg || error?.message || error || '');
    if (/timeout|timed out/i.test(raw)) {
        return '请求超时，请检查服务器是否正常运行';
    }

    if (/abort/i.test(raw)) {
        return '请求已取消';
    }

    if (/fail|failed|ECONNREFUSED|ERR_CONNECTION_REFUSED|ERR_NETWORK|NetworkError/i.test(raw)) {
        return `无法连接服务器：${getBaseUrl()}`;
    }

    return raw || `无法连接服务器：${getBaseUrl()}`;
}

async function refreshAccessToken() {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
        throw new Error('缺少刷新令牌');
    }

    if (!refreshingPromise) {
        refreshingPromise = rawRequest({
            url: `${getBaseUrl()}/api/auth/refresh-token`,
            method: 'POST',
            data: {
                refreshToken
            },
            header: {
                'Content-Type': 'application/json'
            }
        }).then((res) => {
            const payload = res.data;
            if (res.statusCode >= 200 && res.statusCode < 300 && payload?.success && payload.data) {
                setToken(payload.data.token);
                setRefreshToken(payload.data.refreshToken);
                return payload.data.token;
            }

            throw new Error(payload?.message || '刷新登录状态失败');
        }).finally(() => {
            refreshingPromise = null;
        });
    }

    return refreshingPromise;
}

async function baseRequest({
    url,
    method = 'GET',
    data,
    header = {},
    withAuth = true,
    retryOnUnauthorized = true,
    responseType = 'text',
    timeout = TIMEOUT,
    signal
}) {
    const requestHeader = {
        'Content-Type': 'application/json',
        ...header
    };

    if (withAuth) {
        const token = getToken();
        if (token) {
            requestHeader.Authorization = `Bearer ${token}`;
        }
    }

    let response;

    try {
        response = await rawRequest({
            url: url.startsWith('http') ? url : `${getBaseUrl()}${url}`,
            method,
            data,
            header: requestHeader,
            responseType,
            timeout,
            signal
        });
    } catch (error) {
        if (signal?.aborted) throw new Error('上传已取消');
        console.error('网络请求失败', error);
        throw new Error(normalizeNetworkError(error));
    }

    const { statusCode } = response;
    const payload = parsePayload(response.data);

    if (withAuth && statusCode === 403 && ['account_suspended', 'session_revoked', 'session_replaced'].includes(payload?.code)) {
        invalidateChatSession(payload.message);
        throw new Error(payload.message);
    }

    if (statusCode === 401 && withAuth && retryOnUnauthorized) {
        try {
            await refreshAccessToken();
            return await baseRequest({
                url,
                method,
                data,
                header,
                withAuth,
                responseType,
                timeout,
                signal,
                retryOnUnauthorized: false
            });
        } catch (error) {
            redirectToLogin();
            throw error;
        }
    }

    if (statusCode < 200 || statusCode >= 300) {
        const failure = new Error(extractErrorMessage(payload, getStatusMessage(statusCode), statusCode));
        failure.statusCode = statusCode;
        throw failure;
    }

    if (payload && typeof payload === 'object' && 'success' in payload) {
        if (!payload.success) {
            throw new Error(extractErrorMessage(payload, '请求失败', statusCode));
        }

        if (payload.data && typeof payload.data === 'object' && 'success' in payload.data && !payload.data.success) {
            throw new Error(extractErrorMessage(payload.data, extractErrorMessage(payload, '请求失败', statusCode), statusCode));
        }

        return normalizeResponseAvatars(payload.data);
    }

    return normalizeResponseAvatars(payload);
}

export const request = {
    downloadFile(url) {
        return new Promise((resolve, reject) => uni.downloadFile({
            url: url.startsWith('http') ? url : `${getBaseUrl()}${url}`,
            timeout: 120000,
            success: response => response.statusCode === 200
                ? resolve(response.tempFilePath)
                : reject(new Error(getStatusMessage(response.statusCode, '下载失败'))),
            fail: error => reject(new Error(normalizeNetworkError(error)))
        }));
    },
    get(url, data = {}, options = {}) {
        return baseRequest({
            url,
            method: 'GET',
            data,
            ...options
        });
    },

    post(url, data = {}, options = {}) {
        return baseRequest({
            url,
            method: 'POST',
            data,
            ...options
        });
    },

    put(url, data = {}, options = {}) {
        return baseRequest({
            url,
            method: 'PUT',
            data,
            ...options
        });
    },

    delete(url, data = {}, options = {}) {
        return baseRequest({
            url,
            method: 'DELETE',
            data,
            ...options
        });
    },

    upload(url, filePath, name = 'file', formData = {}, options = {}) {
        const retryOnUnauthorized = options.retryOnUnauthorized !== false;

        return new Promise((resolve, reject) => {
            uni.uploadFile({
                url: url.startsWith('http') ? url : `${getBaseUrl()}${url}`,
                filePath,
                name,
                formData,
                timeout: options.timeout || TIMEOUT,
                header: buildAuthHeader(options.header),
                success: async (response) => {
                    const payload = parsePayload(response.data);

                    if (response.statusCode === 401 && retryOnUnauthorized) {
                        try {
                            await refreshAccessToken();
                            resolve(await request.upload(url, filePath, name, formData, {
                                ...options,
                                retryOnUnauthorized: false
                            }));
                        } catch (error) {
                            redirectToLogin();
                            reject(error);
                        }
                        return;
                    }

                    if (response.statusCode < 200 || response.statusCode >= 300) {
                        reject(new Error(extractErrorMessage(payload, getStatusMessage(response.statusCode, '上传失败'), response.statusCode)));
                        return;
                    }

                    if (payload && typeof payload === 'object' && 'success' in payload) {
                        if (!payload.success) {
                            reject(new Error(extractErrorMessage(payload, '上传失败', response.statusCode)));
                            return;
                        }

                        if (payload.data && typeof payload.data === 'object' && 'success' in payload.data && !payload.data.success) {
                            reject(new Error(extractErrorMessage(payload.data, extractErrorMessage(payload, '上传失败', response.statusCode), response.statusCode)));
                            return;
                        }

                        resolve(normalizeResponseAvatars(payload.data));
                        return;
                    }

                    resolve(normalizeResponseAvatars(payload));
                },
                fail: (error) => reject(new Error(normalizeNetworkError(error)))
            });
        });
    },

    async uploadBlob(url, file, name = 'file', formData = {}, options = {}) {
        if (typeof FormData === 'undefined' || typeof fetch === 'undefined') {
            throw new Error('当前环境不支持粘贴文件上传');
        }

        const body = new FormData();
        Object.keys(formData || {}).forEach((key) => body.append(key, formData[key]));
        body.append(name, file, file.name || 'clipboard-image.png');

        const controller = new AbortController();
        const abort = () => controller.abort();
        if (options.signal?.aborted) throw new Error('上传已取消');
        options.signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => controller.abort(), options.timeout || 180000);
        let response;
        try {
            const target = url.startsWith('http') ? url : `${getBaseUrl()}${url}`;
            response = options.onProgress && typeof XMLHttpRequest !== 'undefined' ? await new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                const cancel = () => xhr.abort();
                xhr.open('POST', target);
                Object.entries(buildAuthHeader(options.header)).forEach(([key, value]) => xhr.setRequestHeader(key, value));
                xhr.upload.onprogress = event => {
                    if (event.lengthComputable) options.onProgress(Math.min(file.size, Math.floor(event.loaded / event.total * file.size)), file.size);
                };
                const finish = callback => { controller.signal.removeEventListener('abort', cancel); callback(); };
                xhr.onload = () => finish(() => resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, json: async () => JSON.parse(xhr.responseText) }));
                xhr.onerror = () => finish(() => reject(new Error('文件上传失败，请检查网络')));
                xhr.onabort = () => finish(() => reject(new Error('上传已取消')));
                controller.signal.addEventListener('abort', cancel, { once: true });
                if (controller.signal.aborted) return cancel();
                xhr.send(body);
            }) : await fetch(target, {
                method: 'POST',
                headers: buildAuthHeader(options.header),
                body,
                signal: controller.signal
            });
        } catch (error) {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', abort);
            if (options.signal?.aborted) throw new Error('上传已取消');
            if (controller.signal.aborted) throw new Error('文件上传超时，请检查网络后重试');
            console.error('文件上传失败', error);
            throw new Error(normalizeNetworkError(error));
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch (error) {
            if (controller.signal.aborted) throw new Error('文件上传超时，请检查网络后重试');
            throw new Error('上传响应解析失败');
        } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }

        if (response.status === 401 && options.retryOnUnauthorized !== false) {
            try {
                await refreshAccessToken();
                return await request.uploadBlob(url, file, name, formData, { ...options, retryOnUnauthorized: false });
            } catch (error) {
                redirectToLogin();
                throw error;
            }
        }
        if (response.status === 401) {
            redirectToLogin();
            throw new Error('登录已过期');
        }

        if (!response.ok) {
            throw new Error(extractErrorMessage(payload, getStatusMessage(response.status, '上传失败'), response.status));
        }

        if (payload && typeof payload === 'object' && 'success' in payload) {
            if (!payload.success) {
                throw new Error(extractErrorMessage(payload, '上传失败', response.status));
            }

            return normalizeResponseAvatars(payload.data);
        }

        return normalizeResponseAvatars(payload);
    }
};

export default request;
