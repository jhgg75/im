const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/messageOutbox.js'), 'utf8');
const { createMessageOutbox } = vm.runInNewContext(source.replace(/^import .*$/mg, '').replace(/export function/g, 'function') + '\n({createMessageOutbox})', { reactive: value => value, console });
const tick = () => new Promise(resolve => setImmediate(resolve));
const sender = { userId: 'sender', nickname: 'Test' };
const payload = (id, content = id) => ({ clientMessageId: id, conversationId: 'group', messageType: 1, content });

test('rapid sends snapshot independent messages, show immediately, and submit one at a time in order', async () => {
    const pending = [], calls = [], received = [];
    const box = createMessageOutbox({ canSend: () => true, onSent: value => received.push(value), send: request => {
        calls.push(request); return new Promise(resolve => pending.push(() => resolve({ id: request.clientMessageId })));
    } });
    const first = payload('one'), entry = box.enqueue(first, sender);
    first.content = 'next draft'; box.enqueue(payload('two'), sender);
    assert.equal(entry.content, 'one'); assert.equal(calls.length, 1); assert.equal(box.state.entries.length, 2);
    assert.equal(entry.deliveryState, 'sending'); assert.equal(box.state.entries[1].deliveryState, 'queued');
    pending.shift()(); await tick(); assert.equal(calls[1].content, 'two');
    pending.shift()(); await tick(); assert.equal(received.length, 2); assert.equal(box.state.running, false);
});

test('failed messages retry with the same identifier, ignore repeated retry clicks, and do not block later drafts', async () => {
    let failed = true, retry;
    const calls = [], box = createMessageOutbox({ canSend: () => true, onSent: () => {}, send: request => {
        calls.push(request.clientMessageId);
        if (failed) { failed = false; return Promise.reject(Error('Network unavailable')); }
        return new Promise(resolve => { retry = resolve; });
    } });
    box.enqueue(payload('stable'), sender); await tick();
    assert.equal(box.state.entries[0].deliveryState, 'failed');
    box.retry('stable'); box.retry('stable'); assert.equal(calls.length, 2);
    retry({ id: 'stable' }); await tick(); assert(calls.every(id => id === 'stable'));
    assert.equal(box.state.entries[0].deliveryState, 'sent');
});

test('a realtime acknowledgement remains successful when the HTTP acknowledgement is lost', async () => {
    let reject;
    const box = createMessageOutbox({ canSend: () => true, onSent: () => {}, send: () => new Promise((_, fail) => { reject = fail; }) });
    box.enqueue(payload('committed'), sender);
    box.acknowledge({ id: 'committed', senderId: 'someone-else', conversationId: 'group' });
    assert.equal(box.state.entries[0].deliveryState, 'sending');
    box.acknowledge({ id: 'committed', senderId: 'sender', conversationId: 'group' });
    reject(Error('Response lost')); await tick();
    assert.equal(box.state.entries[0].deliveryState, 'sent'); assert.equal(box.state.running, false);
});

test('session changes stop queued work from being sent as another user; UI listener failure cannot duplicate a commit', async () => {
    let valid = false, calls = 0;
    const box = createMessageOutbox({ canSend: () => valid, onSent: () => { throw Error('Detached UI'); }, send: async request => { calls++; return { id: request.clientMessageId }; } });
    box.enqueue(payload('guarded'), sender); await tick(); assert.equal(calls, 0);
    valid = true; box.retry('guarded'); await tick(); assert.equal(calls, 1);
    assert.equal(box.state.entries[0].deliveryState, 'sent');
});
