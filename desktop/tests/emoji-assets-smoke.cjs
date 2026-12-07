const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async ({ page, application, work, returnTitle }) => {
    let requests = 0;
    const block = route => { requests++; return route.abort(); };
    await page.route('**/static/emoji/wechat/*.png', block);
    try {
        await page.reload();
        await page.locator('.conversation-row').filter({hasText:returnTitle}).click();
        await page.locator('.bubble').first().waitFor();
        await page.locator('.emoji-btn').click();
        const items = page.locator('.emoji-panel .emoji-grid:not(.recent-emoji-grid) .emoji-item');
        await items.last().waitFor(); assert.equal(await items.count(),109);
        await page.waitForFunction(() => [...document.querySelectorAll('.emoji-panel .emoji-grid:not(.recent-emoji-grid) img')].length===109 &&
            [...document.querySelectorAll('.emoji-panel .emoji-grid:not(.recent-emoji-grid) img')].every(image=>image.complete&&image.naturalWidth===100&&image.src.startsWith('data:image/png;base64,')));
        const window = await application.browserWindow(page);
        for (const index of [0,54,108]) {
            const glyph = items.nth(index).locator('.emoji-asset'); await glyph.scrollIntoViewIfNeeded();
            const box = await glyph.boundingBox();
            const colored = await window.evaluate(async (window,box) => {
                const captured = await window.webContents.capturePage({x:Math.floor(box.x),y:Math.floor(box.y),width:Math.ceil(box.width),height:Math.ceil(box.height)});
                const bytes=captured.toBitmap(); let count=0;
                for(let offset=0;offset<bytes.length;offset+=4)if(Math.max(bytes[offset],bytes[offset+1],bytes[offset+2])-Math.min(bytes[offset],bytes[offset+1],bytes[offset+2])>25)count++;
                return count;
            },box);
            assert(colored>15,'Preset emoji must paint colored pixels: '+index);
        }
        await items.first().scrollIntoViewIfNeeded();
        await page.screenshot({path:path.join(work,'embedded-emoji-panel.png'),animations:'disabled',timeout:45000});
        await items.first().click();
        const input=page.locator('.chat-composer-editor');
        await input.locator('img').waitFor();
        assert(await input.locator('img').evaluate(async image=>{await image.decode();return image.src.startsWith('data:image/png;base64,')&&image.naturalWidth===100;}));
        await input.press('Enter');
        await page.locator('.bubble.mine [data-emoji-text="[微笑]"] .emoji-asset').waitFor();
        assert.equal(requests,0,'Classic panel, composer and message rendering do not need per-image network requests');
        console.log('PASS UI: 109 original emoji decode and paint with all individual PNG requests blocked; panel/composer/sent message use embedded images without HTTP');
    } finally { await page.unroute('**/static/emoji/wechat/*.png',block); }
};
