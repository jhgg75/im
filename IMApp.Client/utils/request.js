const LOCAL_BASE_URL = 'http://localhost:58034';
const PRODUCTION_BASE_URL = 'http://1.117.66.143:58034';
const DEFAULT_BASE_URL = process.env.NODE_ENV === 'production' ? PRODUCTION_BASE_URL : LOCAL_BASE_URL;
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

function isLocalDevBaseUrl(url) {
    return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i.test(url || '');
}

export function shouldUseStoredBaseUrl(url) {
    return !(process.env.NODE_ENV === 'production' && isLocalDevBaseUrl(url));
}

export function getDefaultBaseUrl() {
    const configuredBaseUrl = typeof window !== 'undefined' ? window.__IMAPP_CONFIG__?.baseUrl : undefined;
    return normalizeBaseUrl(configuredBaseUrl ?? DEFAULT_BASE_URL);
}

export function getBaseUrl() {
    const configuredBaseUrl = typeof window !== 'undefined' ? window.__IMAPP_CONFIG__?.baseUrl : undefined;
    const storedBaseUrl = uni.getStorageSync(BASE_URL_KEY);
    const defaultBaseUrl = normalizeBaseUrl(configuredBaseUrl ?? DEFAULT_BASE_URL);
    const shouldIgnoreStoredBaseUrl = defaultBaseUrl && !shouldUseStoredBaseUrl(storedBaseUrl);

    if (shouldIgnoreStoredBaseUrl) {
        uni.removeStorageSync(BASE_URL_KEY);
        return defaultBaseUrl;
    }

    return normalizeBaseUrl(storedBaseUrl || configuredBaseUrl || DEFAULT_BASE_URL);
}

export function setBaseUrl(url) {
    uni.setStorageSync(BASE_URL_KEY, normalizeBaseUrl(url));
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
        return raw;
    }

    try {
        return JSON.parse(raw);
    } catch (error) {
        console.error('解析用户信息失败', error);
        return null;
    }
}

export function setUserInfo(userInfo) {
    uni.setStorageSync(USER_INFO_KEY, JSON.stringify(userInfo || {}));
}

export function clearAuth() {
    uni.removeStorageSync(TOKEN_KEY);
    uni.removeStorageSync(REFRESH_TOKEN_KEY);
    uni.removeStorageSync(USER_INFO_KEY);
}

export function showToast(title, icon = 'none') {
    uni.showToast({
        title,
        icon,
        duration: 1800
    });
}

function redirectToLogin() {
    clearAuth();
    setTimeout(() => {
        uni.reLaunch({
            url: '/pages/login/login'
        });
    }, 120);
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
        uni.request({
            timeout: TIMEOUT,
            ...options,
            success: resolve,
            fail: reject
        });
    });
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
    retryOnUnauthorized = true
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
            header: requestHeader
        });
    } catch (error) {
        console.error('网络请求失败', error);
        throw new Error('网络连接失败，请检查后端服务地址');
    }

    const { statusCode, data: payload } = response;

    if (statusCode === 401 && withAuth && retryOnUnauthorized) {
        try {
            await refreshAccessToken();
            return await baseRequest({
                url,
                method,
                data,
                header,
                withAuth,
                retryOnUnauthorized: false
            });
        } catch (error) {
            redirectToLogin();
            throw error;
        }
    }

    if (statusCode < 200 || statusCode >= 300) {
        throw new Error(payload?.message || '请求失败');
    }

    if (payload && typeof payload === 'object' && 'success' in payload) {
        if (!payload.success) {
            throw new Error(payload.message || '请求失败');
        }

        if (payload.data && typeof payload.data === 'object' && 'success' in payload.data && !payload.data.success) {
            throw new Error(payload.data.message || payload.message || '请求失败');
        }

        return payload.data;
    }

    return payload;
}

export const request = {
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
                timeout: TIMEOUT,
                header: buildAuthHeader(options.header),
                success: async (response) => {
                    let payload = response.data;

                    if (typeof payload === 'string') {
                        try {
                            payload = JSON.parse(payload);
                        } catch (error) {
                            reject(new Error('上传响应解析失败'));
                            return;
                        }
                    }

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
                        reject(new Error(payload?.message || '上传失败'));
                        return;
                    }

                    if (payload && typeof payload === 'object' && 'success' in payload) {
                        if (!payload.success) {
                            reject(new Error(payload.message || '上传失败'));
                            return;
                        }

                        if (payload.data && typeof payload.data === 'object' && 'success' in payload.data && !payload.data.success) {
                            reject(new Error(payload.data.message || payload.message || '上传失败'));
                            return;
                        }

                        resolve(payload.data);
                        return;
                    }

                    resolve(payload);
                },
                fail: () => reject(new Error('头像上传失败，请检查网络连接'))
            });
        });
    },

    async uploadBlob(url, file, name = 'file', formData = {}) {
        if (typeof FormData === 'undefined' || typeof fetch === 'undefined') {
            throw new Error('当前环境不支持粘贴文件上传');
        }

        const body = new FormData();
        Object.keys(formData || {}).forEach((key) => body.append(key, formData[key]));
        body.append(name, file, file.name || 'clipboard-image.png');

        let response;
        try {
            response = await fetch(url.startsWith('http') ? url : `${getBaseUrl()}${url}`, {
                method: 'POST',
                headers: buildAuthHeader(),
                body
            });
        } catch (error) {
            console.error('文件上传失败', error);
            throw new Error('上传失败，请检查网络连接');
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch (error) {
            throw new Error('上传响应解析失败');
        }

        if (response.status === 401) {
            redirectToLogin();
            throw new Error('登录已过期');
        }

        if (!response.ok) {
            throw new Error(payload?.message || '上传失败');
        }

        if (payload && typeof payload === 'object' && 'success' in payload) {
            if (!payload.success) {
                throw new Error(payload.message || '上传失败');
            }

            return payload.data;
        }

        return payload;
    }
};

export default request;
