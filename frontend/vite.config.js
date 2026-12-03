// vitest/config re-exports Vite's defineConfig, so the same file drives dev,
// build and tests without maintaining a second config file.
import { defineConfig } from 'vitest/config'
import process from 'node:process'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Stops a Cloudflare Pages build that has no VITE_API_URL. Without it the site
 * falls back to calling /api on its own domain, where nothing answers, so every
 * page would load but no data would. Failing the build makes that obvious.
 * Local builds and CI are left alone: they use the /api proxy on purpose.
 * @param {string} command 'serve' or 'build'
 * @param {string} mode Vite mode, e.g. 'production'
 * @returns {void}
 */
const requireApiUrlOnPages = (command, mode) => {
  // Cloudflare Pages sets CF_PAGES=1 in its build environment.
  const isPagesBuild = command === 'build' && process.env.CF_PAGES === '1'
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (isPagesBuild && !env.VITE_API_URL) {
    throw new Error('Set VITE_API_URL to the backend URL (e.g. https://<service>.onrender.com) in the Pages build settings.')
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  requireApiUrlOnPages(command, mode)
  return {
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    // Optimize for development
    hmr: {
      overlay: false
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        secure: false
      }
    }
  },
  build: {
    // Optimize build performance
    target: 'esnext',
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          router: ['react-router-dom']
        }
      }
    }
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom', 'axios']
  },
  css: {
    // Optimize CSS processing
    devSourcemap: true
  },
  test: {
    // jsdom gives tests a real DOM without a browser; components use localStorage
    // and window events, which only exist in a DOM environment.
    environment: 'jsdom',
    // globals stay off so test files import describe/it/expect explicitly and the
    // shared ESLint config needs no test-specific overrides.
    globals: false,
    setupFiles: './src/test/setup.js'
  }
}
})
