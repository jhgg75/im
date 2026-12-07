const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async ({ page, manager, peer, api, wire, work, returnTitle }) => {
    const groups = [], records = new Map(), historyGates = [], leaseGates = [];
    let holdHistory = false, holdOneLease = false, failOneHistory = false;
    const gate = async (route, collection) => {
        const response = await route.fetch();
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        collection.push({ release }); await pending;
        await route.fulfill({ response });
    };
    const historyRoute = route => {
        if (failOneHistory) { failOneHistory = false; return route.abort('failed'); }
        return holdHistory ? gate(route, historyGates) : route.continue();
    };
    const leaseRoute = route => {
        if (!holdOneLease) return route.continue();
        holdOneLease = false; return gate(route, leaseGates);
    };
    async function until(condition, description) {
        for (let index = 0; index < 100; index++) {
            if (await condition()) return;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw Error('Timed out: ' + description);
    }
    const resume = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const messages = () => page.locator('.message-row').evaluateAll(elements => elements.map(element => element.id.replace(/^message-/, '')));
    async function assertMessages(conversationId, count) {
        await page.waitForFunction(count => document.querySelectorAll('.message-row').length === count, count);
        const ids = await messages(); assert.equal(new Set(ids).size, count);
        const rows = ids.map(id => { assert(records.has(id), 'Unexpected message in the active conversation'); return records.get(id); });
        assert(rows.every(row => row.conversationId === conversationId), 'Another conversation leaked into the panel');
        assert.deepEqual(rows.map(row => row.sequence), rows.map(row => row.sequence).sort((a, b) => a - b));
    }
    async function scrollUp() {
        const box = await page.locator('.native-scroll').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -10000);
    }
    try {
        for (const [name, count] of [['A', 36], ['B', 8]]) {
            const group = await api(manager, '/api/conversations/group', { title: '缓存竞态聊天 ' + name, initialMembers: [peer.userId] });
            groups.push(group);
            for (let index = 1; index <= count; index++) {
                const message = await wire(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 1, content: name + ' 顺序 ' + String(index).padStart(3, '0') });
                records.set(message.id, message);
            }
        }
        const [a, b] = groups;
        await page.evaluate(() => {
            window.__retentionRaceNotices = [];
            window.__retentionRaceObserver = new MutationObserver(() => {
                for (const element of document.querySelectorAll('.uni-toast__content, .uni-toast, uni-toast')) {
                    const text = element.textContent.trim();
                    if (text) window.__retentionRaceNotices.push(text);
                }
            });
            window.__retentionRaceObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
        });
        await page.route('**/api/messages/history', historyRoute);
        await page.route('**/api/messages/retention', leaseRoute);

        holdHistory = true;
        await page.locator('.conversation-row').filter({ hasText: a.title }).click();
        await until(() => historyGates.length === 1, 'first conversation history');
        holdHistory = false;
        await page.locator('.conversation-row').filter({ hasText: b.title }).click();
        await assertMessages(b.id, 8);
        historyGates[0].release(); await page.waitForTimeout(150);
        await assertMessages(b.id, 8);
        await page.locator('.conversation-row').filter({ hasText: a.title }).click();
        await assertMessages(a.id, 30);
        console.log('PASS UI: delayed A history cannot replace B after a rapid chat switch; rows remain isolated, unique and ordered');

        await page.locator('.native-scroll').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.waitForFunction(() => {
            const element = document.querySelector('.native-scroll');
            return element.scrollHeight - element.clientHeight - element.scrollTop <= 2;
        });
        const assertLatestPaint = require('./history-first-paint-smoke.cjs');
        await assertLatestPaint({ page, action: resume, ready: () => assertMessages(a.id, 30),
            latestId: [...records.values()].find(item => item.conversationId === a.id && item.sequence === 36).id,
            label: 'desktop retention revalidation' });
        holdOneLease = true; await resume();
        await until(() => leaseGates.length === 1, 'retired cache verification');
        // Let a real conversation refresh join that verification before another resume replaces it.
        await page.locator('.page-shell').evaluate(element => {
            for (let component = element.__vueParentComponent; component; component = component.parent) {
                if (typeof component.proxy?.refreshList === 'function') { component.proxy.refreshList(); return; }
            }
            throw Error('The actual conversation refresh handler was not found');
        });
        await page.waitForTimeout(350); await resume();
        await assertMessages(a.id, 30);
        leaseGates[0].release(); await page.waitForTimeout(250);
        const notices = await page.evaluate(() => window.__retentionRaceNotices);
        assert(!notices.some(text => /聊天缓存状态|缓存校验失败/.test(text)), JSON.stringify(notices));
        console.log('PASS UI: a shared obsolete verification resumes through the newest lease without showing a cache-state toast');

        holdHistory = true; await resume();
        await until(() => historyGates.length === 2, 'first resumed history');
        await resume(); await until(() => historyGates.length === 3, 'replacement resumed history');
        historyGates[1].release(); await page.waitForTimeout(150);
        await scrollUp(); await page.waitForTimeout(200);
        assert.equal(historyGates.length, 3, 'The retired request cannot enable duplicate pagination while replacement history is pending');
        holdHistory = false; historyGates[2].release(); await assertMessages(a.id, 30);
        await page.waitForFunction(() => !document.querySelector('.native-scroll').classList.contains('restoring'));

        holdHistory = true; await scrollUp();
        await until(() => historyGates.length === 4, 'older history while receiving a new message');
        const anchor = await page.locator('.message-row').first().getAttribute('id');
        const before = await page.locator('[id="' + anchor + '"]').boundingBox();
        const latest = await wire(peer, '/api/messages', 'send', { conversationId: a.id, messageType: 1, content: 'A 顺序 037' });
        records.set(latest.id, latest);
        await page.locator('.message-row').filter({ hasText: 'A 顺序 037' }).waitFor();
        holdHistory = false; historyGates[3].release(); await assertMessages(a.id, 37);
        await page.waitForFunction(() => !document.querySelector('.native-scroll').classList.contains('restoring'));
        const after = await page.locator('[id="' + anchor + '"]').boundingBox();
        assert(Math.abs(before.y - after.y) <= 2, 'History insertion moved the reader anchor');
        await page.screenshot({ path: path.join(work, 'cache-race-ordered-history.png'), animations: 'disabled', timeout: 45000 });
        console.log('PASS UI: two resumed history requests stay single-flight; paging plus a live message yields 37 ordered unique rows and preserves the reader anchor');

        await page.locator('.native-scroll').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.locator('.uni-tabbar__item').nth(2).click();
        await page.locator('.native-scroll:visible').waitFor({ state: 'hidden' });
        const refreshedLease = page.waitForResponse(response => new URL(response.url()).pathname === '/api/messages/retention');
        await resume(); await refreshedLease;
        await assertLatestPaint({ page, action: async () => {
            await page.locator('.uni-tabbar__item').nth(0).click();
            await page.locator('.conversation-row').filter({ hasText: a.title }).click();
        },
            ready: async () => { await page.locator('.native-scroll:visible').waitFor(); await assertMessages(a.id, 30); },
            latestId: latest.id, label: 'returning from Moments after retention revalidation' });

        await page.locator('.chat-title').filter({hasText:'(2)'}).waitFor();
        const viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
        try {
            await page.setViewportSize({width:390,height:844});
            await page.locator('.mobile-conversations').waitFor();
            await assertLatestPaint({ page, action: () => page.locator('.conversation-row').filter({hasText:a.title}).click(),
                ready: () => assertMessages(a.id, 30), latestId: latest.id, label: 'mobile chat entry' });
            await assertLatestPaint({ page, action: resume, ready: () => assertMessages(a.id, 30),
                latestId: latest.id, label: 'mobile retention revalidation' });
            failOneHistory = true; await resume();
            const retry = page.getByRole('button', { name: '重新加载', exact: true });
            await retry.waitFor();
            await assertLatestPaint({ page, action: () => retry.click(), ready: () => assertMessages(a.id, 30),
                latestId: latest.id, label: 'retry after a failed first history request' });
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            await page.screenshot({path:path.join(work,'cache-race-mobile-history.png'),animations:'disabled',timeout:45000});
            console.log('PASS UI: changing to the 390px mobile layout preserves chat isolation and chronological message order');
        } finally {
            const back=page.getByLabel('返回会话',{exact:true});
            if(await back.isVisible())await back.click();
            await page.setViewportSize(viewport);
        }
    } finally {
        holdHistory = false; holdOneLease = false;
        for (const item of [...historyGates, ...leaseGates]) item.release();
        await page.unroute('**/api/messages/history', historyRoute);
        await page.unroute('**/api/messages/retention', leaseRoute);
        await page.evaluate(() => { window.__retentionRaceObserver?.disconnect(); cancelAnimationFrame(window.__historyFirstPaintRaf); });
        await page.locator('.uni-tabbar__item').nth(0).click();
        await page.locator('.conversation-row').filter({ hasText: returnTitle }).click();
        for (const group of groups) await api(manager, '/api/conversations/' + group.id + '?dissolveGroup=true', undefined, 'DELETE');
    }
};
