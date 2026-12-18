import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// 本機網址：http://localhost:5500/VoyaGen/（與 GitHub Pages 路徑相同）
export default defineConfig({
    base: '/VoyaGen/',
    server: { host: '127.0.0.1', port: 5500, strictPort: true },
    preview: { host: '127.0.0.1', port: 5500, strictPort: true },
    build: {
        rollupOptions: {
            input: {
                index: resolve(import.meta.dirname, 'index.html'),
                privacy: resolve(import.meta.dirname, 'privacy.html'),
                terms: resolve(import.meta.dirname, 'terms.html')
            }
        }
    }
});