import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Build stamp shown in IT Logs and on every IT-log entry: "<commit>·<UTC build time>".
// Vercel exposes VERCEL_GIT_COMMIT_SHA at build time; a local build says "local".
const APP_BUILD = `${(process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'local'}·${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z`

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(APP_BUILD) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons.svg'],   // PNGs (icons/, branding/) are precached by globPatterns
      manifest: {
        name: 'Qritiko — Science Fair Judging',
        short_name: 'Qritiko',
        description: 'Multi-school digital judging platform for science fairs',
        theme_color: '#1e3a5f',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait-primary',
        // "./" = relative to the manifest's own address: "/" for /manifest.webmanifest (as before), and
        // "/s/{slug}/" for the copy vercel.json serves at /s/{slug}/manifest.webmanifest — so an icon added
        // from a school's page opens that school (index.html points school pages there). Icon paths are
        // absolute for the same reason: relative ones would resolve under /s/{slug}/ and hit the app's HTML.
        start_url: './',
        scope: '/',
        icons: [
          // The platform's own mark. One origin serves every school, so the installed app icon can
          // never be a school's logo (it was Dishchii'bikoh's wildcat for everyone until 2026-10l).
          { src: '/icons/qritiko-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/qritiko-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/qritiko-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // 3 MiB — the app bundle; images are small now
        // help/judge-*.webp: the judge's "How to judge" pictures, so the guide works offline on a
        // tablet. The admin guide's pictures (help/admin-*) load on demand instead (~0.5 MB saved).
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}', 'help/judge-*.webp'],
        runtimeCaching: [
          // Schools' uploaded logos / posters (Supabase Storage). Every upload gets a NEW file name,
          // so a cached copy is never stale — CacheFirst is safe and keeps the landing page
          // branded when an installed app opens offline.
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/storage/v1/object/public/school-branding/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'school-branding',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
})
