const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const entries = JSON.parse(fs.readFileSync(path.join(root, 'utils/wechatEmoji.json'), 'utf8'));
const images = {}, signature = createHash('sha256');
let total = 0;
for (const entry of entries) {
    if (!/^\d{3}\.png$/.test(entry.file)) throw Error('Invalid classic emoji filename');
    const bytes = fs.readFileSync(path.join(root, 'static/emoji/wechat', entry.file));
    if (bytes.readUInt32BE(0) !== 0x89504e47) throw Error('Invalid classic emoji PNG');
    signature.update(entry.token).update(bytes); total += bytes.length;
    images[entry.file] = 'data:image/png;base64,' + bytes.toString('base64');
}
const output = JSON.stringify({ sourceHash: signature.digest('hex'), images }) + '\n';
const target = path.join(root, 'utils/wechatEmojiAssets.json');
if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== output) throw Error('Classic emoji assets are outdated; run npm run build:emoji');
} else fs.writeFileSync(target, output);
console.log('PASS: embedded ' + entries.length + ' original classic emoji (' + total + ' PNG bytes); panel needs no individual image requests');
