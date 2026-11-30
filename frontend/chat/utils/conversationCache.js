// Decrypted summaries stay in memory for the current login only, never in browser storage.
export const conversationCache = { owner: '', items: [], loaded: false, dirty: false, revision: 0, activeId: '', keyword: '', scrollTop: 0 };
export function clearConversationCache() {
    Object.assign(conversationCache, { owner: '', items: [], loaded: false, dirty: false, revision: 0, activeId: '', keyword: '', scrollTop: 0 });
}
