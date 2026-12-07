const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Classic emoji preserve message text, old Unicode, compound emoji and unknown shortcodes', async () => {
    const root = path.resolve(__dirname, '../../frontend/chat');
    const entries = JSON.parse(fs.readFileSync(path.join(root, 'utils/wechatEmoji.json'), 'utf8'));
    const embedded = JSON.parse(fs.readFileSync(path.join(root, 'utils/wechatEmojiAssets.json'), 'utf8'));
    const source = fs.readFileSync(path.join(root, 'utils/emoji.js'), 'utf8').replace("import entries from './wechatEmoji.json';", `const entries = ${JSON.stringify(entries)};`)
        .replace("import embedded from './wechatEmojiAssets.json';", `const embedded = ${JSON.stringify(embedded)};`);
    const { emojiList, canonicalEmoji, splitEmojiText } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    assert.equal(emojiList.length, 109);
    assert.equal(new Set(emojiList).size, 109);
    for (const entry of entries) {
        const bytes = fs.readFileSync(path.join(root, 'static/emoji/wechat', entry.file));
        assert.equal(bytes.readUInt32BE(0), 0x89504e47);
        assert(bytes.readUInt32BE(16) >= 64 && bytes.readUInt32BE(20) >= 64);
        assert.equal(splitEmojiText(entry.token)[0].image, `/static/emoji/wechat/${entry.file}`);
        assert(Buffer.from(embedded.images[entry.file].split(',')[1], 'base64').equals(bytes), 'Embedded pixels preserve the original PNG bytes');
    }
    assert.equal(canonicalEmoji('👍'), '[强]');
    assert.equal(canonicalEmoji('❤️'), '[爱心]');
    assert.equal(canonicalEmoji('constructor'), '');
    for (const content of ['[微笑][捂脸][旺柴][裂开]', '原始  空格\n🥹🥺🫠🫡🫣🫶', '[未知] [图片] 👍🏽 👨‍👩‍👧‍👦 ❤️‍🔥 <script>']) {
        assert.equal(splitEmojiText(content).map(part => part.text).join(''), content);
    }
    assert(splitEmojiText('🥹🥺🫠🫡🫣🫶').every(part => part.image));
    assert(splitEmojiText('👍🏽 👨‍👩‍👧‍👦 ❤️‍🔥').every(part => !part.image), 'Never replace only part of a compound emoji');
});
