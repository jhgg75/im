const assert = require('node:assert/strict');

module.exports = async ({ page, application, png, api, reader, sender, base }) => {
    const friendship = await api('/api/friend-requests', { receiverId: sender.userId, message: '图片动态验收' }, reader);
    await api('/api/friend-requests/accept', { requestId: friendship.id }, sender);
    const createResponse = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/moments' && response.request().method() === 'POST');
    async function pick(name, mimeType, buffer = png) {
        const chooser = page.waitForEvent('filechooser');
        await page.locator('.publish-image-add').click();
        await (await chooser).setFiles({ name, mimeType, buffer });
        await page.locator('.publish-image-cell').waitFor();
    }
    async function verifyVisible(moment, content) {
        assert.equal(moment.images.length, 1, 'The created post retains its image');
        assert.equal(moment.content, content);
        const row = page.locator('#moment-' + moment.id);
        await row.locator('.moment-image.is-loaded').waitFor();
        const friendPost = await api('/api/moments/' + moment.id, null, sender);
        assert.equal(friendPost.images.length, 1, 'A mutual friend receives the image too');
        const response = await fetch(base + friendPost.images[0]);
        assert.equal(response.status, 200);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png, 'The friend downloads the original picture bytes');
        const pixels = await row.locator('.progressive-content img').evaluate(async image => {
            await image.decode();
            const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
            const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, 1, 1);
            return { width: image.naturalWidth, height: image.naturalHeight, alpha: context.getImageData(0, 0, 1, 1).data[3] };
        });
        assert.deepEqual(pixels, { width: 600, height: 400, alpha: 255 }, 'The published picture decodes into visible pixels');
    }

    await page.locator('[aria-label="发表动态"]').click();
    await pick('missing-mime.PNG', '');
    const pictureOnly = createResponse();
    await page.locator('.publish-submit').click();
    const first = await (await pictureOnly).json(); assert(first.success);
    await verifyVisible(first.data, '');

    await page.locator('[aria-label="发表动态"]').click();
    const content = '图文发布与失败重试验收';
    await page.locator('.publish-input textarea').fill(content);
    await pick('normal-photo.png', 'image/png');
    const failure = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '图片上传暂不可用验收' }) });
    await page.route('**/api/moments/upload', failure);
    await page.locator('.publish-submit').click();
    await page.locator('.publish-error').getByText('图片上传暂不可用验收', { exact: true }).waitFor();
    assert.equal(await page.locator('.publish-input textarea').inputValue(), content);
    assert.equal(await page.locator('.publish-image-cell').count(), 1);
    await page.unroute('**/api/moments/upload', failure);
    const retry = createResponse(); await page.locator('.publish-submit').click();
    const second = await (await retry).json(); assert(second.success);
    await verifyVisible(second.data, content);
    await page.reload();
    await page.locator('.uni-tabbar__item').nth(2).click();
    await page.locator('#moment-' + second.data.id + ' .moment-image.is-loaded').waitFor();
    if (application) {
        const opened = application.waitForEvent('window');
        await page.locator('#moment-' + second.data.id + ' .moment-image').click();
        const viewer = await opened;
        await viewer.waitForFunction(() => document.querySelector('#picture')?.naturalWidth === 600);
        assert.equal(await viewer.locator('#picture').evaluate(image => image.naturalHeight), 400);
        const closed = viewer.waitForEvent('close');
        await viewer.keyboard.press('Escape').catch(error => { if (!viewer.isClosed()) throw error; });
        await closed;
        console.log('PASS: clicking a reactive Moments image opens the isolated native preview without IPC clone errors');
    }
    console.log('PASS: real desktop file picker publishes missing-MIME image-only and normal text+image posts, upload failure retains the draft, retry and reload display actual decoded pixels, mutual friend receives original bytes');
};
