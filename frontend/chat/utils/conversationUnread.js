// Keep raw unreadCount for history/read progress and muted [N条] previews.
export function conversationBadgeCount(items) {
    return (items || []).reduce((sum, item) => sum + (item.isMuted ? 0 : Math.max(0, Number(item.unreadCount) || 0)), 0);
}
