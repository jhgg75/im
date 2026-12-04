import { reactive } from 'vue';
import { stickerApi } from './api.js';
import { getBaseUrl, getUserInfo } from './request.js';

export const stickerLibrary = reactive({ context: '', catalog: null, groups: [], revision: 0, loaded: false, loading: false, saving: false, error: '' });
let pending;
const context = () => `${getBaseUrl()}:${getUserInfo()?.id || getUserInfo()?.userId || ''}`;

export async function loadStickerLibrary(refresh = false) {
    const key = context();
    if (stickerLibrary.context !== key) {
        pending = null;
        Object.assign(stickerLibrary, { context: key, catalog: null, groups: [], revision: 0, loaded: false, loading: false, saving: false, error: '' });
    }
    if (pending) return pending;
    if (stickerLibrary.loaded && !refresh) return;
    stickerLibrary.loading = true; stickerLibrary.error = '';
    const task = (async () => {
        try {
            const [catalog, selection] = await Promise.all([stickerLibrary.catalog || stickerApi.catalog(), stickerApi.mine()]);
            if (context() !== key) return;
            if (selection.revision >= stickerLibrary.revision) Object.assign(stickerLibrary, { groups: selection.groups, revision: selection.revision });
            Object.assign(stickerLibrary, { catalog, loaded: true });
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
    return Object.fromEntries((stickerLibrary.catalog?.packs || []).flatMap(pack => pack.items).map(item => [item.id, item]));
}

export function cloneStickerGroups() { return stickerLibrary.groups.map(group => ({ ...group, stickerIds: [...group.stickerIds] })); }
