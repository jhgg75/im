const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../utils/clientSession.js'), 'utf8').replace(/export /g, '');
function platform(navigator, system = {}) { return new Function('navigator','uni',source + '; return getClientType();')(navigator,{getSystemInfoSync:()=>system}); }
assert.equal(platform({userAgent:'Windows NT 10.0',platform:'Win32',maxTouchPoints:0,innerWidth:390}), 'pc');
assert.equal(platform({userAgent:'iPhone Mobile',platform:'iPhone',maxTouchPoints:5}), 'mobile');
assert.equal(platform({userAgent:'Android',platform:'Linux armv8',maxTouchPoints:5}), 'mobile');
assert.equal(platform({userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5}), 'mobile');
assert.equal(platform(undefined,{platform:'android'}), 'mobile');
const code = fs.readFileSync(path.join(__dirname, '../utils/conversationUnread.js'), 'utf8').replace(/export /g,'');
const count = new Function(code+';return conversationBadgeCount;')();
const items = [{isMuted:true,unreadCount:99},{isMuted:false,unreadCount:3},{isMuted:true,unreadCount:1,hasUnreadMention:true}];
assert.equal(count(items),3); assert.equal(items[0].unreadCount,99);
assert.equal(count([{isMuted:true,unreadCount:8}]),0);
items[0].isMuted=false; assert.equal(count(items),102);
items[0].unreadCount=0; assert.equal(count(items),3);
console.log('PASS: device family ignores viewport changes; muted messages retain raw unread progress but do not inflate badges');
