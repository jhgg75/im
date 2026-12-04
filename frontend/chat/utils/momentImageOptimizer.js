// Static Moments pictures use a bounded WebP upload only when it saves bytes.
// Animated files remain byte-for-byte intact.
export async function optimizeMomentImage(file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size < 256 * 1024 ||
        typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
    const header = new Uint8Array(await (file.type === 'image/png' ? file : file.slice(0, 32)).arrayBuffer());
    if (file.type === 'image/webp' && String.fromCharCode(...header.slice(12, 16)) === 'VP8X' && (header[20] & 2)) return file;
    if (file.type === 'image/png') {
        for (let offset = 8; offset + 12 <= header.length;) {
            if (String.fromCharCode(...header.slice(offset + 4, offset + 8)) === 'acTL') return file;
            const size = new DataView(header.buffer).getUint32(offset); offset += size + 12;
        }
    }
    const image = await createImageBitmap(file);
    let canvas;
    try {
        if (!image.width || !image.height || image.width * image.height > 40000000) throw Error('图片分辨率过大，请选择4000万像素以内的图片');
        const ratio = Math.min(1, 2560 / Math.max(image.width, image.height));
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * ratio)); canvas.height = Math.max(1, Math.round(image.height * ratio));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .85));
        if (!compressed || compressed.type !== 'image/webp' || compressed.size >= file.size * .95) return file;
        return new File([compressed], file.name.replace(/\.[^.]*$/, '') + '.webp', { type: compressed.type, lastModified: file.lastModified });
    } finally { image.close(); if (canvas) canvas.width = canvas.height = 1; }
}
