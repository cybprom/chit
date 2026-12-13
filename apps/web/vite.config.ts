import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { headersFile, policy } from './src/build/csp.ts'
import { DEFAULT_SYNC_URL } from './src/sync-url.ts'

// The manifest's colours come from the theme, so they cannot drift from it (DESIGN §10.30).
const theme = readFileSync(new URL('src/styles/theme.css', import.meta.url), 'utf8')
const token = (name: string): string => {
  const value = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(theme)?.[1]
  if (value === undefined) throw new Error(`theme.css has no ${name}`)
  return value
}

// Built pages only: the dev server's Fast Refresh needs an inline script and its own socket.
const csp = (syncUrl: string): Plugin => ({
  name: 'tally-csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy(syncUrl) }, injectTo: 'head-prepend' }],
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(syncUrl) })
  },
})

export default defineConfig(({ mode }) => ({
  plugins: [
    csp(loadEnv(mode, process.cwd(), 'VITE_').VITE_SYNC_URL ?? DEFAULT_SYNC_URL),
    react(),
    tailwindcss(),
    // ADR-0011: the shell, every route chunk and both fonts are precached.
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      includeManifestIcons: false,
      injectManifest: { globPatterns: ['**/*.{html,js,css,woff2,png,svg,webmanifest}'] },
      manifest: {
        name: 'Tally',
        short_name: 'Tally',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: token('--color-page'),
        theme_color: token('--color-page'),
        icons: [
          { src: '/icons/tally-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/tally-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/tally-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}))
