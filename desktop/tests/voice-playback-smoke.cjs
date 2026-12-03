const assert = require('node:assert/strict');
const { createDecipheriv, randomBytes } = require('node:crypto');

module.exports = async function verifyVoicePlayback({ page, application, api, encrypted, sender, peer, group, voice, bytes, base }) {
    const form = new FormData(); form.append('file', new Blob([bytes], { type: 'audio/webm' }), 'playback.webm');
    const response = await fetch(base + '/api/messages/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + peer.token }, body: form });
    const envelope = await response.json(); assert(response.ok && envelope.success);
    const data = Buffer.from(envelope.data.payload, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', Buffer.from(peer.wire.receiveKey, 'base64'), data.subarray(0, 12));
    cipher.setAAD(Buffer.from('upload')); cipher.setAuthTag(data.subarray(-16));
    const upload = JSON.parse(Buffer.concat([cipher.update(data.subarray(12,-16)), cipher.final()]).toString());
    const incoming = await encrypted(peer, '/api/messages', 'send', { conversationId: group.id, messageType: 4, content: upload.mediaReference,
        extraData: JSON.stringify({ fileName: upload.fileName, fileSize: upload.fileSize, contentType: upload.contentType, duration: 3 }) });
    const own = () => page.locator('#message-' + voice.id + ' .voice-message');
    const other = () => page.locator('#message-' + incoming.id + ' .voice-message');
    await other().waitFor();
    const arrangement = await own().evaluate(element => {
        const icon = element.querySelector('.voice-message-icon'), duration = element.querySelector('.voice-duration');
        return { durationBeforeIcon: duration.getBoundingClientRect().right <= icon.getBoundingClientRect().left,
            background: getComputedStyle(icon).backgroundColor, mirrored: new DOMMatrix(getComputedStyle(icon).transform).a < 0 };
    });
    assert.equal(arrangement.durationBeforeIcon, true); assert.equal(arrangement.background, 'rgba(0, 0, 0, 0)'); assert.equal(arrangement.mirrored, true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
        window.voicePlaybackQA = [];
        window.voicePlaybackEvents = [];
        for (const name of ['keydown', 'keyup', 'click']) document.addEventListener(name, event => {
            if (event.target.closest?.('.voice-message')) window.voicePlaybackEvents.push({ event: name, key: event.key, prevented: event.defaultPrevented, at: performance.now() });
        }, true);
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function(...args) {
            const id = window.voicePlaybackQA.push(this);
            window.voicePlaybackEvents.push({ event: 'play()', id, at: performance.now() });
            for (const name of ['playing', 'waiting', 'pause', 'ended', 'error']) this.addEventListener(name, () => {
                window.voicePlaybackEvents.push({ event: name, id, at: performance.now(), paused: this.paused, currentTime: this.currentTime, duration: this.duration, error: this.error?.code });
            });
            return play.apply(this, args);
        };
    });
    const idleBounds = await own().boundingBox();
    async function phases(selector) {
        return page.evaluate(async selector => {
            const target = document.querySelector(selector), samples = new Set(), start = performance.now();
            const bounds = target.getBoundingClientRect(); let moved = false;
            while (performance.now() - start < 1000) {
                samples.add([getComputedStyle(target.querySelector('.voice-message-wave-one')).opacity, getComputedStyle(target.querySelector('.voice-message-wave-two')).opacity].join(','));
                const next = target.getBoundingClientRect(); moved ||= Math.abs(next.width - bounds.width) > 0.1 || Math.abs(next.height - bounds.height) > 0.1;
                await new Promise(requestAnimationFrame);
            }
            return { samples: [...samples], moved };
        }, selector);
    }
    await own().click(); await own().and(page.locator('.is-playing')).waitFor();
    assert.equal(await other().getAttribute('aria-pressed'), 'false');
    const motion = await phases('#message-' + voice.id + ' .voice-message');
    assert.equal(motion.samples.length, 3); assert.equal(motion.moved, false);
    await own().click(); await page.locator('.voice-message.is-playing').waitFor({ state: 'hidden' });
    const stoppedBounds = await own().boundingBox(); assert.equal(stoppedBounds.width, idleBounds.width); assert.equal(stoppedBounds.height, idleBounds.height);
    await own().click(); await own().and(page.locator('.is-playing')).waitFor();
    await other().click(); await other().and(page.locator('.is-playing')).waitFor();
    assert.equal(await page.locator('.voice-message.is-playing').count(), 1);
    assert.equal(await page.evaluate(() => window.voicePlaybackQA.at(-2).paused), true);
    await other().press('Space'); await page.locator('.voice-message.is-playing').waitFor({ state: 'hidden', timeout: 1000 });
    try {
        await other().press('Enter'); await other().and(page.locator('.is-playing')).waitFor({ timeout: 7000 });
    } catch (error) {
        console.log('Voice keyboard diagnostic:', await page.evaluate(() => ({ events: window.voicePlaybackEvents,
            active: document.activeElement?.outerHTML?.slice(0, 300), audios: window.voicePlaybackQA.map(audio => ({ paused: audio.paused, currentTime: audio.currentTime, duration: audio.duration, error: audio.error?.code })) })));
        throw error;
    }
    await page.locator('.voice-message.is-playing').waitFor({ state: 'hidden', timeout: 10000 });
    assert.equal(await other().getAttribute('aria-pressed'), 'false');
    console.log('PASS: real outgoing/incoming audio drives three wave phases without resizing; click/keyboard stop, single playback and natural completion');

    const alternate = await api(sender, '/api/conversations/group', { title: '语音切换验收 ' + randomBytes(3).toString('hex'), initialMembers: [peer.userId] });
    await own().click(); await own().and(page.locator('.is-playing')).waitFor();
    await page.locator('.conversation-row').filter({ hasText: alternate.title }).click();
    await page.locator('.conversation-row').filter({ hasText: group.title }).click();
    await own().waitFor(); assert.equal(await page.locator('.voice-message.is-playing').count(), 0);
    assert.equal(await page.evaluate(() => window.voicePlaybackQA.at(-1).paused), true);
    await other().click(); await other().and(page.locator('.is-playing')).waitFor();
    await encrypted(peer, '/api/messages/recall', 'recall', { messageId: incoming.id });
    await other().waitFor({ state: 'hidden' }); assert.equal(await page.evaluate(() => window.voicePlaybackQA.at(-1).paused), true);

    await page.locator('.rail-menu-button').click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click();
    await page.getByRole('tab', { name: '通用', exact: true }).click(); await page.getByLabel('外观', { exact: true }).selectOption('dark');
    await page.locator('.rail-dialog-close').click(); await own().click(); await own().and(page.locator('.is-playing')).waitFor();
    assert.match(await own().locator('.voice-message-wave-one').evaluate(element => getComputedStyle(element).animationName), /voice-wave-near/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await own().locator('.voice-message-wave-one').evaluate(element => getComputedStyle(element).animationName), 'none');
    assert.equal(await own().getAttribute('aria-pressed'), 'true'); await own().click();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const native = await application.browserWindow(page);
    await native.evaluate(window => { window.setMinimumSize(320, 480); window.setSize(390, 844); });
    await page.goto(base + '/#/pages/chat/chat?id=' + encodeURIComponent(group.id));
    await own().waitFor(); await own().click(); await own().and(page.locator('.is-playing')).waitFor();
    assert.equal((await phases('#message-' + voice.id + ' .voice-message')).samples.length, 3);
    await own().click(); await page.locator('.voice-message.is-playing').waitFor({ state: 'hidden' });
    console.log('PASS: conversation switch and recall stop audio; dark theme, reduced-motion preference and actual 390px layout retain correct playback state');
};
