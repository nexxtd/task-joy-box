import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react({ jsxImportSource: '@/i18n' })],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'es2020',
    minify: 'esbuild',
    sourcemap: false,
    cssMinify: true,
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Function form on purpose: the object form also pulls every
        // dependency of the listed packages (react-is, rc-util, babel helpers…)
        // into that vendor chunk, which made the boot entry statically import
        // the whole 400 kB antd chunk and the dnd chunk. Matching only each
        // package's own files keeps heavy vendors out of the first load so the
        // app shell paints sooner and page chunks warm faster.
        manualChunks(id: string) {
          if (!/[\\/]node_modules[\\/]/.test(id)) return undefined;
          const pkg = id.replace(/\\/g, '/').split('/node_modules/').pop() ?? '';
          if (/^(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(pkg)) return 'vendor-react';
          // Tiny helpers shared by app code and several vendors. Without their
          // own chunk Rollup folds them into whichever vendor chunk claims them
          // first, and the entry then has to download that whole vendor.
          if (/^(clsx|classnames|react-is|@babel\/runtime|use-sync-external-store|tiny-invariant|tslib|object-assign)\//.test(pkg)) return 'vendor-shared';
          if (pkg.startsWith('@tanstack/')) return 'vendor-query';
          if (pkg.startsWith('@radix-ui/')) return 'vendor-ui';
          if (pkg.startsWith('@hello-pangea/dnd/')) return 'vendor-dnd';
          if (pkg.startsWith('recharts/')) return 'vendor-charts';
          if (/^(antd|@ant-design\/[^/]+|rc-[^/]+|@rc-component\/[^/]+)\//.test(pkg)) return 'vendor-antd';
          if (/^(react-hook-form|date-fns)\//.test(pkg)) return 'vendor-forms';
          // Google OAuth only ships with the lazy /login chunk, never the
          // authenticated initial bundle.
          if (pkg.startsWith('@react-oauth/google/')) return 'vendor-google';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5000,
    host: '0.0.0.0',
    allowedHosts: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
    },
    watch: {
      ignored: ['**/uploads/**']
    },
  },
  define: {
    global: 'globalThis',
  }
})