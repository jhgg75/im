const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseOAuthReturn, createOAuthReturn } = require('../oauth-return.cjs');

const ticket = crypto.randomBytes(32).toString('base64url');
const link = `imapp://oauth/complete?provider=github&ticket=${ticket}`;
test('OAuth return URI contains only a supported provider and public ticket', () => {
    assert.deepEqual(parseOAuthReturn(link), { provider: 'github', ticket });
    for (const value of [link + '&token=secret', link + '&provider=gitee', link + '#fragment', link.replace('oauth/', 'evil/'),
        link.replace('imapp:', 'https:'), link.replace('github', 'unknown'), 'imapp://oauth/complete?provider=github&ticket=short']) {
        assert.equal(parseOAuthReturn(value), null);
    }
});

test('Pending handoff is encrypted, restartable, origin-bound and retains only wake metadata after login', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'im-oauth-')), file = path.join(root, 'handoff.dat');
    const key = crypto.randomBytes(32);
    const safeStorage = { isEncryptionAvailable: () => true,
        encryptString: value => { const nonce = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, nonce); return Buffer.concat([nonce, cipher.update(value), cipher.final(), cipher.getAuthTag()]); },
        decryptString: value => { const decipher = crypto.createDecipheriv('aes-256-gcm', key, value.subarray(0, 12)); decipher.setAuthTag(value.subarray(-16)); return Buffer.concat([decipher.update(value.subarray(12, -16)), decipher.final()]).toString(); }
    };
    let origin = 'https://im.example', time = Date.now();
    const settings = { file, safeStorage, getOrigin: () => origin, now: () => time };
    const flow = { provider: 'github', ticket, secret: crypto.randomBytes(32).toString('base64url'), expiresAt: new Date(time + 600000).toISOString(), authorizationUrl: origin + '/api/auth/github/authorize?ticket=' + ticket };
    const first = createOAuthReturn(settings); await first.register(flow);
    assert(!(await fs.readFile(file)).includes(Buffer.from(flow.secret)));
    const restarted = createOAuthReturn(settings);
    assert.equal((await restarted.pending()).secret, flow.secret);
    assert.deepEqual(await restarted.accept(link), { provider: 'github', ticket });
    assert.equal(await restarted.accept(link.replace('github', 'gitee')), null);
    origin = 'https://another.example'; assert.equal(await createOAuthReturn(settings).accept(link), null);
    origin = 'https://im.example';
    await restarted.clear({ provider: 'github', ticket, completed: true });
    assert.equal(await restarted.pending(), null);
    assert(!safeStorage.decryptString(await fs.readFile(file)).includes(flow.secret));
    assert.deepEqual(await createOAuthReturn(settings).accept(link), { provider: 'github', ticket });
    time += 600001; assert.equal(await restarted.accept(link), null);
    const invalid = { ...flow, expiresAt: new Date(time + 600000).toISOString(), authorizationUrl: 'https://evil.example/?ticket=' + ticket };
    await assert.rejects(restarted.register(invalid));
});

test('Cancellation and missing OS encryption cannot persist a redeemable secret', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'im-oauth-')), file = path.join(root, 'handoff.dat');
    const origin = 'https://im.example';
    const flow = { provider: 'github', ticket, secret: crypto.randomBytes(32).toString('base64url'), expiresAt: new Date(Date.now() + 600000).toISOString(), authorizationUrl: origin + '/api/auth/github/authorize?ticket=' + ticket };
    const settings = { file, safeStorage: { isEncryptionAvailable: () => false }, getOrigin: () => origin };
    const manager = createOAuthReturn(settings); await manager.register(flow);
    assert.equal((await manager.pending()).ticket, ticket);
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
    assert.equal(await createOAuthReturn(settings).pending(), null);
    await manager.clear({ provider: 'github', ticket });
    assert.equal(await manager.accept(link), null);
});
