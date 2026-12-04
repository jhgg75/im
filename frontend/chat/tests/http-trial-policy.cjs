const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '../utils/request.js'), 'utf8')
    .replace(/^import .*$/mg, '')
    .replace(/import\.meta\.env\.VITE_IM_API_URL/g, "''").replace(/export default request;/g, '').replace(/export /g, '');
function policy(protocol, enabled, stored = '') {
    const origin = `${protocol}//192.0.2.1:8080`;
    const removed = [];
    return new Function('window', 'uni', 'process', source + '\nreturn {getBaseUrl, shouldUseStoredBaseUrl, removed: uni.removed};')(
        { location: { protocol, origin }, __IMAPP_CONFIG__: { allowInsecureHttp: enabled } },
        { removed, getStorageSync: () => stored, removeStorageSync: key => removed.push(key) },
        { env: { NODE_ENV: 'production' } }
    );
}
assert.throws(() => policy('http:', false).getBaseUrl(), /HTTPS/);
assert.equal(policy('https:', false).getBaseUrl(), '');
assert.equal(policy('http:', true).getBaseUrl(), '');
assert.equal(policy('http:', true, 'http://192.0.2.1:8080').getBaseUrl(), 'http://192.0.2.1:8080');
assert.equal(policy('http:', true).shouldUseStoredBaseUrl('http://another.example'), false);
assert.equal(policy('https:', true).shouldUseStoredBaseUrl('http://192.0.2.1:8080'), false);
const migrated = policy('http:', true, 'http://another.example');
assert.equal(migrated.getBaseUrl(), '');
assert.deepEqual(migrated.removed, ['serverBaseUrl']);
console.log('PASS: HTTPS default, explicit same-origin HTTP trial and stale cross-origin URL cleanup');
