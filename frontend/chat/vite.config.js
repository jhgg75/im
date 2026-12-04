import path from 'path';
import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';

process.env.UNI_INPUT_DIR = path.resolve(__dirname, '.');

export default defineConfig({
    // iOS loads install icons and the manifest through ordinary HTTP URLs.
    build: { assetsInlineLimit: 0 },
    plugins: [
        uni()
    ]
});
