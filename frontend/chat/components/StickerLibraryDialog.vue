<template>
    <view class="sticker-library-overlay" @tap="close">
        <view class="sticker-library-dialog" role="dialog" aria-modal="true" :aria-label="$ui('表情库')" @tap.stop>
            <view class="library-top"><text>{{ $ui('表情库') }}</text><button :disabled="state.saving" :aria-label="$ui('关闭')" @tap="close"><UiIcon name="close" /></button></view>
            <view class="library-search"><UiIcon name="search" /><input v-model="keyword" :placeholder="$ui('搜索表情或表情包')" :aria-label="$ui('搜索表情或表情包')" maxlength="70" /></view>
            <view class="library-body">
                <scroll-view scroll-y class="library-sidebar">
                    <view class="library-group-heading"><text class="library-section">{{ $ui('我的分组') }}</text><button :disabled="state.saving" :aria-label="$ui('新建分组')" @tap="newGroup"><UiIcon name="plus" /></button></view>
                    <button v-for="group in state.groups" :key="group.id" class="library-nav" :class="{ selected: selected === 'group:' + group.id }" @tap="choose('group:' + group.id)"><image v-if="allItems[group.stickerIds[0]]" :src="allItems[group.stickerIds[0]].thumbnailUrl || allItems[group.stickerIds[0]].url" mode="aspectFit" lazy-load /><UiIcon v-else name="smile" /><text>{{ group.name }}</text></button>
                    <text class="library-section">{{ $ui('全部表情包') }}</text>
                    <button v-for="pack in packs" :key="pack.id" class="library-nav" :class="{ selected: selected === pack.id || !selected && currentPack?.id === pack.id }" @tap="choose(pack.id)"><image :src="pack.cover?.thumbnailUrl || pack.cover?.url" mode="aspectFit" lazy-load /><text>{{ $ui(pack.name) }}</text></button>
                </scroll-view>
                <view class="library-content">
                    <view class="library-heading"><view class="library-heading-text"><text>{{ currentGroup ? currentGroup.name : $ui(keyword ? '搜索结果' : currentPack?.name || '精选表情包') }}</text><text class="library-count">{{ $ui('{count} 张', { count: totalCount }) }}</text></view><button v-if="currentPack && !keyword" class="library-action" :disabled="state.saving || packAdding || packAdded" @tap="addPack">{{ packAdded ? $ui('已添加') : $ui('添加整组') }}</button><template v-if="currentGroup"><button class="library-icon-action" :disabled="state.saving" :aria-label="$ui('重命名分组')" @tap="renameGroup"><UiIcon name="edit" /></button><button class="library-icon-action library-danger" :disabled="state.saving" :aria-label="$ui('删除分组')" @tap="deleteGroup"><UiIcon name="trash" /></button></template></view>
                    <LoadingSkeleton v-if="state.loading && !state.loaded" :label="$ui('正在加载表情')" :rows="4" />
                    <view v-else-if="state.error" class="library-error" role="alert"><text>{{ $ui(state.error) }}</text><button :disabled="state.loading" @tap="refresh">{{ $ui('重试') }}</button></view>
                    <scroll-view scroll-y class="library-items" :scroll-top="scrollTop">
                        <view class="library-grid"><view v-for="item in items" :key="item.id" class="library-tile"><button class="library-image" :title="item.name" :aria-label="$ui('预览表情 {name}', { name: item.name })" @tap="preview = item"><StickerImage :src="item.thumbnailUrl || item.url" :alt="item.name" /></button><view class="library-caption"><text>{{ item.name }}</text><button :disabled="state.saving" :aria-label="currentGroup ? $ui('移出分组') : $ui('加入分组')" :title="currentGroup ? $ui('移出分组') : $ui('加入分组')" @tap="currentGroup ? removeItem(item) : addItem(item)"><UiIcon :name="currentGroup ? 'close' : 'plus'" /></button></view></view></view>
                        <view v-if="itemsError" class="library-error" role="alert"><text>{{ $ui(itemsError) }}</text><button @tap="loadItems(true)">{{ $ui('重试') }}</button></view><LoadingSkeleton v-if="loadingVisible && !items.length" :label="$ui('正在加载表情')" :rows="3" dense /><button v-if="items.length < totalCount" class="library-load-more" :disabled="itemsLoading" @tap="loadItems(false)">{{ itemsLoading ? $ui('加载中…') : $ui('加载更多（{loaded}/{total}）', { loaded: items.length, total: totalCount }) }}</button><text v-if="!items.length && !state.loading && !itemsLoading && !itemsError" class="library-empty">{{ keyword ? $ui('没有匹配的表情') : $ui('分组还没有表情，去左侧表情包挑选吧') }}</text>
                    </scroll-view>
                </view>
            </view>
            <view class="library-footer"><text>{{ state.saving ? $ui('保存中…') : $ui('已添加的分组会同步到其他设备') }}</text><text class="library-source">{{ $ui('{groups} 组 · {count} 张', { groups: packs.length, count: state.catalog?.totalCount || 0 }) }}</text></view>
        </view>
        <view v-if="preview || editing || adding" class="library-sub-overlay" @tap.stop="dismissSub">
            <view class="library-sub-dialog" role="dialog" :aria-label="$ui(preview ? '预览表情' : editing ? '编辑分组' : '加入分组')" @tap.stop>
                <view class="library-top"><text>{{ $ui(preview ? '预览表情' : editing ? '编辑分组' : '加入分组') }}</text><button :disabled="state.saving" :aria-label="$ui('关闭')" @tap="dismissSub"><UiIcon name="close" /></button></view>
                <template v-if="preview"><StickerImage class="library-preview" :src="preview.url" :alt="preview.name" /><text class="library-preview-name">{{ preview.name }}</text><view class="library-sub-actions"><button class="library-action" :disabled="busy" @tap="$emit('select', preview)">{{ busy ? $ui('发送中…') : $ui('发送') }}</button><button :disabled="state.saving" @tap="addItem(preview)">{{ $ui('加入分组') }}</button></view></template>
                <template v-else-if="editing"><input v-model="groupName" class="library-name-input" maxlength="24" :aria-label="$ui('分组名称')" :placeholder="$ui('分组名称')" :disabled="state.saving" @confirm="saveGroup" /><view class="library-sub-actions"><button class="library-action" :disabled="state.saving || !groupName.trim()" @tap="saveGroup">{{ state.saving ? $ui('保存中…') : $ui('保存') }}</button><button :disabled="state.saving" @tap="dismissSub">{{ $ui('取消') }}</button></view></template>
                <template v-else-if="adding"><StickerImage class="library-add-preview" :src="adding.thumbnailUrl || adding.url" :alt="adding.name" /><scroll-view scroll-y class="library-targets"><button v-for="group in state.groups" :key="group.id" :disabled="state.saving || group.stickerIds.includes(adding.id)" @tap="addToGroup(group)"><text>{{ group.name }}</text><text>{{ group.stickerIds.includes(adding.id) ? $ui('已添加') : '+' }}</text></button></scroll-view><input v-model="groupName" class="library-name-input" maxlength="24" :aria-label="$ui('新分组名称')" :placeholder="$ui('输入新分组名称')" :disabled="state.saving" @confirm="createAndAdd" /><view class="library-sub-actions"><button class="library-action" :disabled="state.saving || !groupName.trim()" @tap="createAndAdd">{{ $ui('新建并添加') }}</button><button :disabled="state.saving" @tap="dismissSub">{{ $ui('取消') }}</button></view></template>
                <text v-if="subError || state.error" class="library-sub-error" role="alert">{{ $ui(subError || state.error) }}</text>
            </view>
        </view>
    </view>
