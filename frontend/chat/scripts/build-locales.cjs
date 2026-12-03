const fs = require('node:fs');
const path = require('node:path');
const { Converter } = require('opencc-js');
const root = path.join(__dirname, '../locales');
const english = JSON.parse(fs.readFileSync(path.join(root, 'en.json'), 'utf8'));
const convert = Converter({ from: 'cn', to: 'tw' });
const keys = Object.keys(english).sort();
const resources = {
    'zh-Hans': Object.fromEntries(keys.map(key => [key, key])),
    'zh-Hant': Object.fromEntries(keys.map(key => [key, convert(key)]))
};
for (const [locale, messages] of Object.entries(resources)) {
    const file = path.join(root, locale + '.json'), expected = JSON.stringify(messages, null, 2) + '\n';
    if (process.argv.includes('--check')) {
        if (fs.readFileSync(file, 'utf8') !== expected) throw Error(locale + ' resource needs regeneration');
    } else fs.writeFileSync(file, expected);
}
for (const [key, value] of Object.entries(english)) {
    if (!value || /[\u3400-\u9fff]/.test(value)) throw Error('Incomplete English translation: ' + key);
    const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',');
    if (placeholders(key) !== placeholders(value)) throw Error('Placeholder mismatch: ' + key);
}
console.log('PASS: ' + keys.length + ' complete Simplified Chinese, Traditional Chinese and English messages with matching placeholders');
