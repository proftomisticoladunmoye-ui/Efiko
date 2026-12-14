import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Efiko PWA — Stage 2 foundation.
// Workbox precaches the app shell so Efiko opens and teaches with zero network.
export default defineConfig({
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'logo.png'],
      manifest: {
        name: 'Efiko — Learn Anywhere. Understand Everything.',
        short_name: 'Efiko',
        description: 'AI learning for African students: adaptive courses, an AI tutor, exam prep, certificates and a marketplace — built to work even on low or no internet.',
        lang: 'en',
        dir: 'ltr',
        categories: ['education', 'productivity'],
        theme_color: '#0E7A38',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/?utm_source=pwa',
        scope: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        // App shell precache — the foundation of Offline Mode (0 MB).
        // Keep it lean: the large 512px install icons are fetched on demand by the
        // browser at install time, so we exclude them from the first-load precache.
        globPatterns: ['**/*.{js,css,html,svg,png,webp}'],
        // Keep the precache lean: the large install icons are fetched on demand, and any
        // oversized marketing image (e.g. a raw hero PNG) is served normally, never precached.
        globIgnores: ['**/icon-512.png', '**/icon-maskable-512.png', '**/*.jpg', '**/Smiling Student*.png'],
        navigateFallback: '/index.html',
        // Public SEO landing pages are real static documents, not the SPA shell — let the
        // browser load them from the network instead of the app-shell fallback.
        navigateFallbackDenylist: [/^\/(ai|thinkspace|courses|exam-prep|creator|whiteboard|assessments|certificates|marketplace|community|jobs|research|academy|about|privacy|faq)(\/|$)/]
      },
      devOptions: { enabled: true }
    })
  ]
});
