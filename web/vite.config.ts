import adapter from '@sveltejs/adapter-static';
import { withPwa } from '@vite-pwa/sveltekit';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    withPwa(
      { adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html' }) },
      {
        registerType: 'autoUpdate',
        manifest: {
          name: 'Baby Log',
          short_name: 'Baby Log',
          lang: 'es-MX',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          theme_color: '#12151c',
          background_color: '#12151c',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        kit: { adapterFallback: 'index.html', spa: true },
        generateSW: {
          globStrict: false, // SPA: no prerendered/ dir
          navigateFallback: '/index.html'
        }
      }
    )
  ],
  test: { include: ['src/**/*.test.ts'] }
});
