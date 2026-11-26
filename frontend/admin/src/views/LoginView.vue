<script setup>
import { ref, reactive } from 'vue';
import { useRouter } from 'vue-router';
import { ChatLineRound, Lock, User } from '@element-plus/icons-vue';
import { administration } from '../api.js';
import { beginSession, sessionNotice } from '../session.js';

const router = useRouter();
const form = reactive({ username: '', password: '' });
const submitting = ref(false);
const error = ref('');

async function signIn() {
    if (submitting.value || !form.username.trim() || !form.password) return;
    submitting.value = true;
    error.value = '';
    sessionNotice.value = '';
    try {
        const account = await administration.login({ username: form.username.trim(), password: form.password });
        beginSession(account);
        await router.replace({ name: 'overview' });
    } catch (failure) {
        error.value = failure.message === 'Failed to fetch' ? '无法连接管理服务，请稍后重试' : failure.message;
    } finally {
        form.password = '';
        submitting.value = false;
    }
}
</script>

<template>
    <main class="login-shell">
        <section class="login-identity" aria-label="IM 管理台">
            <div class="brand">
                <span class="brand-mark"><el-icon><ChatLineRound /></el-icon></span>
                <span>IM 管理台</span>
            </div>
            <div class="dialogue-mark" aria-hidden="true">
                <div class="dialogue-message">
                    <i></i><i></i><i></i>
                </div>
                <div class="dialogue-reply"><i></i><i></i></div>
            </div>
        </section>
        <section class="login-content">
            <form class="login-form" @submit.prevent="signIn">
                <h1>管理员登录</h1>
                <p class="login-instruction">请使用已获授权的账户登录。</p>
                <div class="login-field">
                    <label for="admin-username">用户名</label>
                    <el-input id="admin-username" v-model="form.username" maxlength="100" autocomplete="username"
                        placeholder="输入用户名" :prefix-icon="User" required size="large" />
                </div>
                <div class="login-field">
                    <label for="admin-password">密码</label>
                    <el-input id="admin-password" v-model="form.password" maxlength="1024" autocomplete="current-password"
                        placeholder="输入密码" :prefix-icon="Lock" type="password" show-password required size="large" />
                </div>
                <el-alert v-if="error || sessionNotice" :title="error || sessionNotice" type="error" show-icon :closable="false" role="alert" />
                <el-button class="login-submit" native-type="submit" type="primary" size="large" :loading="submitting">
                    登录管理台
                </el-button>
            </form>
        </section>
    </main>
</template>
