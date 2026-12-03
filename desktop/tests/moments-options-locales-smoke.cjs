const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function verifyMomentsAndLocales({ page, application, api, reader, friend, group, base, work }) {
    // Signing in through the UI replaces the registration session on the same client type.
    const liveReader = { ...reader, token: await page.evaluate(() => localStorage.getItem('token')) };
    const native = await application.browserWindow(page);
    await native.evaluate(window => window.setSize(1180, 800));
    await page.waitForFunction(() => innerWidth > 900);
    await page.goto(base + '/#/pages/index/index');
    await page.locator('.uni-tabbar__item').nth(2).click();
    await page.getByLabel('发表动态', { exact: true }).click();
    await page.getByLabel('朋友圈内容', { exact: true }).locator('textarea').fill('本次仅好友可见🥹');
    const audienceButton = () => page.locator('.publish-option').filter({ hasText: '谁可以看' });
    const mentionButton = () => page.locator('.publish-option').filter({ hasText: '提醒谁看' });
    const pickFriend = () => page.getByRole('checkbox').filter({ hasText: friend.nickname }).click();
    await audienceButton().click();
    await page.getByRole('radio', { name: /^部分可见/ }).click(); await pickFriend();
    await page.locator('.audience-cancel').click();
    assert((await audienceButton().innerText()).includes('好友可见'));
    await audienceButton().click();
    await page.getByRole('radio', { name: /^部分可见/ }).click(); await pickFriend();
    await page.locator('.audience-confirm').click();
    await mentionButton().click(); await pickFriend(); await page.locator('.audience-confirm').click();
    assert((await mentionButton().innerText()).includes('1 位好友'));
    await audienceButton().click(); await page.getByRole('radio', { name: /^仅自己/ }).click(); await page.locator('.audience-confirm').click();
    assert(await mentionButton().isDisabled());
    await audienceButton().click(); await page.getByRole('radio', { name: /^部分可见/ }).click(); await pickFriend(); await page.locator('.audience-confirm').click();
    await mentionButton().click(); await pickFriend(); await page.locator('.audience-confirm').click();
    await audienceButton().click();
    const dialogBox = await page.locator('.audience-dialog').boundingBox(); assert(dialogBox.y >= 30 && dialogBox.width <= 430);
    await page.screenshot({ path: path.join(work, 'moment-audience-dark.png') });
    await page.keyboard.press('Escape');
    await page.locator('.audience-dialog').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.audience-dialog').count(), 0); assert.equal(await page.locator('.publish-dialog').count(), 1);
    const publishRequest = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/moments');
    await page.locator('.publish-submit').click();
    const body = (await publishRequest).postDataJSON();
    assert.equal(body.visibility, 2); assert.deepEqual(body.audienceUserIds, [friend.userId]); assert.deepEqual(body.mentionUserIds, [friend.userId]);
    await page.locator('.publish-dialog').waitFor({ state: 'detached' });
    const posted = (await api(liveReader, '/api/moments')).find(item => item.content === '本次仅好友可见🥹'); assert(posted);
    assert((await api(friend, '/api/moments/notifications')).some(item => item.type === 4 && item.momentId === posted.id));
    const reminder = await api(friend, '/api/moments', { content: '提醒详情跳转验收', images: [], visibility: 2, audienceUserIds: [reader.userId], mentionUserIds: [reader.userId] });
    await page.getByLabel('朋友圈互动', { exact: true }).click();
    await page.locator('.notification-event').filter({ hasText: '提醒详情跳转验收' }).click();
    await page.locator('.moment-detail-view .moment-content').filter({ hasText: '提醒详情跳转验收' }).waitFor();
    await page.locator('.moment-detail-view .back-btn').click();
    console.log('PASS: audience drafts cancel safely, hidden reminders clear, selected friend IDs persist, and a reminder opens the post detail');

    await page.goto(base + '/#/pages/index/index');
    await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    const text = '双击复制整条内容🥹\nEnglish stays unchanged';
    await page.locator('.composer-input').fill(text); await page.locator('.send-btn').click();
    const bubble = page.locator('.bubble').filter({ hasText: '双击复制整条内容' }).last(); await bubble.waitFor();
    const previousClipboard = await application.evaluate(({ clipboard }) => clipboard.readText());
    try {
        await bubble.dblclick();
        assert(await page.evaluate(() => !window.getSelection().isCollapsed));
        await page.keyboard.press('Control+C');
        const copied = await application.evaluate(({ clipboard }) => clipboard.readText());
        assert.equal(copied === text, true, 'Double-click must copy the complete message including emoji and line breaks');
        await bubble.evaluate(element => {
            const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = nodes.nextNode())) {
                const start = node.data.indexOf('English');
                if (start < 0) continue;
                const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 7);
                const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); return;
            }
            throw Error('Expected message text is missing');
        });
        await page.keyboard.press('Control+C');
        assert.equal((await application.evaluate(({ clipboard }) => clipboard.readText())) === 'English', true, 'A later partial selection must copy only that selection');
    } finally { await application.evaluate(({ clipboard }, text) => clipboard.writeText(text), previousClipboard); }
    await bubble.click({ button: 'right' }); await page.getByRole('menuitem', { name: '收藏', exact: true }).click();
    await page.locator('.favorites-btn').click();
    await page.locator('.favorite-row').filter({ hasText: '双击复制整条内容' }).click();
    assert.equal((await page.locator('.favorite-send').innerText()).trim(), '发送'); assert(await page.locator('.favorite-send').isEnabled());
    await page.locator('.favorite-send').click(); await page.locator('.collection-dialog').waitFor({ state: 'detached' });
    console.log('PASS: double-click selects one complete text bubble and copies original emoji/newlines; selecting a favorite enables the Send action');

    await page.locator('.composer-input').fill('保留草稿和名字🥹');
    async function settings() { await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: /^(设置|Settings|設置)$/ }).click(); }
    await settings(); await page.getByRole('tab', { name: '通用', exact: true }).click();
    const language = page.locator('.desktop-settings #im-language');
    await language.selectOption('en');
    await page.getByRole('tab', { name: 'General', exact: true }).waitFor();
    assert(await page.locator('.settings-tab').evaluateAll(tabs => tabs.every(tab => tab.scrollWidth <= tab.clientWidth)));
    assert.equal(await page.locator('.composer-input').evaluate(editor => editor.value), '保留草稿和名字🥹');
    await page.getByText('Chat font size', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(work, 'settings-general-english.png') });
    await page.getByRole('tab', { name: 'Account settings', exact: true }).click();
    await page.getByText('Email', { exact: true }).waitFor();
    assert(await page.getByText(reader.nickname, { exact: true }).count());
    await page.locator('.rail-dialog-close').click();
    assert((await page.locator('.uni-tabbar__item').nth(1).innerText()).includes('Contacts'));
    await page.locator('.uni-tabbar__item').nth(1).click(); await page.getByText('New friends', { exact: true }).waitFor();
    await page.locator('.uni-tabbar__item').nth(2).click(); await page.getByLabel('New post', { exact: true }).click();
    await page.getByRole('button', { name: /Who can see this/ }).click();
    await page.getByRole('radio', { name: /^Only me/ }).waitFor();
    await page.screenshot({ path: path.join(work, 'moment-audience-english.png') });
    await page.locator('.audience-cancel').click(); await page.locator('.publish-cancel').click();
    await settings(); await page.getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('.desktop-settings #im-language').selectOption('zh-Hant');
    await page.getByRole('tab', { name: '賬號設置', exact: true }).waitFor();
    await page.screenshot({ path: path.join(work, 'settings-traditional.png') });
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-Hant');
    await settings(); await page.getByRole('tab', { name: '通用', exact: true }).click();
    await page.locator('.desktop-settings #im-language').selectOption('zh-Hans'); await page.locator('.rail-dialog-close').click();
    console.log('PASS: Simplified Chinese, Traditional Chinese and English switch immediately and persist after restart without translating user names, posts or draft text');

    const empty = await api(liveReader, '/api/conversations/group', { title: '快速历史不闪骨架', initialMembers: [friend.userId] });
    await page.goto(base + '/#/pages/index/index');
    await page.evaluate(() => {
        window.__historyFlashes = 0;
        window.__historyObserver = new MutationObserver(records => {
            for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1 && (node.matches('.message-loading-skeleton') || node.querySelector('.message-loading-skeleton'))) window.__historyFlashes++;
        });
        window.__historyObserver.observe(document.body, { subtree: true, childList: true });
    });
    await page.locator('.conversation-row').filter({ hasText: empty.title }).click(); await page.locator('.message-stack-wrap .empty-card').waitFor();
    assert.equal(await page.evaluate(() => { window.__historyObserver.disconnect(); return window.__historyFlashes; }), 0);
    assert.equal((await page.locator('.history-tip').allTextContents()).join('').trim(), '');
    console.log('PASS: fast history renders without a skeleton flash and the history area has no loading/help text');

    await native.evaluate(window => { window.setMinimumSize(320, 320); window.setSize(420, 800); });
    await page.waitForFunction(() => innerWidth < 600);
    await page.goto(base + '/#/pages/moments/compose');
    const failContacts = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: '好友加载失败' }) });
    await page.route('**/api/moments/publish-contacts?**', failContacts, { times: 1 });
    await audienceButton().click(); await page.getByRole('radio', { name: /^部分可见/ }).click();
    await page.locator('.audience-state').filter({ hasText: '好友加载失败' }).waitFor();
    await page.locator('.audience-state').getByText('重新加载', { exact: true }).click();
    await pickFriend();
    const mobileBounds = await page.locator('.audience-dialog').boundingBox();
    assert(mobileBounds.x >= 0 && mobileBounds.x + mobileBounds.width <= 420 && mobileBounds.y + mobileBounds.height <= 800);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(work, 'moment-audience-narrow.png') });
    await page.keyboard.press('Escape'); await page.locator('.audience-dialog').waitFor({ state: 'detached' });
    await page.goto(base + '/#/pages/settings/settings'); await page.locator('#im-language').selectOption('en');
    await page.getByText('Settings', { exact: true }).waitFor(); await page.getByText('Appearance', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(work, 'settings-narrow-english.png') });
    await page.locator('#im-language').selectOption('zh-Hans');
    console.log('PASS: narrow-screen audience selection retries failed requests, stays within the viewport, and shares the same language preference');
};
