import { createClientId } from './clientId.js';
import { tokenSessionId } from './clientSession.js';
import { openChatEnvelope } from './chatWire.js';
import { getBaseUrl, getToken, getUserInfo, request } from './request.js';

const UPLOAD_ROUTE = '/api/messages/upload/chunks';
const sessions = new WeakMap();
export const CHUNKED_UPLOAD_THRESHOLD = 8 * 1024 * 1024;

function currentScope() {
    const user = getUserInfo();
    const token = getToken();
    return token ? `${getBaseUrl()}:${user?.id || user?.userId}:${tokenSessionId(token)}` : '';
}

async function retryTransient(action, ensureActive) {
    for (let attempt = 0; ; attempt++) {
        ensureActive();
        try { return await action(); }
        catch (error) {
            const status = error.statusCode;
            const retry = status == null || status === 408 || status === 429 || status >= 500;
            if (!retry || attempt === 2) throw error;
            await new Promise(resolve => setTimeout(resolve, 450 * (attempt + 1)));
        }
    }
}

function checkProgress(progress, size, partSize) {
    const { nextPart, receivedBytes } = progress || {};
    if (!Number.isSafeInteger(partSize) || partSize < 1 || partSize > 4 * 1024 * 1024 ||
        !Number.isSafeInteger(nextPart) || nextPart < 0 || nextPart > Math.ceil(size / partSize) ||
        receivedBytes !== Math.min(size, nextPart * partSize)) {
        throw Error('服务器返回的分片进度无效');
    }
}

export async function uploadInParts(file, asFile, { contentType, onProgress, signal, isActive = () => true } = {}) {
    const scope = currentScope();
    const ensureActive = () => {
        if (signal?.aborted || !isActive()) throw Error('文件发送已取消');
        if (!scope || scope !== currentScope()) throw Error('账号已切换，请重新选择文件');
    };
    let session = sessions.get(file);
    if (!session || session.scope !== scope || session.asFile !== asFile) {
        session = { id: createClientId(), scope, asFile };
        sessions.set(file, session);
    }
    const start = () => request.post(UPLOAD_ROUTE, {
        uploadId: session.id, fileName: file.name || 'attachment.bin', contentType: contentType || file.type,
        size: file.size, asFile
    }, { signal });
    let progress = await retryTransient(start, ensureActive);
    const partSize = progress?.partSize;
    checkProgress(progress, file.size, partSize);
    onProgress?.(progress.receivedBytes, file.size);
    const route = `${UPLOAD_ROUTE}/${session.id}`;
    while (progress.receivedBytes < file.size) {
        ensureActive();
        const part = progress.nextPart;
        const bytes = await file.slice(progress.receivedBytes, progress.receivedBytes + partSize).arrayBuffer();
        progress = await retryTransient(() => request.put(`${route}/${part}`, bytes, {
            header: { 'Content-Type': 'application/octet-stream' }, timeout: 120_000, signal
        }), ensureActive);
        checkProgress(progress, file.size, partSize);
        if (progress.nextPart <= part) throw Error('服务器未确认分片，请重试');
        onProgress?.(progress.receivedBytes, file.size);
    }
    const envelope = await retryTransient(() => request.post(`${route}/complete`, {}, { timeout: 600_000, signal }), ensureActive);
    ensureActive();
    const upload = await openChatEnvelope('upload', envelope);
    if (!upload?.mediaReference || upload.fileSize !== file.size) throw Error('文件校验失败，请重新上传');
    return upload;
}
