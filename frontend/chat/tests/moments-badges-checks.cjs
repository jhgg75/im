const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let owner = 'first', dot = false, count = 0;
const source = fs.readFileSync(path.resolve(__dirname, '../utils/tabbar.js'), 'utf8').replace(/^import .*$/mg, '').replace(/export /g, '');
const uni = {
    setTabBarBadge: options => { if (options.index === 2) count = Number(options.text); options.success(); },
    removeTabBarBadge: options => { if (options.index === 2) count = 0; options.success(); },
    showTabBarRedDot: options => { assert.equal(options.index, 2); dot = true; options.success(); },
    hideTabBarRedDot: options => { assert.equal(options.index, 2); dot = false; options.success(); }
};
const sync = new Function('uni', 'getUserInfo', 'window', source + ';return syncTabBarBadges;')(uni, () => ({ id: owner }), {});
(async () => {
    await sync({ momentNotificationCount: 0, hasUnseenMoments: true }); assert(dot && count === 0);
    await sync({ momentNotificationCount: 3 }); assert(!dot && count === 3);
    await sync({ momentNotificationCount: 0 }); assert(dot && count === 0, 'Reading interactions does not discard unseen friend posts');
    await sync({ hasUnseenMoments: false }); assert(!dot && count === 0);
    await sync({ hasUnseenMoments: true }); owner = 'second';
    await sync({ unreadCount: 1 }); assert(!dot && count === 0, 'Changing accounts cannot retain the previous account badge');
    console.log('PASS: friend-post dot, interaction-count priority, independent clearing and account isolation');
})().catch(error => { console.error(error); process.exitCode = 1; });
