const UPLOADED_AVATAR_PATH = /^\/uploads\/avatars\/[a-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i;
const AVATAR_FIELDS = new Set(['avatar', 'senderAvatar', 'receiverAvatar', 'actorAvatar', 'conversationAvatar']);

// Uploaded avatars belong to this service. Historical records may retain its old HTTP port.
// Keep third-party avatars and message bodies unchanged; never downgrade an external resource.
export function normalizeAvatarUrl(value, serviceUrl) {
    if (typeof value !== 'string' || !value || !serviceUrl) return value;
    try {
        const service = new URL(serviceUrl);
        const avatar = new URL(value, service.origin);
        if (!['http:', 'https:'].includes(service.protocol) || service.username || service.password ||
            !['http:', 'https:'].includes(avatar.protocol) || avatar.username || avatar.password ||
            avatar.hostname !== service.hostname || !UPLOADED_AVATAR_PATH.test(avatar.pathname)) return value;
        return service.origin + avatar.pathname + avatar.search + avatar.hash;
    } catch { return value; }
}

export function normalizeAvatarFields(value, serviceUrl) {
    const visited = new WeakSet();
    function visit(item, depth) {
        if (!item || typeof item !== 'object' || depth > 16 || visited.has(item)) return;
        visited.add(item);
        for (const key of Object.keys(item)) {
            if (AVATAR_FIELDS.has(key)) item[key] = normalizeAvatarUrl(item[key], serviceUrl);
            else if (item[key] && typeof item[key] === 'object') visit(item[key], depth + 1);
        }
    }
    visit(value, 0);
    return value;
}
