const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createVideoPlayback } = require('../video-playback.cjs');

const payload = Buffer.from('first block, remaining bytes');
const prefix = 11;
const headers = { 'Content-Type': 'video/mp4', ETag: '"video-v1"' };
const stalled = () => new ReadableStream({ start(controller) { controller.enqueue(payload.subarray(0, prefix)); } });

function harness(getResponse) {
    const gets = [], progress = [], commits = [];
    const started = Promise.withResolvers();
    const store = {
        revision: () => 1,
        acquireVideo: async () => null,
        async saveVideo(info, chunks, revision, signal, report) {
            const received = [];
            let count = 0;
            for await (const chunk of chunks) {
                received.push(chunk);
                count += chunk.length;
                report(Math.floor(count * 100 / info.size), count);
                started.resolve();
            }
            commits.push(Buffer.concat(received));
            return { release() {} };
        }
    };
    const origin = 'https://video.test';
    const playback = createVideoPlayback({
        idleTimeoutMs: 75,
        validate: async () => {},
        isActive: () => true,
        fetch: async (url, options) => {
            if (options.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(payload.length) } });
            gets.push(options.headers);
            return getResponse(gets.length);
        }
    });
    const requestId = randomUUID();
    return { gets, progress, commits, started: started.promise,
        prepare: () => playback.prepare({ origin, handle: 'test', store }, requestId,
            { id: randomUUID(), conversationId: randomUUID(), url: origin + '/api/messages/media/video' },
            (...values) => progress.push(values)),
        cancel: () => playback.cancel(requestId)
    };
}

test('a stalled video resumes only the remaining bytes of the authorized version', async () => {
    const example = harness(attempt => attempt === 1 ? new Response(stalled(), { headers }) :
        new Response(payload.subarray(prefix), { status: 206,
            headers: { ...headers, 'Content-Range': `bytes ${prefix}-${payload.length - 1}/${payload.length}` } }));
    await example.prepare();
    assert.deepEqual(example.gets, [undefined, { Range: 'bytes=' + prefix + '-', 'If-Range': headers.ETag }]);
    assert.deepEqual(example.commits, [payload]);
    assert.deepEqual(example.progress.map(event => event.slice(1)), [[0, payload.length], [prefix, payload.length], [payload.length, payload.length]]);
    example.cancel();
});

test('a full response with chunked transfer length uses the authenticated HEAD length', async () => {
    const example = harness(() => new Response(payload, { headers }));
    await example.prepare();
    assert.deepEqual(example.commits, [payload]);
    assert.equal(example.gets.length, 1);
    example.cancel();
});

test('explicit cancellation during a stalled read discards partial bytes without retrying', async () => {
    const example = harness(() => new Response(stalled(), { headers }));
    const result = example.prepare();
    await example.started;
    example.cancel();
    await assert.rejects(result, { name: 'AbortError' });
    assert.equal(example.gets.length, 1);
    assert.deepEqual(example.commits, []);
});

for (const [name, status, range, tag] of [
    ['changed version', 206, `bytes ${prefix}-${payload.length - 1}/${payload.length}`, '"video-v2"'],
    ['wrong offset', 206, `bytes 0-${payload.length - 1}/${payload.length}`, headers.ETag],
    ['range ignored', 200, null, headers.ETag],
    ['access revoked', 403, null, headers.ETag]
]) {
    test('never commits an unsafe resumed video response: ' + name, async () => {
        const example = harness(attempt => attempt === 1 ? new Response(payload.subarray(0, prefix), { headers }) :
            new Response(payload, { status, headers: { ...headers, ETag: tag, ...(range && { 'Content-Range': range }) } }));
        await assert.rejects(example.prepare(), /视频下载信息已变化|视频已撤回/);
        assert.equal(example.gets.length, 2);
        assert.deepEqual(example.commits, []);
    });
}
