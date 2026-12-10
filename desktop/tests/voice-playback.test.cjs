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
    const audios = [], notices = [], timers = new Map();
    let timerId = 0;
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
    const context = { Audio, markRaw: value => value, showToast: text => notices.push(text), emojiList: [],
        setTimeout: callback => { const id = ++timerId; timers.set(id, callback); return id; },
        clearTimeout: id => timers.delete(id) };
    for (const match of script.matchAll(/^import (.*?) from .*$/mg)) {
        const specifier = match[1];
        const names = specifier.startsWith('{') ? specifier.slice(1,-1).split(',').map(name => name.trim()) : [specifier];
        for (const name of names) if (!(name in context)) context[name] = {};
    }
    const options = vm.runInNewContext('(function(){' + script.replace(/^import .*$/mg, '').replace('export default', 'return') + '})()', context);
    const instance = { conversationId: 'chat', active: true, disposed: false, chatUnavailable: false, messageMenu: null,
        voiceAudio: null, voiceMessageId: '', playingVoiceMessageId: '', voicePlaybackRevision: 0, messages: [], replyingTo: null,
        favoriteImages: [], droppedFiles: [], clearVideoUploads() {}, ensureMediaLink: async () => true };
    for (const name of ['stopVoicePlayback','releaseVoiceAudio','playVoiceMessage','handleMessageRecalled','clearDroppedFiles']) instance[name] = options.methods[name].bind(instance);
    return { instance, options, context, audios, notices, timers };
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
    f.context.Audio.prototype.play = () => Promise.reject(Object.assign(Error('Playback requires a click'), { name: 'NotAllowedError' }));
    await f.instance.playVoiceMessage(message('one')); assert.equal(f.instance.voiceAudio, null); assert.equal(f.notices.length, 1);
    f = fixture(); f.instance.ensureMediaLink = async () => false;
    await f.instance.playVoiceMessage(message('one')); assert.equal(f.audios.length, 0); assert.equal(f.notices.length, 1);
    f = fixture(); await f.instance.playVoiceMessage(message('one')); f.audios[0].emit('error');
    await new Promise(setImmediate); f.audios[1].emit('error');
    assert.equal(f.instance.voiceMessageId, ''); assert.equal(f.notices.length, 1);
});

test('network failure refreshes the media ticket once and ignores duplicate/late failures', async () => {
    const f = fixture(), state = f.instance, renewals = [];
    state.ensureMediaLink = async (_item, options) => { renewals.push(options?.force); return true; };
    await state.playVoiceMessage(message('one'));
    const first = f.audios[0]; first.emit('error'); first.emit('error');
    await new Promise(setImmediate);
    assert.deepEqual(renewals, [false, true]); assert.equal(f.audios.length, 2);
    first.emit('playing'); first.emit('pause'); assert.equal(state.voiceMessageId, 'one');
    f.audios[1].emit('playing'); assert.equal(state.playingVoiceMessageId, 'one');
    assert.equal(f.timers.size, 0); assert.deepEqual(f.notices, []);
    f.audios[1].emit('error'); assert.equal(state.voiceMessageId, ''); assert.equal(f.notices.length, 1);
});

test('canceling a failed voice while its ticket refresh is pending cannot restart it', async () => {
    const f = fixture(); let renewed;
    f.instance.ensureMediaLink = (_item, options) => options?.force ? new Promise(resolve => { renewed = resolve; }) : Promise.resolve(true);
    await f.instance.playVoiceMessage(message('one')); f.audios[0].emit('error');
    await f.instance.playVoiceMessage(message('one')); renewed(true); await new Promise(setImmediate);
    assert.equal(f.instance.voiceMessageId, ''); assert.equal(f.audios.length, 1); assert.equal(f.timers.size, 0);
});

