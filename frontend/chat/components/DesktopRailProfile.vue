<template>
    <button v-if="profile.id || profile.userId" class="rail-profile" aria-label="我的资料" @tap="openProfile">
        <image v-if="profile.avatar" class="rail-avatar" :src="profile.avatar" mode="aspectFill" />
        <text v-else>{{ initial }}</text>
    </button>
</template>

<script>
import { getUserInfo } from '@/utils/request.js';

export default {
    data() {
        return { profile: {} };
    },
    computed: {
        initial() {
            return Array.from(this.profile.nickname || this.profile.username || '?')[0]?.toUpperCase();
        }
    },
    mounted() {
        this.loadProfile();
        uni.$on('my-profile-changed', this.loadProfile);
    },
    beforeUnmount() {
        uni.$off('my-profile-changed', this.loadProfile);
    },
    methods: {
        loadProfile() {
            this.profile = getUserInfo() || {};
        },
        openProfile() {
            uni.switchTab({ url: '/pages/profile/profile' });
        }
    }
};
</script>

<style scoped>
.rail-profile {
    display: none;
}

@media (min-width: 860px) {
    .rail-profile {
        position: fixed;
        z-index: 5;
        top: 18px;
        left: calc((var(--im-desktop-rail, 68px) - 36px) / 2);
        display: grid;
        place-items: center;
        width: 36px;
        height: 36px;
        margin: 0;
        padding: 0;
        overflow: hidden;
        border-radius: 9px;
        background: var(--wx-accent-muted);
        color: var(--wx-brand-deep);
        font-size: 15px;
        font-weight: 600;
        line-height: 1.2;
        cursor: pointer;
    }

    .rail-profile:focus-visible {
        outline: 2px solid var(--wx-brand);
        outline-offset: 2px;
    }

    .rail-avatar {
        display: block;
        width: 100%;
        height: 100%;
    }
}
</style>
