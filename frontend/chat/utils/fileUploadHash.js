import { sha256 } from '@noble/hashes/sha2.js';

const pending = new WeakMap();
const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };

export async function hashUploadFile(file) {
    if (typeof Blob === 'undefined' || !(file instanceof Blob) || file.size <= 0 || file.size > 100 * 1024 * 1024) return null;
    if (pending.has(file)) return pending.get(file);
    const task = (async () => {
        const hash = sha256.create();
        try {
            // Bound memory and yield between chunks, including on LAN HTTP without SubtleCrypto.
            for (let offset = 0; offset < file.size; offset += 1024 * 1024) {
                hash.update(new Uint8Array(await file.slice(offset, offset + 1024 * 1024).arrayBuffer()));
                if (file.size > 1024 * 1024) await new Promise(resolve => setTimeout(resolve, 0));
            }
            return { sha256: Array.from(hash.digest(), byte => byte.toString(16).padStart(2, '0')).join(''), size: file.size,
                fileName: file.name || `media.${extensions[file.type.split(';')[0]] || 'bin'}`, contentType: file.type || 'application/octet-stream' };
        } finally { hash.destroy(); }
    })();
    pending.set(file, task);
    try { return await task; } catch { pending.delete(file); return null; }
}

export async function localUploadFile(path) {
    // Only local picker/recorder URLs: never fetch arbitrary network URLs to calculate a hash.
    if (typeof fetch === 'undefined' || typeof File === 'undefined' || typeof path !== 'string' || !/^(blob:|data:)/.test(path)) return null;
    try {
        const response = await fetch(path);
        if (!response.ok) return null;
        const blob = await response.blob();
        return new File([blob], `media.${extensions[blob.type.split(';')[0]] || 'bin'}`, { type: blob.type });
    } catch { return null; }
}
