const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function verifyImageViewer({ application, page, profile }) {
    const originalUrl = page.url();
    const opened = application.waitForEvent('window');
    await page.locator('.message-image').last().click();
    await page.waitForTimeout(600);
    const error = await page.locator('.uni-toast__content').allTextContents();
    if (error.length) console.log('Image preview toast:', error.join(' '));
    const viewer = await opened;
    const picture = viewer.locator('#picture');
    await viewer.waitForFunction(() => {
        const image = document.querySelector('#picture');
        return image && !image.hidden && image.complete && image.naturalWidth > 0;
    });
    assert.equal(page.url(), originalUrl);
    assert.equal(await page.locator('#u-a-p').count(), 0, 'The chat page does not receive an overlay');
    assert.equal(await viewer.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await viewer.evaluate(() => typeof window.imDesktop), 'undefined');
    assert.equal(await viewer.getByRole('button', { name: '关闭图片', exact: true }).count(), 0, 'Only the system title bar provides a close button');
    const shape = await picture.evaluate(image => ({ naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, width: image.getBoundingClientRect().width, height: image.getBoundingClientRect().height }));
    assert(shape.width <= shape.naturalWidth && shape.height <= shape.naturalHeight, 'Small images are not upscaled');
    assert(Math.abs(shape.width / shape.height - shape.naturalWidth / shape.naturalHeight) < .01);
    await viewer.getByRole('button', { name: '原始尺寸', exact: true }).click();
    assert.equal(Math.round((await picture.boundingBox()).width), shape.naturalWidth);
    await viewer.getByRole('button', { name: '放大', exact: true }).click();
    assert((await picture.boundingBox()).width > shape.naturalWidth);
    await viewer.getByRole('button', { name: '适应窗口', exact: true }).click();
    await viewer.screenshot({ path: path.resolve('output/desktop/independent-image-preview.png') });
    const target = path.join(profile, 'saved-preview.png');
    await application.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, target);
    const source = await picture.getAttribute('src');
    const expected = Buffer.from(await (await fetch(source)).arrayBuffer());
    await viewer.getByRole('button', { name: '图片另存为', exact: true }).click();
    await viewer.getByText('图片已保存', { exact: true }).waitFor();
    assert.deepEqual(await fs.readFile(target), expected, 'Saving preserves the original bytes');
    const closed = viewer.waitForEvent('close');
    const nativeWindow = await application.browserWindow(viewer);
    assert.equal(await nativeWindow.evaluate(window => window.isClosable()), true);
    await nativeWindow.evaluate(window => window.close());
    await closed;
    const reopened = application.waitForEvent('window');
    await page.locator('.message-image').last().click();
    const next = await reopened;
    await next.locator('.toolbar').waitFor();
    const escaped = next.waitForEvent('close');
    await next.keyboard.press('Escape').catch(error => { if (!next.isClosed()) throw error; });
    await escaped;
    const invalid = await page.evaluate(async () => {
        try { await window.imDesktop.previewImages({ urls: ['file:///C:/Windows/win.ini'] }); return false; }
        catch { return true; }
    });
    assert(invalid, 'Only protected images from the connected IM origin can be opened');
    console.log('PASS: independent image window, original aspect/size, zoom/fit, original-byte save, close/Escape and renderer isolation');
};
