/**
 * DanQuere PWA Service Worker
 * Mendukung instalasi aplikasi (PWA / APK Web App)
 */

const CACHE_NAME = 'danquere-pwa-v3'
const STATIC_ASSETS = [
  '/',
  '/site.webmanifest',
  '/favicon.ico',
  '/logo.png',
  '/icon-192.png',
  '/icon-512.png',
  '/css/global.css',
  '/css/landing.css',
  '/css/dashboard.css',
  '/css/auth.css',
  '/js/main.js',
  '/js/pwa-install.js',
  '/js/captcha.js'
]

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {
        // Abaikan jika salah satu asset offline gagal di pre-cache
      })
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key)
          }
        })
      )
    }).then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  // Hanya tangani GET requests
  if (event.request.method !== 'GET') return

  const url = new URL(event.request.url)

  // Jangan cache socket.io, api dynamic, atau auth POST
  if (
    url.pathname.startsWith('/socket.io') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/captcha/') ||
    url.pathname.startsWith('/auth/captcha/')
  ) {
    return
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Simpan cache asset statis yang sukses
        if (
          response &&
          response.status === 200 &&
          (url.pathname.startsWith('/css/') ||
           url.pathname.startsWith('/js/') ||
           url.pathname.endsWith('.png') ||
           url.pathname.endsWith('.jpg') ||
           url.pathname.endsWith('.ico') ||
           url.pathname.endsWith('.webmanifest'))
        ) {
          const resClone = response.clone()
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, resClone).catch(() => {})
          })
        }
        return response
      })
      .catch(async () => {
        const cached = await caches.match(event.request)
        if (cached) return cached
        // Jika navigasi HTML offline
        if (event.request.mode === 'navigate') {
          return caches.match('/')
        }
      })
  )
})
