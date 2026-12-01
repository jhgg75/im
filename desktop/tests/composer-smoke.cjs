const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function verifyComposer({ page }) {
    const input = page.locator('.composer-input[contenteditable="true"]');
    const value = () => input.evaluate(element => element.value);
    const select = (start, end = start) => input.evaluate((element, offsets) => { element.focus({ preventScroll: true }); element.setSelectionRange(...offsets); }, [start, end]);
    await input.fill('前后');
    await select(1);
    await page.locator('.emoji-btn').click();
    await page.locator('.emoji-panel .emoji-grid:not(.recent-emoji-grid) .emoji-item').filter({ has: page.locator('[data-emoji-text="[发呆]"]') }).click();
    assert.equal(await value(), '前[发呆]后');
    await input.locator('img[data-emoji="[发呆]"]').evaluate(image => image.decode());
    assert.equal(await input.evaluate(element => element.selectionStart), 5);
    const size = await input.locator('img').boundingBox(); assert(size.width > 16 && Math.abs(size.width - size.height) < 1);
    await page.locator('.composer').screenshot({ path: path.resolve('output/desktop/composer-inline-emoji.png') });
    await input.press('Backspace'); assert.equal(await value(), '前后');
    await input.press('Control+z'); assert.equal(await value(), '前[发呆]后');
    await input.press('Control+Shift+z'); assert.equal(await value(), '前后');
    await input.press('Control+z');
    await select(1); await input.press('Delete'); assert.equal(await value(), '前后');
    await input.press('Control+z');
    await select(1, 5);
    const copied = await input.evaluate(element => {
        const clipboardData = new DataTransfer(); element.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
        return clipboardData.getData('text/plain');
    });
    assert.equal(copied, '[发呆]');
    await input.evaluate(element => element.dispatchEvent(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
    assert.equal(await value(), '前后');
    await select(1);
    await input.evaluate(element => {
        const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', '[发呆]'); clipboardData.setData('text/html', '<b>unsafe markup</b><img src="https://invalid.example/image">');
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    assert.equal(await value(), '前[发呆]后'); assert.equal(await input.locator('b').count(), 0);
    assert.equal(await input.locator('img').count(), 1);
    await select(6); await input.press('Shift+Enter');
    assert.equal(await value(), '前[发呆]后\n');
    await input.pressSequentially('第二行'); assert.equal(await value(), '前[发呆]后\n第二行');
    await input.fill('字'.repeat(1001)); assert.equal((await value()).length, 1000);
    const before = await page.locator('.message-row').count();
    await input.evaluate(element => {
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        element.textContent = '组合输入[发呆]';
        element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true }));
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    assert.equal(await page.locator('.message-row').count(), before, 'IME confirmation must not send a message');
    await input.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    assert.equal(await value(), '组合输入[发呆]'); assert.equal(await input.locator('img').count(), 1);
    await input.press('Enter');
    await page.locator('.bubble.mine [data-emoji-text="组合输入[发呆]"] .emoji-asset').waitFor();
    // SignalR can render the message before its HTTP response clears the draft.
    await page.waitForFunction(() => document.querySelector('.composer-input').value === '');
    assert.equal(await value(), '');
    console.log('PASS: inline classic emoji, insertion at caret, atomic deletion, undo/redo, safe copy/cut/paste, multiline, length limit, IME and real send');
};
