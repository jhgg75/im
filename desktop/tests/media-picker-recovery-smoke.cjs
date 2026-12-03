const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function verifyMediaPickerRecovery({ page, application, base, group, work }) {
    const image = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 100;
        const context = canvas.getContext('2d'); context.fillStyle = '#63856f'; context.fillRect(0, 0, 160, 100);
        return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const imageFile = { name: 'picker-recovery.png', mimeType: 'image/png', buffer: image };
    async function open(button) {
        const pending = page.waitForEvent('filechooser'); await button.click(); return pending;
    }
    async function cancel(button) {
        await (await open(button)).setFiles([]);
        await page.waitForFunction(() => !document.querySelector('.im-file-picker'));
    }
    await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    const files = page.getByRole('button', { name: '发送文件', exact: true });
    await cancel(files); await cancel(files);
    await open(files);
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
    await page.waitForFunction(() => !document.querySelector('.im-file-picker'));
    const initialImages = await page.locator('.message-image').count();
    await (await open(files)).setFiles(imageFile);
    await page.waitForFunction(count => document.querySelectorAll('.message-image').length === count + 1, initialImages);
    await page.locator('.message-image').last().locator('img').evaluate(image => image.decode());
    await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
    await page.getByRole('tab', { name: '账号设置', exact: true }).click();
    const avatar = page.getByRole('button', { name: '点击头像更换', exact: true });
    await cancel(avatar); await (await open(avatar)).setFiles(imageFile);
    await page.getByText('头像已更新', { exact: true }).waitFor();
    await page.locator('.settings-avatar img').evaluate(image => image.decode());
    await page.locator('.rail-dialog-close').click();
    await page.locator('.uni-tabbar__item').nth(2).click();
    await page.getByLabel('发表动态', { exact: true }).click();
    const add = page.getByLabel('添加图片', { exact: true });
    await cancel(add); await (await open(add)).setFiles([imageFile, { ...imageFile, name: 'second.png' }]);
    assert.equal(await page.locator('.publish-image-cell').count(), 2);
    await page.locator('.publish-image-cell img').first().evaluate(image => image.decode());
    const urls = await page.locator('.publish-image-cell img').evaluateAll(images => images.map(image => image.src));
    await page.getByLabel('移除第 1 张图片', { exact: true }).click();
    assert.equal(await page.locator('.publish-image-cell').count(), 1);
    await page.locator('.publish-cancel').click();
    assert((await page.evaluate(urls => Promise.all(urls.map(url => fetch(url).then(() => false, () => true))), urls)).every(Boolean));
    const native = await application.browserWindow(page);
    await native.evaluate(window => { window.setMinimumSize(320, 320); window.setSize(390, 844); });
    await page.waitForFunction(() => innerWidth < 500);
    await page.goto(base + '/#/pages/moments/compose?source=camera');
    await page.getByLabel('添加图片', { exact: true }).waitFor();
    assert.equal(await page.locator('.im-file-picker').count(), 0, 'Route loading must not open a picker without a direct user click');
    await cancel(page.getByLabel('添加图片', { exact: true }));
    const smallPicker = await open(page.getByLabel('添加图片', { exact: true }));
    assert.equal(await page.locator('.im-file-picker').getAttribute('capture'), null, 'Narrow PC remains a PC');
    await smallPicker.setFiles(imageFile); await page.locator('.preview-image img').evaluate(image => image.decode());
    await page.screenshot({ path: path.join(work, 'mobile-media-selection.png') });
    await page.goto(base + '/#/pages/profile/profile');
    const mobileAvatar = page.getByLabel('更换头像', { exact: true });
    await cancel(mobileAvatar); await (await open(mobileAvatar)).setFiles(imageFile);
    await page.waitForFunction(() => !document.querySelector('.profile-card[disabled]'));
    await page.locator('.avatar-image img').evaluate(image => image.decode());
    await native.evaluate(window => window.setSize(1180, 800));
    await page.goto(base + '/#/pages/index/index');
    await page.locator('.conversation-row').filter({ hasText: group.title }).waitFor();
    console.log('PASS: real chat/avatar/Moments selection recovers after cancellation and legacy focus; narrow PC avoids fake camera and automatic pickers; previews release their blob URLs');
};
