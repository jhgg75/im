const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('hidden desktop and browser messages never create OS toasts or ask for notification permission', async () => {
    let notifications = 0, prompts = 0;
    const attention = [];
    class Notification {
        static permission = 'granted';
        static async requestPermission() { prompts++; return 'granted'; }
        constructor() { notifications++; }
    }
    const context = { Notification, window: { Notification, imDesktop: {
        notifyIncomingMessage: (...args) => attention.push(args)
    } }, document: { visibilityState: 'hidden' }, uni: { setStorageSync() {} } };
    const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/notifications.js'), 'utf8')
        .replaceAll('export ', '') + '\n({notifyIncomingMessage,notifyIncomingFriendRequest,ensureNotificationPermission})';
    const api = vm.runInNewContext(source, context);
    await api.notifyIncomingMessage({ shouldNotify: true, senderName: 'DK', content: 'New message', type: 1 });
    assert.equal(attention.length, 1);
    await api.notifyIncomingMessage({ shouldNotify: false, senderName: 'Muted', content: 'Silent' });
    await api.notifyIncomingFriendRequest({ isNewRequest: true });
    assert.equal(attention.length, 2);
    assert.equal(await api.ensureNotificationPermission(), false);
    delete context.window.imDesktop;
    for (const permission of ['granted', 'denied', 'default']) {
        Notification.permission = permission;
        await api.notifyIncomingMessage({ shouldNotify: true, senderName: 'Web', content: 'Browser message' });
    }
    assert.equal(notifications, 0);
    assert.equal(prompts, 0);
});

test('message sound respects the saved setting, mute gate and burst limit', async () => {
    let enabled, tone, starts = 0, clock = 2000, closed = 0;
    const frequencies = [];
    const listeners = new Map();
    class AudioContext {
        state = 'suspended';
        currentTime = 0;
        destination = {};
        resume() { this.state = 'running'; return Promise.resolve(); }
        close() { this.state = 'closed'; closed++; return Promise.resolve(); }
        createOscillator() {
            return { frequency: {}, connect() {}, disconnect() {}, start() { starts++; frequencies.push(this.frequency.value); }, stop() {} };
        }
        createGain() {
            return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
                connect() {}, disconnect() {} };
        }
    }
    const context = {
        Date: { now: () => clock },
        window: { AudioContext, imDesktop: { notifyIncomingMessage() {} },
            addEventListener: (name, handler) => listeners.set(name, handler),
            removeEventListener: name => listeners.delete(name) },
        uni: { getStorageSync: key => key.endsWith('-tone') ? tone : enabled,
            setStorageSync: (key, value) => { if (key.endsWith('-tone')) tone = value; else enabled = value; } }
    };
    const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/notifications.js'), 'utf8')
        .replaceAll('export ', '') + '\n({initializeMessageSound,disposeMessageSound,notifyIncomingMessage,setMessageSoundEnabled,isMessageSoundEnabled,setMessageSoundTone,getMessageSoundTone,playMessageSound})';
    const api = vm.runInNewContext(source, context);
    api.initializeMessageSound();
    assert.equal(api.isMessageSoundEnabled(), true);
    await api.notifyIncomingMessage({ shouldNotify: false });
    assert.equal(starts, 0);
    await api.notifyIncomingMessage({ shouldNotify: true, senderName: 'DK', content: 'Hello' });
    assert.equal(starts, 2);
    await api.notifyIncomingMessage({ shouldNotify: true });
    assert.equal(starts, 2, 'a message burst produces one short sound');
    api.setMessageSoundEnabled(false);
    clock += 1100;
    await api.notifyIncomingMessage({ shouldNotify: true });
    assert.equal(starts, 2);
    assert.equal(enabled, false);
    api.setMessageSoundEnabled(true);
    await api.notifyIncomingMessage({ shouldNotify: true });
    assert.equal(starts, 4);
    api.setMessageSoundTone('soft');
    assert.equal(tone, 'soft');
    api.playMessageSound(true);
    assert.equal(frequencies.at(-1), 523);
    api.setMessageSoundTone('invalid');
    assert.equal(api.getMessageSoundTone(), 'soft');
    api.setMessageSoundTone('bell');
    api.playMessageSound(true);
    assert.deepEqual(frequencies.slice(-2), [1318, 1046]);
    api.disposeMessageSound();
    assert.equal(listeners.size, 0);
    assert.equal(closed, 2);
});
