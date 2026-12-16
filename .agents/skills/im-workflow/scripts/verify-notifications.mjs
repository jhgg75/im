import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { access, copyFile, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const dll = join(root, 'backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll');
await access(dll).catch(() => { throw Error('请先执行 dotnet build backend/IMApp/src/IMApp.HttpApi.Host -c Release'); });

// Do not inherit connection strings, server URLs, test accounts or proxy settings.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(PATH|SYSTEMROOT|WINDIR|HOME|USERPROFILE|TEMP|TMP|TMPDIR|DOTNET_ROOT)$/i.test(key)));
const temp = await realpath(tmpdir());
const work = await mkdtemp(join(temp, 'im-notifications-'));
const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
const options = { cwd: work, windowsHide: true, signal: controller.signal, killSignal: 'SIGKILL' };

async function runTests(args, base) {
    const child = spawn(process.execPath, args, {
        ...options, timeout: 90_000, stdio: base ? 'ignore' : 'inherit',
        env: base ? { ...env, IM_TEST_API_URL: base, NODE_PATH: join(root, 'frontend/chat/node_modules') } : env
    });
    const [code, signal] = await once(child, 'close');
    if (base && !signal) {
        const file = join(work, 'TestResults/acceptance', basename(args[0], '.mjs') + '.json');
        const { checks } = JSON.parse(await readFile(file, 'utf8'));
        const failed = checks.filter(check => !check.passed);
        console.log(`${args[0]} ${checks.length - failed.length}/${checks.length}`);
        for (const check of failed) console.error('FAIL', check.name);
        if (!checks.length || failed.length) throw Error('验收未通过');
    }
    if (code !== 0) throw Error(`${args[0]} 运行失败 (${signal || code})`);
}

let host;
try {
    await runTests(['--test', ...['client-platform-unread-checks.cjs', 'tray-unread-summary-checks.cjs', 'notification-delivery-checks.cjs']
        .map(file => join(root, 'frontend/chat/tests', file))]);

    // Kestrel allocates its own port. Only use the loopback address announced by this child.
    host = spawn('dotnet', [dll], {
        ...options, stdio: ['ignore', 'pipe', 'ignore'],
        env: {
            ...env, ASPNETCORE_ENVIRONMENT: 'Development', ASPNETCORE_URLS: 'http://127.0.0.1:0',
            DatabaseProvider: 'SQLite', ConnectionStrings__Default: 'Data Source=notifications.db',
            ChatEncryption__MediaPath: join(work, 'media'), ChatEncryption__Key: randomBytes(32).toString('base64'),
            Jwt__Key: randomBytes(48).toString('base64')
        }
    });
    let timer;
    const base = await new Promise((ready, reject) => {
        timer = setTimeout(() => reject(Error('隔离 API 启动超时')), 45_000);
        host.once('error', reject);
        host.once('close', () => {
            reject(Error('隔离 API 提前退出'));
            controller.abort(); // Never continue sending fixtures after losing our listener.
        });
        createInterface({ input: host.stdout }).on('line', line => {
            const match = line.match(/Now listening on: (http:\/\/127\.0\.0\.1:[1-9]\d*)\s*$/);
            if (match) ready(match[1]);
        });
    }).finally(() => clearTimeout(timer));
    await access(join(work, 'notifications.db'));

    // Both fixtures resolve TestResults relative to their own module. Copy them, leaving existing reports intact.
    await mkdir(join(work, 'tests/acceptance'), { recursive: true });
    for (const file of ['chat-notification-details-acceptance.mjs', 'conversation-read-sync-acceptance.mjs']) {
        const relative = join('tests/acceptance', file);
        await copyFile(join(root, relative), join(work, relative));
        controller.signal.throwIfAborted();
        await runTests([relative], base);
    }
} finally {
    if (host?.pid && host.exitCode === null && !host.signalCode) {
        const closed = once(host, 'close');
        host.kill('SIGKILL');
        await closed;
    }
    if (await realpath(work) !== work || dirname(work) !== temp) throw Error('临时目录位置已变化，停止清理');
    await rm(work, { recursive: true, maxRetries: 4 });
}
