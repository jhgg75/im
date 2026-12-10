const videoTypes = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm' };
export function videoContentType(file) {
    if (String(file?.type || '').startsWith('audio/')) return '';
    const ext = String(file?.name || '').split('.').pop().toLowerCase();
    return videoTypes[ext] || (/^video\/(webm|mp4|quicktime)/i.test(file?.type || '') ? file.type : '');
}
export async function nativeVideoFile(value) {
    const { id, name, type, size } = value;
    const slice = (start, end) => ({ arrayBuffer: async () => new Uint8Array(await window.imDesktop.copiedVideoPart(id, start, end)).buffer });
    if (size > 8 * 1024 * 1024) return { name, type, size, slice };
    const chunks = [];
    for (let start = 0; start < size; start += 4 * 1024 * 1024) chunks.push(await slice(start, Math.min(size, start + 4 * 1024 * 1024)).arrayBuffer());
    window.imDesktop.releaseCopiedVideo(id);
    return new File(chunks, name, { type });
}
export function readVideoDuration(file) {
    return new Promise(resolve => {
        const video = document.createElement('video'), url = URL.createObjectURL(file);
        const finish = () => { clearTimeout(timer); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); resolve(Number.isFinite(video.duration) ? video.duration : 0); };
        const timer = setTimeout(finish, 4000);
        video.preload = 'metadata';
        video.onloadedmetadata = () => { const duration = Number.isFinite(video.duration) ? video.duration : 0; clearTimeout(timer); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); resolve(duration); };
        video.onerror = finish; video.src = url;
    });
}
export function readVideoClipboard(html, origin, userId) {
    if (!html || html.length > 20000) return null;
    try {
        const node = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-im-video]');
        const value = JSON.parse(decodeURIComponent(node?.getAttribute('data-im-video') || ''));
        if (value.origin !== origin || value.userId !== userId || !/^media1\.[\w-]+$/.test(value.reference) || value.reference.length > 8192) return null;
        return { reference: value.reference, duration: Math.max(0, Math.min(86400, Number(value.duration) || 0)), fileName: 'video', contentType: 'video/copied' };
    } catch { return null; }
}
export async function copyVideoReference(item, origin, userId, duration) {
    if (!item.mediaReference || item.recalledAt) throw Error('视频已撤回或不可用');
    const value = encodeURIComponent(JSON.stringify({ origin, userId, reference: item.mediaReference, duration }));
    const html = `<span data-im-video="${value}">[视频]</span>`;
    if (window.imDesktop?.copyVideoReference) { await window.imDesktop.copyVideoReference({ reference: item.mediaReference, userId, duration }); return; }
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob(['[视频]'], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
        return;
    }
    const copy = event => { event.preventDefault(); event.stopImmediatePropagation(); event.clipboardData.setData('text/html', html); event.clipboardData.setData('text/plain', '[视频]'); };
    window.addEventListener('copy', copy, true);
    try { if (!document.execCommand('copy')) throw Error('复制失败，请重试'); }
    finally { window.removeEventListener('copy', copy, true); }
}

// Serialize reports so delayed network replies cannot restore an ended upload.
export function createVideoUploadJob({ conversationId, totalBytes, duration, report, update }) {
    const uploadId = crypto.randomUUID(), controller = new AbortController();
    let uploadedBytes = 0, stage = 0, lastReport = 0, ended = false, queue = Promise.resolve();
    function publish(nextStage = stage, force = false) {
        if (ended) return queue;
        stage = nextStage;
        const payload = { uploadId, conversationId, totalBytes, uploadedBytes, duration, stage };
        update({ ...payload, percent: stage === 4 ? 100 : Math.min(99, Math.floor(uploadedBytes / totalBytes * 100)) });
        if (force || Date.now() - lastReport >= 400) {
            lastReport = Date.now();
            queue = queue.catch(() => {}).then(() => report(payload));
        }
        return queue;
    }
    const heartbeat = setInterval(() => { void publish(stage, true).catch(() => {}); }, 10000);
    return {
        uploadId, signal: controller.signal,
        start: () => publish(0, true),
        progress: (loaded, total) => { uploadedBytes = Math.max(uploadedBytes, Math.min(totalBytes, Math.floor(loaded / total * totalBytes))); void publish(uploadedBytes === totalBytes ? 1 : 0).catch(() => {}); },
        async finish(nextStage) { if (ended) return; clearInterval(heartbeat); const pending = publish(nextStage, true); ended = true; await pending.catch(() => {}); },
        cancel() { controller.abort(); return this.finish(3); }
    };
}
