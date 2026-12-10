const { randomBytes } = require('node:crypto');
const { encryptedVideoSize, videoResponse } = require('./encrypted-video.cjs');

const scheme = 'im-video';
const guid = value => typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

function readMetadata(response) {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const size = Number(response.headers.get('content-length'));
    const tag = response.headers.get('etag') || '';
    if (!/^video\/[\w.+-]+$/.test(type || '') || !Number.isSafeInteger(size) || size < 1 ||
        !Number.isSafeInteger(encryptedVideoSize(size))) throw Error('服务器返回的视频信息无效');
    return { type, size, tag };
}

function createVideoPlayback({ fetch, validate, isActive }) {
    const requests = new Map(), leases = new Map(), transfers = new Map();

    function close(view) {
        if (requests.get(view.id) !== view) return;
        requests.delete(view.id);
        leases.delete(view.lease);
        view.controller.abort();
        const transfer = view.transfer;
        transfer.views.delete(view);
        if (!transfer.views.size) {
            if (transfers.get(transfer.key) === transfer) transfers.delete(transfer.key);
            transfer.controller.abort();
            transfer.asset?.release();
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
            const response = await fetch(target, { cache: 'no-store', redirect: 'error', signal });
            try {
                if (response.status !== 200 || !response.body) throw Error('视频下载失败，请重试');
                const current = readMetadata(response);
                if (current.size !== info.size || current.type !== info.type || current.tag !== info.tag) throw Error('视频已变化，请重新打开');
                transfer.asset = await store.saveVideo(info, response.body, transfer.revision, signal, percent => {
                    for (const view of transfer.views) view.progress(percent);
                });
            } finally {
                if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
            }
        }
        try { check(); }
        catch (error) { transfer.asset.release(); throw error; }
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
        cancel(requestId) {
            const view = requests.get(requestId);
            if (view) close(view);
        },
        revoke(context, conversationId) {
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
