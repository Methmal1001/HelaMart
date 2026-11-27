import tailwindcss from '@tailwindcss/vite'

// Temporary public testing through Ngrok (see .vscode/tasks.json): its own ports and build folder, so it can run
// beside the normal dev servers. Off for a normal `npm run dev`.
const tunnel = process.env.HELAMART_TUNNEL === '1'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  devtools: { enabled: false },

  // The API's CORS policy allows only http://localhost:3000 and http://127.0.0.1:3000.
  devServer: { port: tunnel ? 3100 : 3000 },
  // Served as a production build: the dev server's hundreds of small files are too slow through a tunnel on a phone.
  ...(tunnel ? { buildDir: '.nuxt-tunnel', nitro: { output: { dir: '.output-tunnel' }, compressPublicAssets: true } } : {}),

  css: ['~/assets/css/main.css'],

  // `components/3d/*` would otherwise be prefixed "3d…", which is not a valid component name.
  components: [{ path: '~/components', pathPrefix: false }],

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'HelaMart — Everything for Every Home.',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'description', content: 'Step inside HelaMart, an immersive 3D virtual supermarket for Sri Lankan homes.' },
        { name: 'theme-color', content: '#174D38' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
        },
      ],
    },
  },

  vite: {
    plugins: [tailwindcss()],
    server: tunnel ? { allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev'] } : {},
    optimizeDeps: { include: ['three'] },
    // The Three.js engine is a deliberately separate, lazy-loaded chunk.
    build: { chunkSizeWarningLimit: 900 },
  },

  runtimeConfig: {
    public: {
      // HelaMart API (ASP.NET Core 8 + SQL Server, H:\HelaMart_API). Override with NUXT_PUBLIC_API_BASE=https://…/api.
      apiBase: 'http://localhost:5206/api',
      // Google OAuth Web client ID. Empty → simulated Google sign-in for testing.
      // Set via env: NUXT_PUBLIC_GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
      googleClientId: '',
      // Google Maps JavaScript API key for drawing delivery areas. Empty → OpenStreetMap is used.
      // Set via env: NUXT_PUBLIC_GOOGLE_MAPS_API_KEY=xxxx (restrict it to your domains in Google Cloud).
      googleMapsApiKey: '',
      // Prototype helper that shows the 2FA code on the admin sign-in screen.
      // MUST be false in production: NUXT_PUBLIC_ADMIN_DEMO_MODE=false
      adminDemoMode: true,
      // Finance portal data: '' = live from the HelaMart API (sample data when there is no API), 'sample' = always sample.
      // Set via env: NUXT_PUBLIC_FINANCE_DATA=sample
      financeData: '',
    },
  },

  routeRules: {
    // Through the tunnel the browser calls /api on the same site; Nuxt passes it to the local API (no CORS, API port stays private).
    ...(tunnel ? { '/api/**': { proxy: 'http://localhost:5207/api/**' } } : {}),
    // Baseline security headers for every page.
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        // Geolocation is allowed for our own pages only ("Use my current location" in the area finder).
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=()',
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      },
    },
    // Back office: client-rendered only, never cached or indexed.
    '/admin/**': {
      ssr: false,
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        // Origin only (never the admin path). Map providers need it: OpenStreetMap blocks tile
        // requests without a referrer, and Google Maps keys are restricted by referrer.
        'Referrer-Policy': 'strict-origin',
      },
    },
    '/admin': { ssr: false, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } },
    // Finance portal (frontend prototype on in-browser sample data): client-rendered, never cached or indexed.
    '/finance/**': { ssr: false, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } },
    '/finance': { ssr: false, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } },
  },

  // A strict Content-Security-Policy in production builds (dev needs inline/eval for HMR).
  $production: {
    routeRules: {
      '/admin/**': {
        headers: {
          'Content-Security-Policy':
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://maps.googleapis.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.googleapis.com https://*.gstatic.com https://*.google.com; connect-src 'self' https://maps.googleapis.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
        },
      },
    },
  },

  typescript: { strict: true },
})
