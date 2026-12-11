<template>
    <view class="group-avatar-mosaic" role="img" :aria-label="label || $ui('群聊头像')">
        <view v-for="(row, index) in rows" :key="index" class="group-avatar-row">
            <view v-for="person in row" :key="person.userId" class="group-avatar-cell" :style="{ width: cellSize }">
                <image v-if="person.avatar" :src="person.avatar" mode="aspectFill" />
                <text v-else>{{ initial(person) }}</text>
            </view>
        </view>
        <UiIcon v-if="!people.length" name="group-chat" />
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import UiIcon from './UiIcon.vue';

export default {
    components: { UiIcon },
    props: {
        members: { type: Array, default: () => [] },
        label: { type: String, default: '' }
    },
    computed: {
        people() { return this.members.slice(0, 9); },
        columns() { return this.people.length > 4 ? 3 : this.people.length > 1 ? 2 : 1; },
        cellSize() { return `calc((100% - ${(this.columns - 1) * 2}px) / ${this.columns})`; },
        rows() {
            const people = this.people;
            if (!people.length) return [];
            const firstCount = people.length % this.columns || this.columns;
            const rows = [people.slice(0, firstCount)];
            for (let start = firstCount; start < people.length; start += this.columns) {
                rows.push(people.slice(start, start + this.columns));
            }
            return rows;
        }
    },
    methods: {
        initial(person) { return avatarInitial(person.displayName || person.nickname || person.username); }
    }
};
</script>

<style scoped>
.group-avatar-mosaic { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; width: 100%; height: 100%; padding: 2px; overflow: hidden; border-radius: inherit; background: var(--wx-group-avatar, #dedede); --ui-icon-size: 22px; }
.group-avatar-row { display: flex; justify-content: center; gap: 2px; width: 100%; flex: 0 0 auto; }
.group-avatar-cell { display: flex; align-items: center; justify-content: center; flex: 0 0 auto; aspect-ratio: 1; overflow: hidden; border-radius: 1px; background: var(--wx-card); color: var(--wx-text-2); font-size: 8px; line-height: 1; }
.group-avatar-cell image { display: block; width: 100%; height: 100%; border-radius: inherit; }
.group-avatar-mosaic:has(.group-avatar-row:only-child .group-avatar-cell:only-child) .group-avatar-cell { font-size: 14px; }
</style>
