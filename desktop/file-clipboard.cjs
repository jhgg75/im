const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fileURLToPath } = require('node:url');

const fileList = 'text/uri-list';
const legacyFileList = 'electron application/osclipboard;format="FileNameW"';
const maxFiles = 10;
const partSize = 4 * 1024 * 1024;
const lifetime = 60 * 60 * 1000;

async function clipboardPaths(clipboard) {
    const items = await clipboard.read();
    const item = items.find(entry => entry.types.includes(fileList));
    const legacy = items.find(entry => entry.types.includes(legacyFileList));
    if (!item && !legacy) return null;
    const data = await (item || legacy).getType(item ? fileList : legacyFileList);
    if (data.size > 65536) return [];
    if (!item) return Buffer.from(await data.arrayBuffer()).toString('utf16le').split('\0').filter(Boolean);
    return (await data.text()).split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => fileURLToPath(line));
}

function createFileClipboard(clipboard) {
    const selections = new Map();
    return {
        async read() {
            const paths = await clipboardPaths(clipboard);
            if (!paths) return null;
            if (!paths.length || paths.length > maxFiles) return { error: '一次最多发送 10 个文件' };
            if (paths.some(file => !/^[a-z]:\\/i.test(file) || file.includes(':', 2))) {
                return { error: '请选择本机文件后重新复制' };
            }

            let stats;
            try { stats = await Promise.all(paths.map(file => fs.lstat(file))); }
            catch { return { error: '复制的文件已不可用，请重新复制' }; }
            if (stats.some(stat => !stat.isFile() || stat.isSymbolicLink())) {
                return { error: '暂不支持文件夹，请先压缩后发送' };
            }
            if (stats.some(stat => !stat.size || !Number.isSafeInteger(stat.size))) return { error: '不能发送空文件' };

            const now = Date.now();
            for (const [id, entry] of selections) if (now - entry.at > lifetime) selections.delete(id);
            while (selections.size + paths.length > 60) selections.delete(selections.keys().next().value);
            const files = paths.map((file, index) => {
                const id = randomUUID(), stat = stats[index];
                selections.set(id, { file, stat, at: now });
                return { id, name: path.basename(file), size: stat.size };
            });
            return { files };
        },
        async part(id, start, end) {
            const entry = selections.get(id);
            if (!entry || Date.now() - entry.at > lifetime || !Number.isSafeInteger(start) ||
                !Number.isSafeInteger(end) || start < 0 || end <= start || end > entry.stat.size || end - start > partSize) {
                throw Error('复制的文件已失效，请重新复制');
            }
            const file = await fs.open(entry.file, 'r');
            try {
                const stat = await file.stat();
                if (!stat.isFile() || stat.ino !== entry.stat.ino || stat.dev !== entry.stat.dev ||
                    stat.size !== entry.stat.size || stat.mtimeMs !== entry.stat.mtimeMs) {
                    throw Error('复制的文件已更改，请重新复制');
                }
                const bytes = Buffer.alloc(end - start);
                for (let offset = 0; offset < bytes.length;) {
                    const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, start + offset);
                    if (!bytesRead) throw Error('读取复制的文件失败');
                    offset += bytesRead;
                }
                entry.at = Date.now();
                return bytes;
            } finally { await file.close(); }
        },
        release: id => selections.delete(id)
    };
}

async function writeChatImage(clipboard, ClipboardItem, png, dataUrl) {
    const maxPixels = 40000000;
    const maxOriginalBytes = 20 * 1024 * 1024;
    if (!(png instanceof ArrayBuffer) || png.byteLength < 24 || png.byteLength > maxPixels * 5 ||
        typeof dataUrl !== 'string' || dataUrl.length > 4 * Math.ceil(maxOriginalBytes / 3) + 64 ||
        !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) {
        throw Error('图片格式无法识别');
    }
    const header = Buffer.from(png, 0, 24);
    const width = header.readUInt32BE(16), height = header.readUInt32BE(20);
    if (header.toString('hex', 0, 8) !== '89504e470d0a1a0a' || header.toString('ascii', 12, 16) !== 'IHDR' ||
        !width || !height || width * height > maxPixels) throw Error('图片格式无法识别');
    await clipboard.write([new ClipboardItem({
        'image/png': new Blob([png], { type: 'image/png' }),
        'text/html': '<img data-im-chat-image="1" src="' + dataUrl + '">'
    })]);
}

module.exports = { createFileClipboard, writeChatImage };
