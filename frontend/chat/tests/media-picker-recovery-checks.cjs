const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../utils/mediaPicker.js'), 'utf8').replace(/^import .*$/mg, '').replace(/export /g, '');
const window = new EventTarget(), inputs = [], urls = new Set();
let family = 'pc', clicks = 0, complete = 0, fail = 0, nextUrl = 0;
class Input extends EventTarget {
    files = [];
    attributes = {};
    setAttribute(name, value) { this.attributes[name] = value; }
    click() { clicks++; }
    remove() { inputs.splice(inputs.indexOf(this), 1); }
}
const picker = new Function('getClientType', 'document', 'window', 'URL', source + '; return {chooseImage, chooseVideo, chooseFile};')(
    () => family, { createElement: () => new Input(), body: { appendChild: input => inputs.push(input) } }, window,
    { createObjectURL: () => { const url = 'blob:' + ++nextUrl; urls.add(url); return url; }, revokeObjectURL: url => urls.delete(url) }
);
(async () => {
    const callbacks = { fail: () => fail++, complete: () => complete++ };
    const pending = picker.chooseImage(callbacks);
    assert.equal(picker.chooseVideo(callbacks), pending, 'Repeated clicks must not launch another native dialog');
    assert.equal(clicks, 1);
    inputs[0].dispatchEvent(new Event('cancel'));
    assert.equal(pending.pending, false); assert.equal(inputs.length, 0); assert.equal(fail, 1); assert.equal(complete, 1);
    picker.chooseFile(callbacks); window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus'));
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.equal(inputs.length, 0, 'Legacy WebViews without cancel must recover after focus returns');
    assert.equal(fail, 2);
    picker.chooseImage(callbacks); window.dispatchEvent(new Event('hashchange'));
    assert.equal(inputs.length, 0); assert.equal(fail, 3, 'Route changes cancel a stale selection');
    let selected;
    picker.chooseImage({ count: 2, sourceType: ['camera'], success: value => selected = value });
    assert.equal(inputs[0].attributes.capture, undefined, 'PC file selection must not pretend to capture a camera');
    inputs[0].files = [{ name: 'one.png' }, { name: 'two.png' }, { name: 'three.png' }];
    inputs[0].dispatchEvent(new Event('change'));
    assert.equal(selected.tempFiles.length, 2); assert.equal(inputs.length, 0); assert.equal(urls.size, 2);
    selected.release(selected.tempFilePaths[0]); selected.release(); selected.release(); assert.equal(urls.size, 0);
    family = 'mobile';
    const camera = picker.chooseImage({ sourceType: ['camera'], ...callbacks });
    assert.equal(inputs[0].attributes.capture, 'environment'); camera.cancel();
    const retry = picker.chooseFile(callbacks); retry.cancel(); assert.equal(inputs.length, 0);
    console.log('PASS: native picker cancellation, legacy focus fallback, duplicate clicks, route cleanup, URL release, PC selection and mobile camera capture');
})().catch(error => { console.error(error); process.exitCode = 1; });
