import { messageApi } from './api.js';

const maxImageBytes = 20 * 1024 * 1024;
const maxDataUrlLength = 4 * Math.ceil(maxImageBytes / 3) + 64;

function imageType(bytes) {
    const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12));
    const signature = String.fromCharCode(...header);
    if (signature.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
    if (signature.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (/^GIF8[79]a/.test(signature)) return 'image/gif';
    if (signature.startsWith('RIFF') && signature.slice(8) === 'WEBP') return 'image/webp';
    throw Error('图片格式无法识别');
}

function asDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error('图片读取失败'));
        reader.readAsDataURL(blob);
    });
}

async function asClipboardPng(original) {
    const url = URL.createObjectURL(original);
    const image = new Image();
    let canvas;
    try {
        image.src = url;
        await image.decode();
        if (image.naturalWidth * image.naturalHeight > 40000000) throw Error('图片分辨率过大，请选择4000万像素以内的图片');
        if (original.type === 'image/png') return original;
        canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw Error('图片读取失败');
        return png;
    } finally {
        URL.revokeObjectURL(url);
        if (canvas) canvas.width = canvas.height = 1;
    }
}

async function prepareImage(reference, stillAvailable) {
    const bytes = await messageApi.downloadFile(reference);
    if (!stillAvailable()) throw Error('附件已撤回或不可用');
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > maxImageBytes) throw Error('图片读取失败');
    const original = new Blob([bytes], { type: imageType(bytes) });
    const [png, dataUrl] = await Promise.all([asClipboardPng(original), asDataUrl(original)]);
    if (!stillAvailable()) throw Error('附件已撤回或不可用');
    // Rich editors can paste the original animation. Bitmap-only applications receive a PNG.
    return { png, dataUrl };
}

export async function copyChatImage(reference, stillAvailable) {
    const desktopCopy = window.imDesktop?.copyChatImage;
    if (window.imDesktop && !desktopCopy) throw Error('请更新 IM 客户端后复制图片');
    if (!desktopCopy && (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')) throw Error('当前环境不支持复制图片');
    if (!reference || !stillAvailable()) throw Error('附件已撤回或不可用');
    const image = prepareImage(reference, stillAvailable);
    if (desktopCopy) {
        const { png, dataUrl } = await image;
        const bytes = await png.arrayBuffer();
        if (!stillAvailable()) throw Error('附件已撤回或不可用');
        try { await desktopCopy(bytes, dataUrl); }
        catch { throw Error('复制失败，请重试'); }
        return;
    }
    const png = image.then(value => value.png);
    const html = image.then(({ dataUrl }) => new Blob(['<img data-im-chat-image="1" src="', dataUrl, '">'], { type: 'text/html' }));
    // Start writing in the click handler, before downloading the protected image consumes user activation.
    const write = navigator.clipboard.write([new ClipboardItem({ 'image/png': png, 'text/html': html })]);
    await Promise.all([png, html, write]);
}

export function readCopiedChatImage(html) {
    if (!html || html.length > maxDataUrlLength + 4096 || !html.includes('data-im-chat-image')) return null;
    const template = document.createElement('template');
    template.innerHTML = html;
    const source = template.content.querySelector('img[data-im-chat-image="1"]')?.getAttribute('src');
    if (!source || source.length > maxDataUrlLength) return null;
    const match = /^data:image\/(gif|jpeg|webp|png);base64,/i.exec(source);
    if (!match) return null;
    try {
        const binary = atob(source.slice(match[0].length));
        if (!binary.length || binary.length > maxImageBytes) return null;
        const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
        const type = imageType(bytes.buffer);
        if (type !== 'image/' + match[1].toLowerCase()) return null;
        return new File([bytes], 'image.' + match[1].toLowerCase(), { type });
    } catch { return null; }
}
