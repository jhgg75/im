import { reactive } from 'vue';
import { stickerApi } from './api.js';
import { getBaseUrl, getUserInfo } from './request.js';

export const stickerLibrary = reactive({ context: '', catalog: null, groups: [], itemsById: {}, revision: 0, loaded: false, loading: false, saving: false, error: '' });
let pending;
const context = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}`;

export async function loadStickerLibrary(refresh = false) {
    const key = context();
    if (stickerLibrary.context !== key) {
        pending = null;
        Object.assign(stickerLibrary, { context: key, catalog: null, groups: [], itemsById: {}, revision: 0, loaded: false, loading: false, saving: false, error: '' });
    }
    if (pending) return pending;
    if (stickerLibrary.loaded && !refresh) return;
    stickerLibrary.loading = true; stickerLibrary.error = '';
    const task = (async () => {
        try {
            const [catalog, selection] = await Promise.all([stickerLibrary.catalog || stickerApi.library(), stickerApi.mine()]);
            if (context() !== key) return;
            if (selection.revision >= stickerLibrary.revision) Object.assign(stickerLibrary, { groups: selection.groups, revision: selection.revision });
            Object.assign(stickerLibrary, { catalog, loaded: true });
            catalog.packs.forEach(pack => { if (pack.cover) stickerLibrary.itemsById[pack.cover.id] = pack.cover; });
        } catch (error) {
            if (context() === key) stickerLibrary.error = error.message || '表情加载失败';
        } finally { if (context() === key) stickerLibrary.loading = false; if (pending === task) pending = null; }
    })();
    pending = task;
    return task;
}

export async function saveStickerGroups(groups) {
    if (stickerLibrary.saving) return false;
    const key = context();
    stickerLibrary.saving = true; stickerLibrary.error = '';
    try {
        const selection = await stickerApi.save({ revision: stickerLibrary.revision, groups });
        if (context() !== key) return false;
        Object.assign(stickerLibrary, { groups: selection.groups, revision: selection.revision, loaded: true });
        return true;
    } catch (error) {
        if (context() === key) {
            await loadStickerLibrary(true);
            stickerLibrary.error = error.message || '表情保存失败';
        }
        return false;
    } finally { if (context() === key) stickerLibrary.saving = false; }
}

export function stickerItems() {
    return stickerLibrary.itemsById;
}

export async function loadStickerPage(query) {
    const key = context(), page = await stickerApi.items(query);
    if (context() !== key) throw Error('账号已切换，请刷新后重试');
    page.items.forEach(item => { stickerLibrary.itemsById[item.id] = item; });
    return page;
}

export async function resolveStickerItems(ids) {
    const key = context();
    const missing = [...new Set(ids)].filter(id => !stickerLibrary.itemsById[id]);
    for (let offset = 0; offset < missing.length; offset += 100) {
        const items = await stickerApi.resolve(missing.slice(offset, offset + 100));
        if (context() !== key) throw Error('账号已切换，请刷新后重试');
        items.forEach(item => { stickerLibrary.itemsById[item.id] = item; });
    }
    return ids.map(id => stickerLibrary.itemsById[id]).filter(Boolean);
}

export async function getStickerPackIds(id) { return stickerApi.packIds(id); }

export function cloneStickerGroups() { return stickerLibrary.groups.map(group => ({ ...group, stickerIds: [...group.stickerIds] })); }
