const { test } = require('node:test');
const assert = require('node:assert/strict');
const { writeChatImage } = require('../file-clipboard.cjs');

test('native image copy rejects invalid bitmap dimensions and non-image representations before writing', async () => {
    const header = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex');
    const input = Uint8Array.from(header);
    const clipboard = { write() { assert.fail('Invalid images must leave the system clipboard alone'); } };
    for (const source of ['https://example.com/photo.png', 'data:text/plain;base64,YQ==', 'data:image/png;base64,']) {
        await assert.rejects(writeChatImage(clipboard, null, input.buffer, source), /图片格式无法识别/);
    }
    for (const width of [0, 40000001]) {
        new DataView(input.buffer).setUint32(16, width);
        await assert.rejects(writeChatImage(clipboard, null, input.buffer, 'data:image/png;base64,YQ=='), /图片格式无法识别/);
    }
});
