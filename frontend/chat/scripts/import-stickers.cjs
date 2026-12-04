// Import only reviewed catalog entries. Never execute upstream scripts or track a moving branch.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const root = path.resolve(__dirname, '../../..');
const catalogPath = path.join(root, 'backend/IMApp/src/IMApp.HttpApi.Host/Resources/sticker-catalog.json');
function dimensions(bytes) {
    if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString())) return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
    if (bytes[0] === 255 && bytes[1] === 216) {
        let offset = 2;
        while (offset < bytes.length) {
            if (bytes[offset++] !== 255) continue;
            while (bytes[offset] === 255) offset++;
            const marker = bytes[offset++];
            if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
            if (marker === 0xda || marker === 0xd9) break;
            offset += bytes.readUInt16BE(offset);
        }
    }
    throw Error('Unrecognized sticker image');
}
(async () => {
    const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
    if (catalog.source !== 'https://github.com/zhaoolee/ChineseBQB' || !/^[a-f0-9]{40}$/.test(catalog.sourceCommit)) throw Error('Unpinned source');
    const items = catalog.packs.flatMap(pack => pack.items);
    let next = 0, total = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
        for (;;) {
            const item = items[next++]; if (!item) break;
            if (!/^\/static\/stickers\/[a-f0-9]{40}\.(jpg|jpeg|png|gif)$/.test(item.url) || !/^[a-f0-9]{40}$/.test(item.gitBlob)) throw Error('Invalid local path');
            const target = path.join(root, 'frontend/chat', item.url.slice(1));
            let bytes;
            try { bytes = await fs.readFile(target); }
            catch (error) {
                if (!process.argv.includes('--download') || error.code !== 'ENOENT') throw error;
                const url = 'https://raw.githubusercontent.com/zhaoolee/ChineseBQB/' + catalog.sourceCommit + '/' + item.sourcePath.split('/').map(encodeURIComponent).join('/');
                // Windows curl uses the system's TLS/network configuration.
                if (process.platform === 'win32') bytes = (await promisify(execFile)('curl.exe', ['--fail', '--silent', '--show-error', '--location', '--retry', '4', '--retry-all-errors', '--connect-timeout', '10', '--max-time', '30', url], { encoding: 'buffer', maxBuffer: 1024 * 1024, windowsHide: true })).stdout;
                else {
                    const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
                    if (!response.ok) throw Error('Source HTTP ' + response.status + ': ' + item.sourcePath);
                    bytes = Buffer.from(await response.arrayBuffer());
                }
                await fs.mkdir(path.dirname(target), { recursive: true });
            }
            const blob = createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
            const hash = createHash('sha256').update(bytes).digest('hex');
            const [width, height] = dimensions(bytes);
            if (blob !== item.gitBlob || bytes.length !== item.size || width < 1 || height < 1 || Math.max(width, height) > 5000) throw Error('Invalid source bytes: ' + item.sourcePath);
            if (process.argv.includes('--download')) {
                await fs.writeFile(target, bytes); Object.assign(item, { width, height, sha256: hash });
            } else if (item.sha256 !== hash || item.width !== width || item.height !== height) throw Error('Stale catalog: ' + item.id);
            total += bytes.length;
        }
    }));
    if (process.argv.includes('--download')) await fs.writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
    console.log(`PASS: ${catalog.packs.length} packs, ${items.length} authenticated images, ${total} bytes; dimensions and SHA-256 checked`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
