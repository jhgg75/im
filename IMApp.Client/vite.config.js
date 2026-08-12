import path from 'path';
import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';

process.env.UNI_INPUT_DIR = path.resolve(__dirname, '.');

export default defineConfig({
    plugins: [
        uni()
    ]
});
