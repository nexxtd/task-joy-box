import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
export default defineConfig({ root: __dirname, plugins: [react({ jsxImportSource: '@/i18n' })], resolve: { alias: { '@': path.resolve(__dirname, '../src') } }, server: { port: 5391, strictPort: true, fs: { allow: [path.resolve(__dirname, '..')] } } });
