<script setup>
import { computed, ref } from 'vue';
import { ArrowDown, Fold, SwitchButton } from '@element-plus/icons-vue';
import AdminNavigation from './AdminNavigation.vue';
import { endSession, session } from '../session.js';
import { initial } from '../format.js';

const navigationOpen = ref(false);
const name = computed(() => session.value?.nickname || session.value?.username || '管理员');
</script>

<template>
    <div class="workspace">
        <aside class="sidebar"><AdminNavigation /></aside>
        <el-drawer
            v-model="navigationOpen"
            class="navigation-drawer"
            direction="ltr"
            size="252px"
            :with-header="false"
            :modal-penetrable="false"
            title="管理台菜单"
        ><AdminNavigation @navigate="navigationOpen = false" /></el-drawer>

        <div class="workspace-main">
            <header class="toolbar">
                <el-button class="mobile-menu" text :icon="Fold" aria-label="打开菜单" @click="navigationOpen = true" />
                <el-dropdown trigger="click" @command="endSession()">
                    <button class="account-button" type="button" aria-label="管理员账户操作">
                        <span class="account-avatar">{{ initial(name) }}</span>
                        <span class="account-text">
                            <strong>{{ name }}</strong>
                            <small>管理员</small>
                        </span>
                        <el-icon class="account-arrow"><ArrowDown /></el-icon>
                    </button>
                    <template #dropdown>
                        <el-dropdown-menu>
                            <el-dropdown-item command="logout" :icon="SwitchButton">退出登录</el-dropdown-item>
                        </el-dropdown-menu>
                    </template>
                </el-dropdown>
            </header>
            <main class="content">
                <RouterView v-slot="{ Component, route }">
                    <component :is="Component" :key="route.name" />
                </RouterView>
            </main>
        </div>
    </div>
</template>
