const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeImageSelection } = require('../image-viewer.cjs');

test('Image viewer accepts protected chat/moment images only from the active origin', () => {
    const origin = 'https://im.example.com';
    const one = origin + '/api/messages/media/one', two = origin + '/api/moments/media/two';
    assert.deepEqual(normalizeImageSelection({ urls: [one, two, one], current: 1 }, origin), { urls: [one, two], index: 1 });
    assert.deepEqual(normalizeImageSelection({ urls: [one, two], current: two }, origin), { urls: [one, two], index: 1 });
    assert.deepEqual(normalizeImageSelection({ urls: ['/api/messages/media/one', one, '/api/moments/media/two'], current: '/api/moments/media/two' }, origin), { urls: [one, two], index: 1 });
    for (const value of ['file:///C:/Windows/win.ini', 'https://other.example.com/api/messages/media/one', origin + '/api/users/me', origin + '/api/messages/media/../users/me', 'https://user:pass@im.example.com/api/messages/media/one']) {
        assert.throws(() => normalizeImageSelection({ urls: [value] }, origin));
    }
    assert.throws(() => normalizeImageSelection({ urls: [] }, origin));
    assert.throws(() => normalizeImageSelection({ urls: Array(101).fill(one) }, origin));
});
