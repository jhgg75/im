<script setup>
import { ChatLineRound, Grid, User, ChatDotRound, Monitor } from '@element-plus/icons-vue';
import { useRoute, useRouter } from 'vue-router';

const emit = defineEmits(['navigate']);
const route = useRoute();
const router = useRouter();
const entries = [
    { name: 'overview', title: '概览', icon: Grid },
    { name: 'users', title: '用户管理', icon: User },
    { name: 'groups', title: '群聊管理', icon: ChatDotRound },
    { name: 'feedback', title: '意见反馈', icon: ChatLineRound },
    { name: 'desktop-releases', title: '客户端版本', icon: Monitor }
];

function navigate(name) {
    router.push({ name });
    emit('navigate');
}
</script>

<template>
    <div class="navigation">
        <RouterLink class="brand" :to="{ name: 'overview' }" @click="emit('navigate')">
            <span class="brand-mark"><el-icon><ChatLineRound /></el-icon></span>
            <span>IM 管理台</span>
        </RouterLink>
        <el-menu
            class="admin-menu"
            :default-active="String(route.name)"
            aria-label="管理台菜单"
            @select="navigate"
        >
            <el-menu-item v-for="entry in entries" :key="entry.name" :index="entry.name">
                <el-icon><component :is="entry.icon" /></el-icon>
                <span>{{ entry.title }}</span>
            </el-menu-item>
        </el-menu>
    </div>
</template>
