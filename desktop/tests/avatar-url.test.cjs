const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/avatarUrl.js'), 'utf8');
const loaded = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('avatar initials keep the first visible grapheme in modern and legacy browsers', async () => {
    const profile = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/userProfile.js'), 'utf8');
    for (const environment of ['', 'const Intl = {};\n']) {
        const { avatarInitial } = await import('data:text/javascript;base64,' + Buffer.from(environment + profile).toString('base64'));
        for (const [name, initial] of [['🥚🥚', '🥚'], ['👩🏽‍💻你好', '👩🏽‍💻'], ['🇨🇳用户', '🇨🇳'],
            ['👨‍👩‍👧‍👦家人', '👨‍👩‍👧‍👦'], ['e\u0301cho', 'e\u0301'], ['张三', '张'], ['alice', 'a'], ['', '?']]) {
            assert.equal(avatarInitial(name), initial);
        }
    }
});

test('uploaded avatars follow the active service origin after HTTP to HTTPS or port changes', async () => {
    const { normalizeAvatarUrl } = await loaded;
    for (const avatar of ['http://192.0.2.1:8080/uploads/avatars/account_file.jpg',
        '/uploads/avatars/account_file.jpg', 'https://192.0.2.1:8443/uploads/avatars/account_file.jpg']) {
        assert.equal(normalizeAvatarUrl(avatar, 'https://192.0.2.1'), 'https://192.0.2.1/uploads/avatars/account_file.jpg');
    }
    assert.equal(normalizeAvatarUrl('http://im.example.test/uploads/avatars/a.png?v=2', 'https://im.example.test:8443'),
        'https://im.example.test:8443/uploads/avatars/a.png?v=2');
});

test('third-party avatars, unrelated paths and origins with credentials are not rewritten', async () => {
    const { normalizeAvatarUrl } = await loaded;
    for (const avatar of ['https://avatars.githubusercontent.com/u/123?v=4',
        'http://external.example/uploads/avatars/a.jpg', 'http://im.example.test.evil.test/uploads/avatars/a.jpg',
        'http://im.example.test/uploads/files/a.jpg', 'http://im.example.test/uploads/avatars/../file.jpg',
        'http://user:secret@im.example.test/uploads/avatars/a.jpg', 'data:image/png;base64,AA==', '', null]) {
        assert.equal(normalizeAvatarUrl(avatar, 'https://im.example.test'), avatar);
    }
    assert.equal(normalizeAvatarUrl('/uploads/avatars/a.jpg', ''), '/uploads/avatars/a.jpg');
});

test('normalization covers messages, replies, group mosaics, moments and cached profiles without editing chat text', async () => {
    const { normalizeAvatarFields } = await loaded;
    const old = 'http://im.example.test:8080/uploads/avatars/a.jpg';
    const correct = 'https://im.example.test/uploads/avatars/a.jpg';
    const payload = { avatar: old, conversations: [{ avatarMembers: [{ avatar: old }] }],
        messages: [{ senderAvatar: old, content: old, extraData: JSON.stringify({ avatar: old }), replyToMessage: { senderAvatar: old } }],
        moments: [{ actorAvatar: old, comments: [{ avatar: old }] }], requests: [{ receiverAvatar: old }],
        url: old, payload: 'encrypted-envelope', thirdParty: { avatar: 'https://external.example/a.jpg' } };
    assert.equal(normalizeAvatarFields(payload, 'https://im.example.test'), payload);
    assert.equal(payload.avatar, correct);
    assert.equal(payload.conversations[0].avatarMembers[0].avatar, correct);
    assert.equal(payload.messages[0].senderAvatar, correct);
    assert.equal(payload.messages[0].replyToMessage.senderAvatar, correct);
    assert.equal(payload.moments[0].actorAvatar, correct);
    assert.equal(payload.moments[0].comments[0].avatar, correct);
    assert.equal(payload.requests[0].receiverAvatar, correct);
    assert.equal(payload.messages[0].content, old);
    assert.equal(payload.messages[0].extraData, JSON.stringify({ avatar: old }));
    assert.equal(payload.url, old);
    assert.equal(payload.payload, 'encrypted-envelope');
    assert.equal(payload.thirdParty.avatar, 'https://external.example/a.jpg');
    assert.equal(normalizeAvatarFields(null, 'https://im.example.test'), null);
});
