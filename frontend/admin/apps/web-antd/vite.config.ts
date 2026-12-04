import { defineConfig } from '@vben/vite-config';

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      server: {
        proxy: {
          '/api': {
            changeOrigin: true,
            target: process.env.IM_ADMIN_API_PROXY || 'http://127.0.0.1:58034',
            ws: true,
          },
        },
      },
      build: { outDir: '../../dist' },
    },
  };
});
