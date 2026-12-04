<template>
    <view class="sticker-panel">
        <view class="sticker-heading"><text>{{ $ui('我的表情') }}</text><button class="sticker-manage" :aria-label="$ui('添加和管理表情')" @tap="$emit('manage')"><UiIcon name="plus" /><text>{{ $ui('添加') }}</text></button></view>
        <view v-if="state.loading && !state.loaded" class="sticker-placeholder"><LoadingSkeleton :label="$ui('正在加载表情')" :rows="2" dense /></view>
        <view v-else-if="state.error" class="sticker-placeholder" role="alert"><text>{{ $ui(state.error) }}</text><button @tap="refresh">{{ $ui('重试') }}</button></view>
        <view v-else-if="!state.groups.length" class="sticker-placeholder"><UiIcon name="smile" /><text>{{ $ui('添加喜欢的表情包，或创建自己的分组') }}</text><button class="sticker-start" @tap="$emit('manage')">{{ $ui('去挑选表情') }}</button></view>
        <template v-else>
            <scroll-view scroll-x class="sticker-group-tabs"><view class="sticker-group-track"><button v-for="group in state.groups" :key="group.id" :class="{ selected: activeGroup?.id === group.id }" @tap="selected = group.id">{{ group.name }}</button></view></scroll-view>
            <view class="sticker-grid"><button v-for="item in items" :key="item.id" class="sticker-cell" :title="item.name" :aria-label="$ui('发送表情 {name}', { name: item.name })" :disabled="busy" @tap="$emit('select', item)"><image :src="item.url" :alt="item.name" mode="aspectFit" lazy-load /></button></view>
            <text v-if="!items.length" class="sticker-placeholder">{{ $ui('分组还没有表情，点击添加开始挑选') }}</text>
        </template>
    </view>
</template>
<script>
import UiIcon from './UiIcon.vue';
import { stickerLibrary, loadStickerLibrary, stickerItems } from '@/utils/stickerLibrary.js';
export default {
    components: { UiIcon }, props: { busy: Boolean }, emits: ['manage', 'select'],
    data() { return { state: stickerLibrary, selected: '' }; },
    computed: {
        activeGroup() { return this.state.groups.find(group => group.id === this.selected) || this.state.groups[0]; },
        items() { const all = stickerItems(); return (this.activeGroup?.stickerIds || []).map(id => all[id]).filter(Boolean); }
    },
    mounted() { this.refresh(); uni.$on('sticker-library-changed', this.onChanged); },
    beforeUnmount() { uni.$off('sticker-library-changed', this.onChanged); },
    methods: { refresh() { return loadStickerLibrary(true); }, onChanged(payload) { if (payload.revision > this.state.revision) this.refresh(); } }
};
</script>
<style scoped>
.sticker-panel { padding: 2px 10px 10px; color: var(--wx-text); }
.sticker-heading { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--wx-text-2); }
.sticker-manage { display: flex; align-items: center; gap: 4px; font-size: 12px; padding: 4px 8px; --ui-icon-size: 15px; color: var(--wx-text-2); }
.sticker-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px 12px; text-align: center; font-size: 13px; color: var(--wx-text-2); }
.sticker-placeholder button { font-size: 13px; padding: 6px 18px; background: var(--wx-pressed); border-radius: 4px; color: var(--wx-text); }
.sticker-group-tabs { width: 100%; margin: 8px 0; white-space: nowrap; }
.sticker-group-track { display: inline-flex; gap: 6px; }
.sticker-group-track button { font-size: 12px; padding: 5px 10px; border-radius: 4px; color: var(--wx-text-2); }
.sticker-group-track button.selected { background: var(--wx-conversation-selected); color: var(--wx-text); }
.sticker-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.sticker-cell { min-width: 0; aspect-ratio: 1; padding: 6px; border-radius: 4px; }
.sticker-cell image { width: 100%; height: 100%; display: block; }
.sticker-cell:hover { background: var(--wx-pressed); }
</style>
