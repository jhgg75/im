const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '../../frontend/chat/package.json'));
const { parse } = req('@vue/compiler-sfc');
const shared = req('@dcloudio/uni-cli-shared');
const original = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/components/chat/ChatPanel.vue'), 'utf8');

function fixture() {
    const audios = [], notices = [];
    class Audio {
        constructor() { this.events = new Map(); this.pauses = 0; this.loads = 0; audios.push(this); }
        addEventListener(event, handler) { this.events.set(event, handler); }
        emit(event) { this.events.get(event)?.(); }
        play() { return Promise.resolve(); }
        pause() { this.pauses++; this.emit('pause'); }
        removeAttribute(name) { delete this[name]; }
        load() { this.loads++; }
    }
    shared.initPreContext('h5');
    const script = shared.preJs(parse(original).descriptor.script.content);
    const context = { Audio, markRaw: value => value, showToast: text => notices.push(text), emojiList: [] };
    for (const match of script.matchAll(/^import (.*?) from .*$/mg)) {
        const specifier = match[1];
        const names = specifier.startsWith('{') ? specifier.slice(1,-1).split(',').map(name => name.trim()) : [specifier];
        for (const name of names) if (!(name in context)) context[name] = {};
    }
    const options = vm.runInNewContext('(function(){' + script.replace(/^import .*$/mg, '').replace('export default', 'return') + '})()', context);
    const instance = { conversationId: 'chat', active: true, disposed: false, chatUnavailable: false, messageMenu: null,
        voiceAudio: null, voiceMessageId: '', playingVoiceMessageId: '', voicePlaybackRevision: 0, messages: [], replyingTo: null,
        ensureMediaLink: async () => true };
    for (const name of ['stopVoicePlayback','playVoiceMessage','handleMessageRecalled']) instance[name] = options.methods[name].bind(instance);
    return { instance, options, context, audios, notices };
}
const message = id => ({ id, content: '/voice/' + id, type: 4 });

test('voice animation follows actual playing/waiting/end events, rather than a click or download', async () => {
    const f = fixture(), state = f.instance;
    await state.playVoiceMessage(message('one'));
    assert.equal(state.voiceMessageId, 'one'); assert.equal(state.playingVoiceMessageId, '');
    f.audios[0].emit('playing'); assert.equal(state.playingVoiceMessageId, 'one');
    f.audios[0].emit('waiting'); assert.equal(state.playingVoiceMessageId, '');
    f.audios[0].emit('playing'); assert.equal(state.playingVoiceMessageId, 'one');
    f.audios[0].emit('ended'); assert.equal(state.voiceAudio, null); assert.equal(state.playingVoiceMessageId, '');
    assert.equal(f.audios[0].loads, 1); assert.deepEqual(f.notices, []);
});

test('switching voices stops the previous audio and ignores its late events; clicking again stops', async () => {
    const f = fixture(), state = f.instance;
    await state.playVoiceMessage(message('one')); const old = f.audios[0]; old.emit('playing');
    await state.playVoiceMessage(message('two')); const current = f.audios[1]; current.emit('playing');
    assert.equal(old.pauses, 1); assert.equal(old.src, undefined);
    old.emit('error'); old.emit('ended'); old.emit('playing');
    assert.equal(state.playingVoiceMessageId, 'two'); assert.deepEqual(f.notices, []);
    await state.playVoiceMessage(message('two')); assert.equal(state.voiceAudio, null); assert.equal(current.pauses, 1);
});

test('rapid selection and cancellation cannot start a stale media link response', async () => {
    const f = fixture(), state = f.instance, pending = new Map();
    state.ensureMediaLink = item => new Promise(resolve => pending.set(item.id, resolve));
    const first = state.playVoiceMessage(message('one')), second = state.playVoiceMessage(message('two'));
    pending.get('two')(true); await second; assert.equal(f.audios.length, 1);
    pending.get('one')(true); await first; assert.equal(f.audios.length, 1); assert.equal(state.voiceMessageId, 'two');
    const third = state.playVoiceMessage(message('three')); await state.playVoiceMessage(message('three'));
    pending.get('three')(true); await third; assert.equal(f.audios.length, 1); assert.equal(state.voiceMessageId, '');
});

test('play rejection, resource errors and unavailable media reset playback with one useful error', async () => {
    let f = fixture();
    f.context.Audio.prototype.play = () => Promise.reject(Error('NotAllowedError'));
    await f.instance.playVoiceMessage(message('one')); assert.equal(f.instance.voiceAudio, null); assert.equal(f.notices.length, 1);
    f = fixture(); f.instance.ensureMediaLink = async () => false;
    await f.instance.playVoiceMessage(message('one')); assert.equal(f.audios.length, 0); assert.equal(f.notices.length, 1);
    f = fixture(); await f.instance.playVoiceMessage(message('one')); f.audios[0].emit('error');
    assert.equal(f.instance.voiceMessageId, ''); assert.equal(f.notices.length, 1);
});

test('pause, recall, conversation changes and inactive panels release playback', async () => {
    const f = fixture(), state = f.instance;
    await state.playVoiceMessage(message('one')); f.audios[0].emit('pause'); assert.equal(state.voiceAudio, null);
    await state.playVoiceMessage(message('two')); state.handleMessageRecalled({ conversationId: 'chat', messageId: 'two' });
    assert.equal(state.voiceMessageId, '');
    await state.playVoiceMessage(message('three')); f.options.watch.conversationId.call(state); assert.equal(state.voiceAudio, null);
    await state.playVoiceMessage(message('four'));
    for (const name of ['closeMessageMenu','closeMoreSheet','closeFavoritesModal']) state[name] = () => {};
    state.active = false; f.options.watch.active.call(state, false); assert.equal(state.voiceAudio, null);
    await state.playVoiceMessage(message('five')); assert.equal(f.audios.length, 4);
    state.active = true; state.disposed = true; await state.playVoiceMessage(message('six')); assert.equal(f.audios.length, 4);
});
