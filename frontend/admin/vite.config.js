import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const proxy = {
    '/api/admin': { target: process.env.IM_ADMIN_API_TARGET || 'http://127.0.0.1:58034' }
};

export default defineConfig({
    base: './',
    plugins: [vue()],
    server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 5174, strictPort: true, proxy }
});
