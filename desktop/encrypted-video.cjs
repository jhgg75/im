const fs = require('node:fs/promises');

const blockSize = 256 * 1024;
const blockOverhead = 12 + 16;
const encryptedVideoSize = size => size + Math.ceil(size / blockSize) * blockOverhead;

async function writeEncryptedVideo(path, body, size, seal, signal, progress) {
    const file = await fs.open(path, 'wx', 0o600);
    try {
        const block = Buffer.allocUnsafe(blockSize);
        let received = 0, used = 0, index = 0, percent = -1, lastUpdate = 0;
        for await (const value of body) {
            signal.throwIfAborted();
            received += value.byteLength;
            if (received > size) throw Error('视频大小与服务器不符');
            for (let offset = 0; offset < value.byteLength;) {
                const count = Math.min(blockSize - used, value.byteLength - offset);
                block.set(value.subarray(offset, offset + count), used);
                used += count;
                offset += count;
                if (used === blockSize) {
                    await file.writeFile(seal(block, index++));
                    used = 0;
                }
            }
            const next = Math.min(99, Math.floor(received / size * 100));
            if (next !== percent || Date.now() - lastUpdate >= 500) {
                percent = next;
                lastUpdate = Date.now();
                progress(next, received);
            }
        }
        signal.throwIfAborted();
        if (received !== size) throw Error('视频下载不完整，请重试');
        if (used) await file.writeFile(seal(block.subarray(0, used), index));
    } finally { await file.close(); }
}

function readEncryptedVideo(path, size, start, end, open, signal, corrupted) {
    let position = start;
    let opening;
    let canceled = false;

    async function close() {
        const pending = opening;
        opening = undefined;
        if (pending) await (await pending).close();
    }

    return new ReadableStream({
        async pull(controller) {
            try {
                signal.throwIfAborted();
                const file = await (opening ??= fs.open(path, 'r'));
                if (canceled) return;
                const index = Math.floor(position / blockSize);
                const offset = position % blockSize;
                const length = Math.min(blockSize, size - index * blockSize);
                const block = Buffer.allocUnsafe(length + blockOverhead);
                let read = 0;
                const base = index * (blockSize + blockOverhead);
                while (read < block.length) {
                    const { bytesRead } = await file.read(block, read, block.length - read, base + read);
                    if (canceled) return;
                    if (!bytesRead) throw Error('本地视频缓存不完整');
                    read += bytesRead;
                }
                signal.throwIfAborted();
                const bytes = open(block, index).subarray(offset, Math.min(length, offset + end - position + 1));
                position += bytes.length;
                controller.enqueue(bytes);
                if (position > end) {
                    controller.close();
                    await close().catch(() => {});
                }
            } catch (error) {
                if (!canceled && !signal.aborted) corrupted();
                await close().catch(() => {});
                if (!canceled) throw error;
            }
        },
        cancel() {
            canceled = true;
            return close().catch(() => {});
        }
    });
}

function parseRange(value, size) {
    if (!value) return { start: 0, end: size - 1 };
    const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
    if (!match || (!match[1] && !match[2])) return null;
    const left = Number(match[1]);
    const right = Number(match[2]);
    if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return null;
    if (!match[1]) return right > 0 ? { start: Math.max(0, size - right), end: size - 1 } : null;
    const end = match[2] ? Math.min(right, size - 1) : size - 1;
    return left <= end ? { start: left, end } : null;
}

function videoResponse(request, asset, signal) {
    const header = request.headers.get('range');
    const range = parseRange(header, asset.size);
    if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + asset.size } });
    const { start, end } = range;
    const headers = {
        'Accept-Ranges': 'bytes',
        'Content-Type': asset.type,
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
    };
    if (header) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + asset.size;
    const body = request.method === 'HEAD' ? null : asset.read(start, end, signal);
    return new Response(body, { status: header ? 206 : 200, headers });
}

module.exports = { encryptedVideoSize, writeEncryptedVideo, readEncryptedVideo, videoResponse };
