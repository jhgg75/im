const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async ({ page, action, ready, latestId, label }) => {
    await page.evaluate(() => {
        window.__historyFirstPaintFrames = [];
        const record = () => {
            const container = [...document.querySelectorAll('.native-scroll')].find(element => element.clientHeight > 0);
            const stack = container?.querySelector('.message-stack-wrap');
            if (stack && getComputedStyle(stack).visibility !== 'hidden' && getComputedStyle(stack).display !== 'none') {
                const viewport = container.getBoundingClientRect();
                const visible = [...container.querySelectorAll('.message-row')].filter(row => {
                    const bounds = row.getBoundingClientRect();
                    return bounds.bottom > viewport.top && bounds.top < viewport.bottom;
                }).map(row => row.id.replace(/^message-/, ''));
                let panel;
                for (let component = container.__vueParentComponent; component; component = component.parent) {
                    if (typeof component.proxy?.positionInitialHistory === 'function') { panel = component.proxy; break; }
                }
                if (visible.length) window.__historyFirstPaintFrames.push({ visible, gap: container.scrollHeight - container.clientHeight - container.scrollTop,
                    top: container.scrollTop, height: container.scrollHeight, viewport: container.clientHeight,
                    pending: panel?.initialScrollPending, active: panel?.active, title: panel?.chatTitle,
                    targetMatches: panel?.getH5ScrollContainer() === container });
            }
            window.__historyFirstPaintRaf = requestAnimationFrame(record);
        };
        window.__historyFirstPaintRaf = requestAnimationFrame(record);
    });
    try {
        await action(); await ready(); await page.waitForTimeout(180);
        const frames = await page.evaluate(() => window.__historyFirstPaintFrames);
        assert(frames.length > 0, 'Refreshed history must become visible: ' + label);
        const invalid = frames.filter(frame => !frame.visible.includes(latestId) || frame.gap > 2);
        assert.equal(invalid.length, 0, label + ' painted older history before positioning the latest messages: ' + JSON.stringify(invalid));
        console.log('PASS UI: ' + label + ' shows the latest messages in every painted frame (' + frames.length + ' frames), without top pagination');
    } catch (error) {
        const evidence = path.resolve('.dbg/first-paint-' + label.replace(/[^a-z0-9]+/gi, '-'));
        await fs.writeFile(evidence + '.json', JSON.stringify(await page.evaluate(() => window.__historyFirstPaintFrames), null, 2));
        await page.screenshot({ path: evidence + '.png', animations: 'disabled' }).catch(() => {});
        throw error;
    } finally { await page.evaluate(() => cancelAnimationFrame(window.__historyFirstPaintRaf)); }
};