</template>
<script>
import UiIcon from './UiIcon.vue';
import StickerImage from './StickerImage.vue';
import { showModal } from '@/utils/request.js';
import { stickerLibrary, loadStickerLibrary, saveStickerGroups, stickerItems, cloneStickerGroups, loadStickerPage, resolveStickerItems, getStickerPackIds } from '@/utils/stickerLibrary.js';
let groupCounter = 0;
const newId = () => 'custom-' + Date.now().toString(36) + '-' + (++groupCounter).toString(36) + '-' + Math.random().toString(36).slice(2, 10);
export default {
    components: { UiIcon, StickerImage }, props: { busy: Boolean }, emits: ['close', 'select'],
    data() { return { state: stickerLibrary, selected: '', keyword: '', preview: null, editing: '', adding: null, groupName: '', subError: '', items: [], totalCount: 0, itemsLoading: false, loadingVisible: false, itemsError: '', requestEpoch: 0, currentPage: 0, scrollTop: 0, packAdding: false, removed: false }; },
    computed: {
        packs() { return this.state.catalog?.packs || []; }, allItems() { return stickerItems(); },
        currentPack() { return this.packs.find(pack => pack.id === this.selected) || (!this.selected ? this.packs[0] : null); },
        currentGroup() { return this.state.groups.find(group => 'group:' + group.id === this.selected); },
        packAdded() { return this.currentPack && this.state.groups.some(group => group.id === 'pack-' + this.currentPack.id && group.stickerIds.filter(id => id.startsWith(this.currentPack.id + '-')).length >= this.currentPack.count); }
    },
    watch: { selected() { this.loadItems(true); }, keyword() { clearTimeout(this.searchTimer); this.searchTimer = setTimeout(() => this.loadItems(true), 220); }, 'state.groups': { deep: true, handler() { if (this.currentGroup) this.loadItems(true); } } },
    mounted() {
        this.refresh(); uni.$on('sticker-library-changed', this.onChanged);
        // #ifdef H5
        window.addEventListener('keydown', this.onKey);
        // #endif
    },
    beforeUnmount() {
        this.removed = true; this.requestEpoch++; clearTimeout(this.searchTimer); clearTimeout(this.loadingTimer);
        uni.$off('sticker-library-changed', this.onChanged);
        // #ifdef H5
        window.removeEventListener('keydown', this.onKey);
        // #endif
    },
    methods: {
        async refresh() { await loadStickerLibrary(true); if (!this.removed) await this.loadItems(true); }, onChanged(payload) { if (payload.revision > this.state.revision) this.refresh(); },
        choose(id) { this.keyword = ''; this.selected = id; },
        async loadItems(reset = true) {
            if (!this.state.loaded || this.removed || !reset && this.itemsLoading) return;
            clearTimeout(this.searchTimer); clearTimeout(this.loadingTimer);
            const epoch = ++this.requestEpoch, page = reset ? 1 : this.currentPage + 1;
            this.itemsLoading = true; this.itemsError = ''; this.loadingVisible = false;
            this.loadingTimer = setTimeout(() => { if (epoch === this.requestEpoch) this.loadingVisible = true; }, 180);
            if (reset) { this.items = []; this.totalCount = 0; this.currentPage = 0; this.scrollTop = 1; this.$nextTick(() => { this.scrollTop = 0; }); }
            try {
                const keyword = this.keyword.trim(), group = this.currentGroup;
                let result;
                if (group) {
                    const all = await resolveStickerItems(keyword ? group.stickerIds : group.stickerIds.slice(0, page * 48));
                    const matches = keyword ? all.filter(item => item.name.toLowerCase().includes(keyword.toLowerCase())) : all;
                    result = { items: matches.slice((page - 1) * 48, page * 48), totalCount: keyword ? matches.length : group.stickerIds.length };
                } else result = await loadStickerPage({ packId: keyword ? undefined : this.currentPack?.id, keyword, pageNumber: page, pageSize: 48 });
                if (this.removed || epoch !== this.requestEpoch) return;
                this.items = reset ? result.items : [...this.items, ...result.items]; this.totalCount = result.totalCount; this.currentPage = page;
            } catch (error) { if (!this.removed && epoch === this.requestEpoch) this.itemsError = error.message || '表情加载失败'; }
            finally { if (epoch === this.requestEpoch) { this.itemsLoading = false; this.loadingVisible = false; clearTimeout(this.loadingTimer); } }
        },
        close() { if (!this.state.saving && !this.busy) this.$emit('close'); },
        onKey(event) { if (event.key === 'Escape') { event.stopPropagation(); this.preview || this.editing || this.adding ? this.dismissSub() : this.close(); } },
        dismissSub() { if (!this.state.saving) { this.preview = null; this.editing = ''; this.adding = null; this.subError = ''; } },
        async addPack() {
            const pack = this.currentPack; if (!pack || this.packAdding) return;
            this.packAdding = true;
            try {
                const detail = await getStickerPackIds(pack.id); if (this.removed) return;
                const groups = cloneStickerGroups(), id = 'pack-' + pack.id, existing = groups.find(group => group.id === id);
                if (existing) existing.stickerIds = [...new Set([...existing.stickerIds, ...detail.stickerIds])];
                else groups.push({ id, name: this.$ui(pack.name).slice(0,24), stickerIds: detail.stickerIds });
                await saveStickerGroups(groups);
            } catch (error) { this.itemsError = error.message || '表情保存失败'; }
            finally { this.packAdding = false; }
        },
        newGroup() { this.groupName = ''; this.editing = 'new'; this.subError = ''; },
        renameGroup() { this.groupName = this.currentGroup.name; this.editing = this.currentGroup.id; this.subError = ''; },
        async saveGroup() {
            const groups = cloneStickerGroups(), id = this.editing === 'new' ? newId() : this.editing;
            const existing = groups.find(group => group.id === id);
            if (existing) existing.name = this.groupName.trim(); else groups.push({ id, name: this.groupName.trim(), stickerIds: [] });
            if (await saveStickerGroups(groups)) { this.editing = ''; this.selected = 'group:' + id; }
        },
        async deleteGroup() {
            const group = this.currentGroup; if (!group) return;
            const confirmed = await showModal({ title: this.$ui('删除分组'), content: this.$ui('移除这个表情分组？已发送的消息不受影响。'), confirmText: this.$ui('删除'), confirmColor: '#e64340' });
            if (confirmed.confirm && await saveStickerGroups(cloneStickerGroups().filter(item => item.id !== group.id))) this.selected = this.packs[0]?.id || '';
        },
        async removeItem(item) { const id = this.currentGroup.id; const groups = cloneStickerGroups(); groups.find(group => group.id === id).stickerIds = this.currentGroup.stickerIds.filter(value => value !== item.id); await saveStickerGroups(groups); },
        addItem(item) { this.preview = null; this.adding = item; this.groupName = ''; this.subError = ''; },
        async addToGroup(group) {
            const groups = cloneStickerGroups(); groups.find(item => item.id === group.id).stickerIds.push(this.adding.id);
            if (await saveStickerGroups(groups)) this.adding = null;
        },
        async createAndAdd() {
            const groups = cloneStickerGroups(), id = newId(); groups.push({ id, name: this.groupName.trim(), stickerIds: [this.adding.id] });
            if (await saveStickerGroups(groups)) this.adding = null;
        }
    }
};
</script>
<style scoped>
.sticker-library-overlay, .library-sub-overlay { position: fixed; inset: 0; z-index: 250; display: flex; align-items: center; justify-content: center; background: var(--wx-overlay); }
.sticker-library-dialog { width: 684px; height: min(570px, calc(100vh - 48px)); max-width: calc(100vw - 32px); display: flex; flex-direction: column; overflow: hidden; background: var(--wx-card); color: var(--wx-text); border: 1px solid var(--wx-line); border-radius: 8px; box-shadow: 0 12px 40px #0003; }
.library-top { height: 49px; flex: 0 0 auto; padding: 0 16px 0 22px; display: flex; align-items: center; justify-content: space-between; font-size: 16px; }
.library-top button { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; --ui-icon-size: 17px; border-radius: 4px; }
.library-top button:hover, .library-icon-action:hover { background: var(--wx-pressed); }
.library-search { display: flex; align-items: center; gap: 8px; margin: 0 20px 14px; padding: 7px 10px; background: var(--wx-input); border-radius: 4px; --ui-icon-size: 16px; }
.library-search input { min-width: 0; flex: 1; font-size: 13px; color: var(--wx-text); }
.library-body { min-height: 0; flex: 1; display: flex; border-top: 1px solid var(--wx-line-soft); }
.library-sidebar { width: 144px; flex: 0 0 144px; background: var(--wx-card-muted); border-right: 1px solid var(--wx-line-soft); }
.library-section { display: block; font-size: 11px; color: var(--wx-text-2); padding: 16px 14px 8px; }
.library-nav { display: flex; align-items: center; gap: 8px; padding: 8px 12px; width: 100%; text-align: left; font-size: 13px; color: var(--wx-text); min-height: 44px; }
.library-nav image, .library-nav > .ui-icon { width: 27px; height: 27px; flex: 0 0 auto; }
.library-nav text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.library-nav:hover { background: var(--wx-pressed); }
.library-nav.selected { background: var(--wx-conversation-selected); }
.library-group-heading { display: flex; align-items: center; justify-content: space-between; padding-right: 10px; }
.library-group-heading .library-section { flex: 1; min-width: 0; white-space: nowrap; padding-right: 0; padding-left: 10px; }
.library-group-heading button { width: 24px; height: 26px; flex: 0 0 auto; --ui-icon-size: 15px; display: flex; align-items: center; justify-content: center; }
.library-content { min-width: 0; min-height: 0; flex: 1; display: flex; flex-direction: column; }
.library-heading { display: flex; align-items: center; gap: 6px; padding: 13px 16px; min-height: 34px; flex: 0 0 auto; }
.library-heading-text { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4px; font-size: 14px; }
.library-heading-text > text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.library-count { color: var(--wx-text-2); font-size: 11px; }
.library-action { padding: 6px 15px; border-radius: 4px; background: var(--wx-conversation-selected); color: var(--wx-text); font-size: 12px; line-height: 20px; }
.library-action[disabled] { opacity: .55; }
.library-icon-action { display: flex; justify-content: center; align-items: center; width: 27px; height: 29px; --ui-icon-size: 15px; border-radius: 4px; }
.library-items { flex: 1; min-height: 0; height: 0; }
.library-grid { padding: 0 14px 14px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.library-tile { min-width: 0; padding: 5px; border-radius: 5px; }
.library-tile:hover { background: var(--wx-card-muted); }
.library-image { display: block; width: 100%; aspect-ratio: 1; padding: 0; }
.library-image image { width: 100%; height: 100%; display: block; }
.library-caption { display: flex; align-items: center; justify-content: space-between; gap: 2px; margin-top: 4px; }
.library-caption > text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--wx-text-2); }
.library-caption button { display: flex; justify-content: center; align-items: center; width: 20px; height: 22px; flex: 0 0 auto; --ui-icon-size: 13px; border-radius: 3px; }
.library-caption button:hover { background: var(--wx-conversation-selected); }
.library-footer { display: flex; justify-content: space-between; gap: 8px; padding: 11px 18px; font-size: 11px; color: var(--wx-text-2); border-top: 1px solid var(--wx-line-soft); }
.library-source { color: var(--wx-text-3); }
.library-load-more { display: block; margin: 4px auto 16px; padding: 7px 18px; color: var(--wx-text-2); font-size: 12px; border-radius: 4px; background: var(--wx-card-muted); }
.library-empty, .library-error { display: block; padding: 28px 18px; font-size: 13px; text-align: center; color: var(--wx-text-2); }
.library-error button { font-size: 12px; padding: 4px 10px; }
.library-sub-overlay { z-index: 1; }
.library-sub-dialog { width: 350px; max-width: calc(100vw - 40px); max-height: calc(100vh - 48px); overflow-y: auto; background: var(--wx-card); border-radius: 8px; box-shadow: 0 6px 36px #0003; }
.library-preview { display: block; width: calc(100% - 48px); height: 256px; margin: 10px 24px; }
.library-preview-name { display: block; text-align: center; padding: 8px 22px; font-size: 13px; color: var(--wx-text-2); }
.library-sub-actions { display: flex; justify-content: flex-end; gap: 12px; padding: 20px 22px; }
.library-sub-actions button { font-size: 13px; padding: 6px 16px; border-radius: 4px; }
.library-sub-actions button:not(.library-action) { background: var(--wx-pressed); color: var(--wx-text); }
.library-name-input { display: block; box-sizing: border-box; height: 40px; margin: 18px 22px 0; padding: 9px 10px; background: var(--wx-input); border: 1px solid var(--wx-line); border-radius: 4px; color: var(--wx-text); font-size: 14px; }
.library-add-preview { display: block; width: 96px; height: 96px; margin: 8px auto 12px; }
.library-targets { height: 158px; }
.library-targets button { display: flex; justify-content: space-between; padding: 10px 22px; font-size: 13px; color: var(--wx-text); }
.library-targets button:hover { background: var(--wx-conversation-selected); }
.library-targets button[disabled] { opacity: .5; }
.library-sub-error { display: block; color: var(--wx-danger); padding: 0 22px 16px; font-size: 12px; }
@media (max-width: 520px) { .sticker-library-dialog { max-width: calc(100vw - 20px); height: min(640px, calc(100dvh - 28px)); } .library-sidebar { width: 102px; flex-basis: 102px; } .library-nav { gap: 5px; padding: 8px; font-size: 12px; } .library-nav image { width: 23px; height: 23px; } .library-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 0 10px 12px; } .library-heading { padding: 10px; } .library-action { padding: 5px 10px; } .library-footer { padding: 10px; font-size: 10px; } }
</style>
