const { randomBytes } = require('node:crypto');
const { encryptedVideoSize, videoResponse } = require('./encrypted-video.cjs');

const scheme = 'im-video';
const guid = value => typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
class VideoResponseError extends Error {}

const mediaType = response => response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();

function readMetadata(response) {
    const type = mediaType(response);
    const size = Number(response.headers.get('content-length'));
    const tag = response.headers.get('etag') || '';
    if (!/^video\/[\w.+-]+$/.test(type || '') || !Number.isSafeInteger(size) || size < 1 ||
        !Number.isSafeInteger(encryptedVideoSize(size))) throw Error('服务器返回的视频信息无效');
    return { type, size, tag };
}

function checkDownloadResponse(response, info, offset) {
    if ([401, 403, 404, 410].includes(response.status)) throw new VideoResponseError('视频已撤回或不可用');
    if (response.status >= 500) throw Error('视频下载暂时中断');
    const length = response.headers.get('content-length');
    if (response.status !== (offset ? 206 : 200) || !response.body || mediaType(response) !== info.type ||
        (response.headers.get('etag') || '') !== info.tag || (length !== null && Number(length) !== info.size - offset) ||
        (offset && response.headers.get('content-range') !== `bytes ${offset}-${info.size - 1}/${info.size}`)) {
        throw new VideoResponseError('视频下载信息已变化，请重试');
    }
}

async function* downloadBytes(fetch, target, info, signal, idleTimeoutMs) {
    let offset = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        const idle = new AbortController();
        const requestSignal = AbortSignal.any([signal, idle.signal]);
        let timer, reader, response;
        const watch = () => {
            clearTimeout(timer);
            timer = setTimeout(() => idle.abort(), idleTimeoutMs);
        };
        const cancelRead = () => { void reader?.cancel().catch(() => {}); };
        try {
            watch();
            const headers = offset ? { Range: `bytes=${offset}-`, 'If-Range': info.tag } : undefined;
            response = await fetch(target, { headers, cache: 'no-store', redirect: 'error', signal: requestSignal });
            checkDownloadResponse(response, info, offset);
            reader = response.body.getReader();
            requestSignal.addEventListener('abort', cancelRead, { once: true });
            while (offset < info.size) {
                requestSignal.throwIfAborted();
                watch();
                const { done, value } = await reader.read();
                clearTimeout(timer);
                requestSignal.throwIfAborted();
                if (done) throw Error('视频下载暂时中断');
                if (offset + value.byteLength > info.size) throw new VideoResponseError('视频下载信息已变化，请重试');
                offset += value.byteLength;
                yield value;
            }
            return;
        } catch (error) {
            signal.throwIfAborted();
            if (error instanceof VideoResponseError) throw error;
            // Only append bytes from a verified version of the same resource.
            if (attempt || (offset && (!info.tag || info.tag.startsWith('W/')))) {
                throw Error(idle.signal.aborted ? '视频下载超时，请重试' : '视频下载中断，请重试');
            }
        } finally {
            clearTimeout(timer);
            requestSignal.removeEventListener('abort', cancelRead);
            if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
            else if (response?.body) await response.body.cancel().catch(() => {});
        }
    }
}

