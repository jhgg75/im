const assert = require('node:assert/strict');
const path = require('node:path');
const { createDecipheriv } = require('node:crypto');

module.exports = async function verifyMediaEntries({ page, base, sender, group, wirePost }) {
    const fixtures = await page.evaluate(async () => {
        const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 240;
        const context = canvas.getContext('2d'); context.fillStyle = '#23704c'; context.fillRect(0, 0, 480, 240);
        context.fillStyle = '#fff'; context.font = '24px sans-serif'; context.fillText('图片和视频预览验收', 32, 120);
        const image = canvas.toDataURL('image/png').split(',')[1];
        return { image };
    });
    fixtures.video = require('node:fs').readFileSync(path.join(__dirname, 'fixtures/preview.webm')).toString('base64');
    const examples = [
        { name: '选择图片.PNG', bytes: fixtures.image, type: 2, input: 'picker' },
        { name: '拖入图片.png', bytes: fixtures.image, type: 2, input: 'drop' },
        { name: '选择视频.webm', bytes: fixtures.video, type: 5, input: 'picker' },
        { name: '拖入视频.WEBM', bytes: fixtures.video, type: 5, input: 'drop' }
    ];
    for (const example of examples) {
        const selector = example.type === 2 ? '.message-image' : '.message-video';
        const before = await page.locator(selector).count();
        if (example.input === 'picker') {
            const chooser = page.waitForEvent('filechooser');
            await page.getByRole('button', { name: '发送文件', exact: true }).click();
            await (await chooser).setFiles({ name: example.name, mimeType: '', buffer: Buffer.from(example.bytes, 'base64') });
        } else {
            await page.evaluate(example => {
                const bytes = Uint8Array.from(atob(example.bytes), character => character.charCodeAt(0));
                const transfer = new DataTransfer(); transfer.items.add(new File([bytes], example.name, { type: '' }));
                document.querySelector('.composer-input').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
            }, example);
            await page.locator('.file-drop-dialog').waitFor();
            await page.locator('.file-drop-send').click();
            await page.locator('.file-drop-dialog').waitFor({ state: 'detached' });
        }
        await page.waitForFunction(({ selector, before }) => document.querySelectorAll(selector).length === before + 1, { selector, before });
        assert.equal(await page.locator('.file-message').filter({ hasText: example.name }).count(), 0);
        const preview = page.locator(selector).last();
        if (example.type === 2) {
            await preview.locator('img').waitFor({ state: 'attached' });
            await preview.locator('img').evaluate(image => image.decode());
            const box = await preview.boundingBox(); assert(Math.abs(box.width / box.height - 2) < .03);
        } else {
            await page.waitForFunction(() => [...document.querySelectorAll('.message-video video')].at(-1)?.videoWidth > 0);
        }
    }
    function openEnvelope(purpose, envelope) {
        const bytes = Buffer.from(envelope.payload, 'base64');
        const cipher = createDecipheriv('aes-256-gcm', Buffer.from(sender.wire.receiveKey, 'base64'), bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(purpose)); cipher.setAuthTag(bytes.subarray(-16));
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8'));
    }
    for (const example of [examples[0], examples[2]]) {
        const body = new FormData(); body.append('file', new Blob([Buffer.from(example.bytes, 'base64')], { type: example.type === 2 ? 'image/png' : 'video/webm' }), example.name);
        const upload = await fetch(base + '/api/messages/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + sender.token }, body });
        assert(upload.ok); const uploaded = openEnvelope('upload', (await upload.json()).data);
        await wirePost(sender, '/api/messages', 'send', { conversationId: group.id, messageType: example.type, content: uploaded.mediaReference, extraData: JSON.stringify({ width: 480, height: 240 }) });
        const incoming = page.locator('.message-row:not(.mine) ' + (example.type === 2 ? '.message-image' : '.message-video')).last();
        await incoming.waitFor();
    }
    await page.reload();
    await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
    assert.equal(await page.locator('.message-image').count(), 3);
    assert.equal(await page.locator('.message-video').count(), 3);
    await page.screenshot({ path: path.resolve('output/desktop/media-image-video-entries.png') });
    console.log('PASS: picker/drop images and videos with empty MIME types, actual previews, incoming media and history');
};
