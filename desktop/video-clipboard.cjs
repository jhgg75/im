const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const types = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm' };

function createVideoClipboard(clipboard) {
    const selected = new Map();
    return {
        async read() {
            let buffer;
            if (clipboard.readBuffer) buffer = clipboard.readBuffer('FileNameW');
            else {
                const format = 'electron application/osclipboard;format="FileNameW"';
                const item = (await clipboard.read()).find(item => item.types.includes(format));
                if (!item) return null;
                buffer = Buffer.from(await (await item.getType(format)).arrayBuffer());
            }
            if (!buffer?.length || buffer.length > 65536 || buffer.length % 2) return null;
            const names = buffer.toString('utf16le').split('\0').filter(Boolean);
            if (names.length !== 1) return null;
            const file = names[0], type = types[path.extname(file).toLowerCase()];
            if (!type || !/^[a-z]:\\/i.test(file) || file.includes(':', 2)) return null;
            const stat = await fs.lstat(file);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || !Number.isSafeInteger(stat.size)) return null;
            const id = randomUUID();
            for (const [key, value] of selected) if (Date.now() - value.at > 3600000) selected.delete(key);
            if (selected.size >= 8) selected.delete(selected.keys().next().value);
            selected.set(id, { file, size: stat.size, modified: stat.mtimeMs, at: Date.now() });
            return { id, name: path.basename(file), type, size: stat.size };
        },
        async part(id, start, end) {
            const entry = selected.get(id);
            if (!entry || Date.now() - entry.at > 3600000 || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > entry.size || end - start > 4 * 1024 * 1024) throw Error('复制的视频已失效，请重新复制');
            const stat = await fs.lstat(entry.file);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== entry.size || stat.mtimeMs !== entry.modified) throw Error('视频文件已更改，请重新复制');
            const file = await fs.open(entry.file, 'r');
            try {
                const bytes = Buffer.alloc(end - start); let offset = 0;
                while (offset < bytes.length) { const result = await file.read(bytes, offset, bytes.length - offset, start + offset); if (!result.bytesRead) throw Error('读取视频失败'); offset += result.bytesRead; }
                entry.at = Date.now();
                return bytes;
            } finally { await file.close(); }
        },
        release: id => selected.delete(id)
    };
}
module.exports = { createVideoClipboard };
