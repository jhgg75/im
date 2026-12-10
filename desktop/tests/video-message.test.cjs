const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '../../frontend/chat/utils/videoMessage.js'), 'utf8');
function fixture() {
    const ticks = new Set();
    const api = vm.runInNewContext(source.replace(/export /g, '') + ';({videoContentType,createVideoUploadJob})', {
        crypto: { randomUUID }, AbortController, Date, setInterval: callback => { ticks.add(callback); return callback; }, clearInterval: callback => ticks.delete(callback)
    });
    return { ...api, ticks };
}
test('video classification supports copied Files with an empty MIME and keeps WebM recordings separate from video', () => {
    const f = fixture(); assert.equal(f.videoContentType({ name: 'clip.MP4', type: '' }), 'video/mp4');
    assert.equal(f.videoContentType({ name: 'clip.webm', type: 'video/webm' }), 'video/webm');
    assert.equal(f.videoContentType({ name: 'clip.webm', type: 'audio/webm' }), '');
});
test('cancel queues a terminal report after pending progress and stops all later reports and heartbeats', async () => {
    const f = fixture(), reports = [], changes = []; let release;
    const job = f.createVideoUploadJob({ conversationId: 'chat', totalBytes: 1000, duration: 1, report: async value => { reports.push(value); if (reports.length === 1) await new Promise(done => { release = done; }); }, update: value => changes.push(value) });
    const start = job.start(); await Promise.resolve(); await Promise.resolve();
    job.progress(500, 1000); const cancel = job.cancel(); job.progress(900, 1000); release(); await start; await cancel;
    assert.equal(job.signal.aborted, true); assert.equal(f.ticks.size, 0); assert.equal(reports.at(-1).stage, 3);
    assert.equal(changes.at(-1).stage, 3); assert.equal(reports.filter(item => item.stage === 3).length, 1);
});
test('upload completion stays at 99 percent until the message has been sent', async () => {
    const f = fixture(), changes = [];
    const job = f.createVideoUploadJob({ conversationId: 'chat', totalBytes: 1000, duration: 1, report: async () => {}, update: value => changes.push(value) });
    await job.start(); job.progress(1000, 1000); assert.equal(changes.at(-1).stage, 1); assert.equal(changes.at(-1).percent, 99);
    await job.finish(4); assert.equal(changes.at(-1).percent, 100); assert.equal(f.ticks.size, 0);
});
