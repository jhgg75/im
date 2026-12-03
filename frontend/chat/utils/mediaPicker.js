import { getClientType } from './clientSession.js';

let activeSelection;

export function supportsCameraCapture() {
    // Desktop file inputs ignore capture and open a file dialog instead.
    return getClientType() === 'mobile';
}

function chooseBrowserFiles(kind, options = {}) {
    if (activeSelection) return activeSelection;
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    input.className = 'im-file-picker';
    input.accept = kind === 'image' ? 'image/jpeg,image/png,image/gif,image/webp,.jpg,.jpeg,.png,.gif,.webp'
        : kind === 'video' ? 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm' : options.accept || '';
    const count = Math.max(1, Math.min(9, Number(options.count) || 1));
    input.multiple = count > 1;
    if (kind !== 'file' && supportsCameraCapture() && options.sourceType?.length === 1 && options.sourceType[0] === 'camera') {
        input.setAttribute('capture', 'environment');
    }
    let settled = false, blurred = false, focusTimer;
    const cleanup = () => {
        clearTimeout(focusTimer);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pagehide', cancel);
        window.removeEventListener('hashchange', cancel);
        input.remove();
        if (activeSelection === handle) activeSelection = null;
    };
    const fail = error => {
        if (settled) return;
        settled = true;
        cleanup();
        options.fail?.(error);
        options.complete?.(error);
    };
    const cancel = () => fail({ errMsg: `choose${kind}:fail cancel` });
    const onBlur = () => { blurred = true; };
    const onFocus = () => {
        if (!blurred || settled) return;
        // Legacy WebViews omit cancel. Give change time to arrive after focus returns.
        focusTimer = setTimeout(() => { if (!settled && !input.files?.length) cancel(); }, 500);
    };
    const handle = { cancel, get pending() { return !settled; } };
    activeSelection = handle;
    input.addEventListener('cancel', cancel, { once: true });
    input.addEventListener('change', () => {
        if (settled) return;
        const files = Array.from(input.files || []).slice(0, count);
        if (!files.length) return cancel();
        settled = true;
        cleanup();
        const urls = kind === 'file' ? [] : files.map(file => URL.createObjectURL(file));
        const remaining = new Set(urls);
        const result = {
            tempFiles: files,
            tempFilePaths: urls,
            tempFilePath: urls[0],
            release(url) {
                for (const value of url ? [url] : [...remaining]) {
                    if (remaining.delete(value)) URL.revokeObjectURL(value);
                }
            }
        };
        options.success?.(result);
        options.complete?.(result);
    }, { once: true });
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', cancel, { once: true });
    window.addEventListener('hashchange', cancel, { once: true });
    document.body.appendChild(input);
    try { input.click(); }
    catch { fail({ errMsg: '文件选择器未能打开，请重试' }); }
    return handle;
}

export function chooseImage(options) {
    // #ifdef H5
    return chooseBrowserFiles('image', options);
    // #endif
    // #ifndef H5
    return uni.chooseImage(options);
    // #endif
}

export function chooseVideo(options) {
    // #ifdef H5
    return chooseBrowserFiles('video', options);
    // #endif
    // #ifndef H5
    return uni.chooseVideo(options);
    // #endif
}

export function chooseFile(options) {
    // #ifdef H5
    return chooseBrowserFiles('file', options);
    // #endif
    // #ifndef H5
    return uni.chooseFile(options);
    // #endif
}
