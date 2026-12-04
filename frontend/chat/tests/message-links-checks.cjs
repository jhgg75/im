const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../utils/messageLinks.js'), 'utf8').replace(/export /g, '');
const split = new Function(source + ';return splitMessageLinks;')();
for (const text of ['https://likuu.co/', '前面 https://example.test/a?q=1&x=2 后面🥹\nhttps://two.test', '网址：https://example.test/。', '(https://example.test/a_(b))', 'www.example.test/path', 'https://例子.测试/中文路径']) {
    const parts = split(text); assert.equal(parts.map(part => part.text).join(''), text); assert(parts.some(part => part.href));
}
assert.equal(split('(https://example.test/a_(b))')[1].text, 'https://example.test/a_(b)');
assert.equal(split('https://example.test/。')[0].href, 'https://example.test/');
for (const text of ['javascript:alert(1)', 'file:///C:/private', 'data:text/html,test', 'https://user:secret@example.test/a', 'https://', '<script>alert(1)</script>']) assert(!split(text).some(part => part.href));
assert.equal(split('www.example.test')[0].href, 'https://www.example.test/');
assert.equal(split('http://192.168.0.2:8080/a')[0].href, 'http://192.168.0.2:8080/a');
console.log('PASS: URLs preserve original text, punctuation, balanced brackets, emoji and line breaks; unsafe schemes and credentials never become links');
