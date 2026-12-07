import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined;
          }
          if (id.includes('/node_modules/recharts/') || id.includes('\\node_modules\\recharts\\')) {
            return 'vendor-charts';
          }
          if (
            id.includes('/node_modules/@tanstack/react-query/') ||
            id.includes('\\node_modules\\@tanstack\\react-query\\')
          ) {
            return 'vendor-query';
          }
          if (
            id.includes('/node_modules/socket.io-client/') ||
            id.includes('\\node_modules\\socket.io-client\\') ||
            id.includes('/node_modules/engine.io-client/') ||
            id.includes('\\node_modules\\engine.io-client\\')
          ) {
            return 'vendor-socket';
          }
          if (
            id.includes('/node_modules/react/') ||
            id.includes('\\node_modules\\react\\') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('\\node_modules\\react-dom\\') ||
            id.includes('/node_modules/react-router-dom/') ||
            id.includes('\\node_modules\\react-router-dom\\')
          ) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