function createVideoPlayback({ fetch, validate, isActive, idleTimeoutMs = 30000 }) {
    const requests = new Map(), leases = new Map(), transfers = new Map();
    let backgroundVideo;

    function releaseBackgroundVideo() {
        backgroundVideo?.asset.release();
        backgroundVideo = undefined;
    }

    function close(view, keepForPlayback = false) {
        if (requests.get(view.id) !== view) return;
        requests.delete(view.id);
        leases.delete(view.lease);
        view.controller.abort();
        const transfer = view.transfer;
        transfer.views.delete(view);
        if (!transfer.views.size) {
            if (transfers.get(transfer.key) === transfer) transfers.delete(transfer.key);
            transfer.controller.abort();
            if (keepForPlayback && transfer.asset?.oversized && isActive(transfer.context)) {
                // Keep the last over-quota background download until its next authorized playback.
                releaseBackgroundVideo();
                backgroundVideo = { key: transfer.key, context: transfer.context, conversationId: view.conversationId, asset: transfer.asset };
            } else transfer.asset?.release();
        }
    }

    async function load(transfer, target, descriptor) {
        const { context, store, controller } = transfer;
        const signal = controller.signal;
        await validate(context);
        signal.throwIfAborted();
        transfer.revision = store.revision(descriptor.conversationId);
        function check() {
            signal.throwIfAborted();
            if (!isActive(context) || context.store !== store || store.revision(descriptor.conversationId) !== transfer.revision) {
                throw Error('原视频消息状态已变化');
            }
        }
        const head = await fetch(target, { method: 'HEAD', cache: 'no-store', redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
        check();
        if (!head.ok) {
            if ([404, 410].includes(head.status)) await store.removeVideo(descriptor);
            throw Error('视频不可访问或已撤回');
        }
        const info = { ...descriptor, ...readMetadata(head) };
        const cached = await store.acquireVideo(info);
        if (cached) {
            transfer.asset = cached;
        } else {
            check();
            const progress = (percent, received = 0) => {
                for (const view of transfer.views) view.progress(percent, received, info.size);
            };
            progress(0);
            transfer.asset = await store.saveVideo(info, downloadBytes(fetch, target, info, signal, idleTimeoutMs),
                transfer.revision, signal, progress);
        }
        try { check(); }
        catch (error) { transfer.asset.release(); throw error; }
        if (backgroundVideo?.key === transfer.key) releaseBackgroundVideo();
    }

    return {
        async prepare(context, requestId, descriptor, progress) {
            const { id, conversationId, url } = descriptor || {};
            if (!guid(requestId) || !guid(id) || !guid(conversationId) || requests.has(requestId) ||
                typeof url !== 'string' || url.length > 8192) throw Error('视频缓存请求无效');
            const target = new URL(url, context.origin);
            if (target.origin !== context.origin || target.username || target.password || target.search || target.hash ||
                !/^\/api\/messages\/media\/[a-zA-Z\d_.~-]+$/.test(target.pathname)) throw Error('视频缓存来源无效');

            const key = context.handle + ':' + conversationId + ':' + id;
            let transfer = transfers.get(key);
            if (!transfer) {
                transfer = { key, context, store: context.store, controller: new AbortController(), views: new Set() };
                transfers.set(key, transfer);
                const pending = transfer;
                transfer.task = Promise.resolve().then(() => load(pending, target.href, { id, conversationId })).finally(() => {
                    if (transfers.get(key) === pending) transfers.delete(key);
                });
            }
            const view = { id: requestId, conversationId, transfer, progress, controller: new AbortController() };
            requests.set(requestId, view);
            transfer.views.add(view);
            try {
                await transfer.task;
                view.controller.signal.throwIfAborted();
                view.lease = randomBytes(24).toString('hex');
                leases.set(view.lease, view);
                return { url: scheme + '://local/' + view.lease };
            } catch (error) {
                close(view);
                throw error;
            }
        },
        cancel(requestId, keepForPlayback) {
            const view = requests.get(requestId);
            if (view) close(view, keepForPlayback === true && !!view.lease);
        },
        revoke(context, conversationId) {
            if (backgroundVideo && backgroundVideo.context === context && (!conversationId || backgroundVideo.conversationId === conversationId)) releaseBackgroundVideo();
            for (const view of requests.values()) {
                if (view.transfer.context === context && (!conversationId || view.conversationId === conversationId)) close(view);
            }
        },
        serve(request) {
            const url = new URL(request.url);
            const view = leases.get(url.pathname.slice(1));
            if (!view || url.host !== 'local' || url.search || url.hash) return new Response(null, { status: 404 });
            if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
            const { context, store, revision, asset } = view.transfer;
            if ((request.initiatorOrigin !== undefined && request.initiatorOrigin !== context.origin) ||
                !isActive(context) || store !== context.store || store.revision(view.conversationId) !== revision) {
                return new Response(null, { status: 404 });
            }
            return videoResponse(request, asset, AbortSignal.any([request.signal, view.controller.signal]));
        }
    };
}

module.exports = { scheme, createVideoPlayback };
