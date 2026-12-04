const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeItems, popupBounds, MAX_ROWS } = require('../tray-notice.cjs');

test('Unread rows exclude silent chats, validate input and bound group avatars', () => {
    const chat = { id: 'abc-123', unreadCount: 3, title: '<img onerror=alert(1)>', avatar: '/uploads/avatar.jpg', type: 2,
        avatarMembers: Array.from({ length: 12 }, () => ({ displayName: '阿林', avatar: 'javascript:alert(1)' })) };
    const rows = normalizeItems([chat, chat, { ...chat, id: 'silent', isMuted: true },
        { ...chat, id: 'mention', isMuted: true, hasUnreadMention: true },
        { ...chat, id: '../file' }, { ...chat, id: 'invalid', unreadCount: NaN }, { ...chat, id: 'zero', unreadCount: 0 }], 'http://localhost:3000');
    assert.deepEqual(rows.map(row => row.id), ['abc-123', 'mention']);
    assert.equal(rows[0].avatar, 'http://localhost:3000/uploads/avatar.jpg');
    assert.equal(rows[0].members.length, 9);
    assert(rows[0].members.every(member => member.avatar === ''));
    assert.equal(rows[0].title, chat.title, 'Renderer must insert user titles as text');
    assert.equal(normalizeItems([{ ...chat, avatar: 'https://name:pass@localhost/file' }], 'https://localhost')[0].avatar, '');
    assert.equal(normalizeItems([{ ...chat, avatar: 'https://other.example/file' }], 'https://localhost')[0].avatar, 'https://other.example/file');
    assert.equal(normalizeItems([{ ...chat, avatar: 'http://other.example/file' }], 'https://localhost')[0].avatar, '');
});

test('Popup is capped at ten rows and clamped on different monitors and taskbar edges', () => {
    assert.equal(MAX_ROWS, 10);
    for (const area of [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: -1280, y: -120, width: 1280, height: 680 }]) {
        for (const anchor of [
            { x: area.x + area.width - 30, y: area.y + area.height, width: 24, height: 40 },
            { x: area.x, y: area.y - 40, width: 24, height: 40 },
            { x: area.x - 40, y: area.y + 100, width: 40, height: 24 }
        ]) {
            const { bounds, capacity } = popupBounds(anchor, area, 11);
            assert(capacity <= 10 && capacity > 0);
            assert(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width);
            assert(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height);
        }
    }
    assert.equal(popupBounds({ x: 800, y: 1040, width: 24, height: 40 }, { x: 0, y: 0, width: 1920, height: 1040 }, 1).bounds.height, 98);
});
