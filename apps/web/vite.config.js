import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const API_TARGET = process.env.VITE_API_URL || 'http://localhost:5801'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: [
      'react',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
    ],
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@aira/ui': path.resolve(__dirname, './node_modules/@aira/ui/src'),
    },
  },
  optimizeDeps: {
    force: process.env.VITE_FORCE === '1',
  },
  css: {
    postcss: { plugins: [] },
  },
  build: {
    rollupOptions: {
      output: {
        // Como Radix vem indireto via @aira/ui (não há mais dep direta em apps/web),
        // manualChunks precisa de function — array de entries falharia ao resolver.
        manualChunks(id) {
          if (id.includes('@radix-ui')) return 'radix'
          if (/[\\/](?:react|react-dom|react-router)@/.test(id)) return 'react'
          if (/[\\/]motion@/.test(id)) return 'motion'
          if (/[\\/]recharts@/.test(id)) return 'recharts'
        },
      },
    },
  },
  server: {
    port: 5800,
    strictPort: true, // se 5800 estiver ocupada, falha em vez de migrar pra outra porta
    host: true,
    fs: { allow: ['..'] },
    allowedHosts: ['.ngrok-free.dev', '.trycloudflare.com'],
    // HMR via junction (Windows): chokidar não propaga eventos através de links
    // por padrão. followSymlinks + polling garantem que edições em
    // D:\Git\aira-ui e D:\Git\aira-design-tokens disparem reload.
    watch: {
      followSymlinks: true,
      usePolling: true,
      interval: 300,
    },
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
      },
    },
  },
})
