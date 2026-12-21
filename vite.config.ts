import { defineConfig, build, type Plugin } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

// After every production build, write a ready-made HTML file per page so
// search engines and AI assistants can read the site without running
// JavaScript. See scripts/prerender.mjs.
function prerenderPages(): Plugin {
  return {
    name: 'piantasia-prerender',
    apply: 'build',
    writeBundle: {
      sequential: true,
      order: 'post',
      async handler() {
        // Skip the inner server build that prerender.mjs itself runs.
        if (process.env.PIANTASIA_PRERENDER_INNER) return
        const { prerender } = await import('./scripts/prerender.mjs')
        await prerender({ build })
      },
    },
  }
}

export default defineConfig({
  plugins: [
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    prerenderPages(),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      // Same-origin /api calls in dev, mirroring the vercel.json rewrite.
      // Set API_PROXY_TARGET=http://localhost:3000 to test a local piantapi.
      '/api': {
        target: process.env.API_PROXY_TARGET || 'https://piantapi.vercel.app',
        changeOrigin: true,
      },
    },
  },
})
