import { gcm } from '@noble/ciphers/aes.js';
import { getBaseUrl, getToken, request, normalizeResponseAvatars } from './request.js';

let current;

function encode(value) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value);
    const escaped = encodeURIComponent(value).replace(/%([\dA-F]{2})/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    return Uint8Array.from(escaped, character => character.charCodeAt(0));
}

function decode(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
    return decodeURIComponent(Array.from(bytes, byte => '%' + byte.toString(16).padStart(2, '0')).join(''));
}

const fromBase64 = value => new Uint8Array(uni.base64ToArrayBuffer(value));
const toBase64 = bytes => uni.arrayBufferToBase64(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

export function resetChatWire() {
    current = null;
}

function getSession() {
    const token = getToken();
    const base = getBaseUrl();
    if (!token) throw new Error('请先登录');
    if (current?.token === token && current.base === base) return current.pending;

    const session = { token, base, pending: null };
    session.pending = request.get('/api/messages/session').then(({ id, sendKey, receiveKey }) => ({
        id,
        sendKey: fromBase64(sendKey),
        receiveKey: fromBase64(receiveKey),
        counter: 0
    })).catch(error => {
        if (current === session) current = null;
        throw error;
    });
    current = session;
    return session.pending;
}

export async function openChatEnvelope(purpose, envelope) {
    const session = await getSession();
    if (typeof envelope?.payload !== 'string') throw new Error('加密响应无效');
    const bytes = fromBase64(envelope.payload);
    const payload = gcm(session.receiveKey, bytes.subarray(0, 12), encode(purpose)).decrypt(bytes.subarray(12));
    return normalizeResponseAvatars(JSON.parse(decode(payload)));
}

export async function postEncrypted(path, purpose, value) {
    const session = await getSession();
    if (session.counter >= 0xffffffff) throw new Error('请重新打开聊天以更新加密会话');
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setUint32(8, ++session.counter);
    const cipher = gcm(session.sendKey, nonce, encode(purpose)).encrypt(encode(JSON.stringify(value)));
    const payload = new Uint8Array(nonce.length + cipher.length);
    payload.set(nonce);
    payload.set(cipher, nonce.length);
    return openChatEnvelope(purpose, await request.post(path, { session: session.id, payload: toBase64(payload) }));
}

export function absoluteMediaUrl(url) {
    return url?.startsWith('/api/messages/media/') ? getBaseUrl() + url : '';
}

export function videoPosterUrl(url) {
    const base = getBaseUrl();
    const path = base && url?.startsWith(base + '/') ? url.slice(base.length) : url;
    return /^\/api\/messages\/media\/[a-zA-Z0-9_.~-]+$/.test(path || '') ? base + path + '/poster' : '';
}

export function normalizeChatMessage(message) {
    if (message?.mediaReference) message.content = absoluteMediaUrl(message.content);
    return message;
}
