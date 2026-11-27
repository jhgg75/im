import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { get } from 'node:http';

const assembly = resolve(process.env.IM_TEST_HOST_DLL || '.dbg/http-trial-build/IMApp.HttpApi.Host.dll');
await mkdir('.dbg', { recursive: true });
const working = await mkdtemp(resolve('.dbg/http-policy-'));
const reservation = createServer();
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const origin = `http://127.0.0.1:${port}`;
let child;
const messageKey = randomBytes(32).toString('base64');
const jwtKey = randomBytes(48).toString('base64');
async function start(configuredOrigin) {
    const env = { ...process.env, ASPNETCORE_ENVIRONMENT: 'Production', ASPNETCORE_URLS: origin,
        DatabaseProvider: 'SQLite', ConnectionStrings__DefaultConnection: `Data Source=${working}/test.db`,
        ChatEncryption__Key: messageKey, Jwt__Key: jwtKey,
        ChatEncryption__MediaPath: `${working}/media`, Networking__InsecureHttpOrigin: configuredOrigin };
    let diagnostics = '';
    child = spawn('dotnet', [assembly], { cwd: working, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const capture = chunk => { diagnostics = (diagnostics + chunk.toString()).slice(-6000); };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    for (let attempt = 0; attempt < 120; attempt++) {
        if (child.exitCode !== null) throw new Error(`API exited ${child.exitCode}: ${diagnostics}`);
        try { return await fetch(`${origin}/transport-policy-check`, { signal: AbortSignal.timeout(500) }); }
        catch { await new Promise(resolve => setTimeout(resolve, 250)); }
    }
    throw new Error('API startup timeout');
}
async function stop() {
    if (!child || child.exitCode !== null) return;
    const closed = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await closed;
}
try {
    assert.equal((await start('')).status, 403, 'HTTPS-only by default, even on loopback in Production');
    await stop();
    assert.equal((await start(origin)).status, 404, 'Configured HTTP origin reaches routing');
    const wrongHostStatus = await new Promise((resolve, reject) => {
        get(`${origin}/transport-policy-check`, { headers: { Host: 'different.example' } }, response => {
            response.resume();
            resolve(response.statusCode);
        }).on('error', reject);
    });
    assert.equal(wrongHostStatus, 403, 'Different Host cannot use the trial exception');
    await stop();
    assert.equal((await start(`${origin}/unexpected-path`)).status, 403, 'Malformed trial configuration fails closed');
    console.log('PASS: production HTTPS default, explicit HTTP trial, wrong Host rejected, malformed configuration rejected');
} finally { await stop(); }