test('a valid cached voice starts on the click stack; stalled loads have a bounded retry', async () => {
    const f = fixture(); const pending=f.instance.playVoiceMessage({ ...message('one'), mediaExpiresAt:new Date(Date.now()+120000).toISOString() });
    assert.equal(f.audios.length, 1, 'No media renewal await before play on a cached source'); await pending;
    const expire = async () => { const [id,callback] = [...f.timers][0]; f.timers.delete(id); callback(); await new Promise(setImmediate); };
    await expire(); assert.equal(f.audios.length, 2); assert.equal(f.notices.length, 0);
    await expire(); assert.equal(f.instance.voiceMessageId, ''); assert.equal(f.timers.size, 0);
    assert.deepEqual(f.notices, ['语音加载超时，请重试']);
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

test('forced media renewal bypasses the cached expiry and coalesces concurrent refreshes', async () => {
    const f=fixture();let resolve,requests=0;
    f.context.messageApi.renewMedia=()=>{requests++;return new Promise(done=>{resolve=done;});};
    const item={...message('one'),mediaReference:'media1.fixture',mediaExpiresAt:new Date(Date.now()+120000).toISOString()};
    const ensure=f.options.methods.ensureMediaLink.bind(f.instance);
    assert.equal(await ensure(item),true);assert.equal(requests,0);
    const first=ensure(item,{force:true}),second=ensure(item,{force:true});
    assert.equal(requests,1);resolve({url:'/fresh',expiresAt:new Date(Date.now()+180000).toISOString()});
    assert.deepEqual(await Promise.all([first,second]),[true,true]);assert.equal(item.content,'/fresh');assert.equal(item.pendingMediaLink,null);
});

test('only definitive missing sticker responses remove favorites; transient failures keep them retryable', async () => {
    for (const status of [404, 410, 401, 500, undefined]) {
        const f = fixture(), item = { reference: 'media1.old', messageId: 'old' }; let saves = 0;
        f.instance.favoriteImages = [item]; f.instance.saveFavoriteImages = () => saves++;
        f.context.messageApi.saveFavoriteImage = async () => { throw Object.assign(Error('unavailable'), { statusCode: status }); };
        const available = await f.options.methods.ensureMediaLink.call(f.instance, item, { force: true });
        assert.equal(available, false); assert.equal(f.instance.favoriteImages.length, [404,410].includes(status) ? 0 : 1);
        assert.equal(saves, [404,410].includes(status) ? 1 : 0);
    }
});

test('a legacy saved sticker is migrated to its independent account-owned asset', async () => {
    const f = fixture(), item = { reference: 'media1.old', messageId: 'old' }; let saves = 0;
    f.instance.favoriteImages = [item]; f.instance.saveFavoriteImages = () => saves++;
    f.context.messageApi.saveFavoriteImage = async () => ({ reference: 'file1.independent', url: '/favorite', expiresAt: new Date(Date.now()+120000).toISOString() });
    assert.equal(await f.options.methods.ensureMediaLink.call(f.instance, item), true);
    assert.equal(item.independent, true); assert.equal(item.reference, 'file1.independent'); assert.equal(item.content, '/favorite'); assert.equal(saves, 1);
});

function recorderFixture(){
    const f=fixture();const streams=[],recorders=[],files=[];
    class Recorder {
        static mime='audio/webm';
        constructor(stream){this.stream=stream;this.mimeType=Recorder.mime;this.state='inactive';recorders.push(this);}
        start(){this.state='recording';}
        stop(){this.state='inactive';}
    }
    const getStream=()=>{const stream={stops:0,getTracks:()=>[{stop:()=>{stream.stops++;}}]};streams.push(stream);return stream;};
    f.context.MediaRecorder=Recorder;f.context.Blob=Blob;f.context.File=File;
    f.context.navigator={mediaDevices:{getUserMedia:async()=>getStream()}};
    Object.assign(f.instance,{sending:false,isRecording:false,isStartingRecording:false,recordingRequestRevision:0,h5MediaRecorder:null,h5RecordStream:null,
        canUseH5VoiceRecorder:()=>true,startRecordingTimer:()=>{},finishVoiceFile:async file=>{files.push(file);f.instance.resetRecordingState();}});
    for(const name of ['startVoiceRecording','stopVoiceRecording','cancelVoiceRecording','resetRecordingState'])f.instance[name]=f.options.methods[name].bind(f.instance);
    return {...f,streams,recorders,files,Recorder,getStream};
}

test('cancel and immediate rerecord ignore old chunks, stop and error events; MP4 uses an m4a file',async()=>{
    const f=recorderFixture();await f.instance.startVoiceRecording();const old=f.recorders[0];
    f.instance.cancelVoiceRecording();f.Recorder.mime='audio/mp4';await f.instance.startVoiceRecording();const current=f.recorders[1];
    old.ondataavailable({data:new Blob(['canceled'])});old.onstop();old.onerror();
    assert.equal(f.files.length,0);assert.equal(f.instance.isRecording,true);
    current.ondataavailable({data:new Blob(['new-recording'])});current.stop();current.onstop();
    assert.equal(f.files.length,1);assert.equal(await f.files[0].text(),'new-recording');assert.match(f.files[0].name,/\.m4a$/);assert.equal(f.files[0].type,'audio/mp4');
    assert(f.streams.every(stream=>stream.stops>0));assert.equal(f.instance.h5RecordStream,null);assert.deepEqual(f.notices,[]);
});

test('repeated record clicks request one microphone stream and canceled permission requests cannot start recording',async()=>{
    const f=recorderFixture();let resolve,requests=0;
    f.context.navigator.mediaDevices.getUserMedia=()=>{requests++;return new Promise(done=>{resolve=done;});};
    const first=f.instance.startVoiceRecording();await f.instance.startVoiceRecording();assert.equal(requests,1);
    f.instance.cancelVoiceRecording();const stream=f.getStream();resolve(stream);await first;
    assert.equal(f.recorders.length,0);assert.equal(f.instance.isStartingRecording,false);assert.equal(stream.stops,1);
});

test('recorder setup failures and empty recordings release the microphone without sending an unusable clip',async()=>{
    let f=recorderFixture();f.context.MediaRecorder=class{constructor(){throw Error('Unsupported recorder');}};
    await f.instance.startVoiceRecording();assert(f.streams[0].stops>0);assert.equal(f.instance.isStartingRecording,false);assert.equal(f.instance.isRecording,false);
    f=recorderFixture();await f.instance.startVoiceRecording();const current=f.recorders[0];current.stop();current.onstop();
    assert.equal(f.files.length,0);assert.deepEqual(f.notices,['录音失败']);assert.equal(f.instance.h5RecordStream,null);
});
