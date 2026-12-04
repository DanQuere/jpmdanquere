import { Router } from 'express'
import { Users, Config } from '../database.js'
import { getStatus } from '../bot/manager.js'
import authRouter from './auth.js'
import dashboardRouter from './dashboard.js'
import apiRouter from './api.js'
import adminRouter from './admin.js'
import paymentRouter from './payment.js'

const router = Router()

const SITE_ORIGIN = 'https://danquere.cloud'
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-image.png`

function normalizeWaNumber(raw) {
  let digits = String(raw || '').replace(/\D/g, '')
  if (digits.startsWith('0')) digits = '62' + digits.slice(1)
  return digits || '6282389924037'
}

function formatWaDisplay(digits) {
  if (digits.startsWith('62') && digits.length >= 11) {
    return `+62 ${digits.slice(2, 5)}-${digits.slice(5, 9)}-${digits.slice(9)}`
  }
  return '+' + digits
}

function buildBreadcrumbSchema(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: `${SITE_ORIGIN}${item.path}`
    }))
  }
}

function buildSeoForPath(reqPath, waNumber) {
  const cleanPath = reqPath === '/' ? '/' : reqPath.replace(/\/+$/, '')
  const canonical = `${SITE_ORIGIN}${cleanPath === '/' ? '/' : cleanPath}`

  const orgSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'DANQUERE',
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/logo.png`,
    sameAs: [`https://wa.me/${waNumber}`],
    contactPoint: [{
      '@type': 'ContactPoint',
      contactType: 'customer support',
      telephone: `+${waNumber}`,
      availableLanguage: ['Indonesian', 'English']
    }]
  }

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'DANQUERE',
    alternateName: 'DanQuere Cloud',
    url: `${SITE_ORIGIN}/`,
    inLanguage: 'id-ID',
    description: 'Platform broadcast dan otomasi WhatsApp cloud 24/7 dengan pairing code 8-digit, anti-banned delay, WA Story otomatis, dan pencari grup WhatsApp Only Indo.'
  }

  const appSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'DANQUERE — WhatsApp Broadcast & Automation Cloud',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android, iOS, PWA',
    url: `${SITE_ORIGIN}/`,
    image: DEFAULT_OG_IMAGE,
    inLanguage: 'id-ID',
    description: 'Aplikasi web & PWA untuk broadcast WhatsApp massal ke grup dan kontak pribadi, cari grup WA Indonesia (Only Indo), jadwal pesan otomatis, WA Story, dan multi-bot paralel 24/7.',
    featureList: [
      'Pairing Code 8-Digit Instan tanpa scan kamera',
      'Broadcast Grup & Kontak Pribadi Massal dengan Media',
      'Pencari Grup WhatsApp Indonesia (Filter Only Indo & Global)',
      'Algoritma Anti-Banned dengan Jitter Delay & Simulasi Mengetik',
      'Auto Post WhatsApp Story & SWGC Grup',
      'Dukungan Multi-Bot Paralel hingga 3 Nomor WhatsApp',
      'Cloud Engine 24/7 & PWA Mobile App'
    ],
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'IDR',
      lowPrice: '0',
      highPrice: '100000',
      offerCount: '6',
      offers: [
        { '@type': 'Offer', name: 'Paket Free (Evaluasi 1 Hari)', price: '0', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' },
        { '@type': 'Offer', name: 'Paket Basic (3 Hari)', price: '5000', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' },
        { '@type': 'Offer', name: 'Paket Lite (7 Hari)', price: '10000', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' },
        { '@type': 'Offer', name: 'Paket Pro (15 Hari)', price: '25000', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' },
        { '@type': 'Offer', name: 'Paket Business (30 Hari · 2 Bot)', price: '50000', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' },
        { '@type': 'Offer', name: 'Paket Premium (60 Hari · 3 Bot)', price: '100000', priceCurrency: 'IDR', availability: 'https://schema.org/InStock' }
      ]
    }
  }

  const landingFaqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Bagaimana cara menyambungkan WhatsApp di DANQUERE tanpa scan kamera?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'DANQUERE menggunakan pairing code 8-digit. Masukkan nomor WhatsApp di menu Hubungkan Bot, lalu konfirmasi kode 8 karakter langsung dari menu Perangkat Tertaut di aplikasi WhatsApp HP Anda tanpa kamera kedua.'
        }
      },
      {
        '@type': 'Question',
        name: 'Apakah broadcast WhatsApp di DANQUERE aman dari risiko banned?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'DANQUERE dilengkapi jitter delay acak, simulasi status mengetik (human typing), batas pengiriman wajar, dan blacklist grup/kontak untuk menjaga ritme alami dan meminimalkan risiko pemblokiran.'
        }
      },
      {
        '@type': 'Question',
        name: 'Apakah DANQUERE bisa dipasang seperti aplikasi APK di HP?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Ya, DANQUERE mendukung Progressive Web App (PWA). Buka danquere.cloud di Chrome/Edge atau Safari, lalu pilih Tambahkan ke Layar Utama untuk memasangnya seperti aplikasi mandiri.'
        }
      },
      {
        '@type': 'Question',
        name: 'Bagaimana cara mencari grup WhatsApp Indonesia (Only Indo)?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Buka fitur Cari Grup WA, aktifkan filter Hanya Indonesia (Only Indo), ketik kata kunci seperti bisnis, UMKM, reseller, atau loker, lalu gabung otomatis menggunakan bot aktif atau salin link grupnya.'
        }
      },
      {
        '@type': 'Question',
        name: 'Apakah HP harus terus online saat broadcast berjalan?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Tidak. Mesin broadcast DANQUERE berjalan di cloud server 24/7 sehingga pengiriman tetap berjalan meski browser ditutup atau koneksi HP dimatikan.'
        }
      }
    ]
  }

  const publicMetaMap = {
    '/': {
      title: 'DANQUERE — Platform Broadcast & Otomasi WhatsApp Cloud 24/7',
      description: 'Broadcast WhatsApp massal ke grup & kontak via cloud 24/7. Pairing code 8-digit instan, cari grup WA Only Indo, WA Story otomatis, anti-banned & multi-bot mulai Rp5.000.',
      keywords: 'whatsapp broadcast, whatsapp blast, bot whatsapp cloud, cari grup wa indonesia, auto post wa story, pairing code whatsapp, danquere',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      schemas: [orgSchema, websiteSchema, appSchema, landingFaqSchema]
    },
    '/faq': {
      title: 'FAQ & Pusat Bantuan — DANQUERE WhatsApp Broadcast',
      description: 'Jawaban lengkap seputar cara pairing bot WhatsApp 8-digit, keamanan anti-banned, masa uji coba gratis, paket multi-bot, dan layanan bantuan DANQUERE.',
      keywords: 'faq danquere, bantuan bot whatsapp, cara pairing code whatsapp, paket broadcast wa',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      schemas: [
        landingFaqSchema,
        buildBreadcrumbSchema([{ name: 'Beranda', path: '/' }, { name: 'FAQ', path: '/faq' }])
      ]
    },
    '/tutorial': {
      title: 'Panduan & Tutorial Lengkap Broadcast WhatsApp — DANQUERE',
      description: 'Tutorial langkah demi langkah menghubungkan bot WhatsApp via pairing code, broadcast grup & kontak pribadi, cari grup WA Only Indo, dan jadwal otomatis di DANQUERE.',
      keywords: 'tutorial danquere, cara broadcast whatsapp grup, panduan pairing code wa, cara cari grup wa',
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'HowTo',
          name: 'Cara Menghubungkan Bot dan Menjalankan Broadcast WhatsApp di DANQUERE',
          description: 'Panduan 3 langkah cepat memulai otomasi broadcast WhatsApp cloud di DANQUERE.',
          totalTime: 'PT2M',
          step: [
            { '@type': 'HowToStep', position: 1, name: 'Daftar Akun Gratis', text: 'Buat akun di danquere.cloud/register dan verifikasi email dengan kode OTP 4 digit.' },
            { '@type': 'HowToStep', position: 2, name: 'Hubungkan Nomor WhatsApp', text: 'Buka menu Hubungkan Bot, masukkan nomor WhatsApp (628xxx), dapatkan Pairing Code 8-digit, lalu masukkan di Perangkat Tertaut WhatsApp HP.' },
            { '@type': 'HowToStep', position: 3, name: 'Mulai Broadcast & Automasi', text: 'Pilih fitur Broadcast Grup, Private Kontak, Cari Grup WA, atau Kirim WA Story untuk menjalankan kampanye otomatis 24/7.' }
          ]
        },
        buildBreadcrumbSchema([{ name: 'Beranda', path: '/' }, { name: 'Tutorial', path: '/tutorial' }])
      ]
    },
    '/listbot': {
      title: 'List Bot Live — Monitoring Status Server Bot DANQUERE',
      description: 'Pantau status koneksi dan performa bot WhatsApp DANQUERE secara realtime 24/7 langsung dari browser.',
      keywords: 'list bot danquere, status bot whatsapp, monitoring bot cloud',
      robots: 'index, follow',
      schemas: [buildBreadcrumbSchema([{ name: 'Beranda', path: '/' }, { name: 'List Bot', path: '/listbot' }])]
    },
    '/changelog': {
      title: 'Changelog & Pembaruan Sistem — DANQUERE',
      description: 'Catatan rilis resmi, fitur baru, dan peningkatan performa platform broadcast WhatsApp DANQUERE.',
      keywords: 'changelog danquere, update fitur danquere, rilis versi terbaru',
      robots: 'index, follow',
      schemas: [buildBreadcrumbSchema([{ name: 'Beranda', path: '/' }, { name: 'Changelog', path: '/changelog' }])]
    },
    '/tos': {
      title: 'Syarat & Ketentuan serta Privasi — DANQUERE',
      description: 'Syarat penggunaan, kebijakan privasi, keamanan sesi WhatsApp, dan ketentuan layanan resmi DANQUERE.',
      keywords: 'syarat ketentuan danquere, kebijakan privasi danquere, tos',
      robots: 'index, follow',
      schemas: [buildBreadcrumbSchema([{ name: 'Beranda', path: '/' }, { name: 'Syarat & Ketentuan', path: '/tos' }])]
    },
    '/login': {
      title: 'Masuk Akun — DANQUERE',
      description: 'Masuk ke dashboard DANQUERE untuk mengelola bot WhatsApp, broadcast grup & kontak, WA Story, dan pencarian grup.',
      keywords: 'login danquere, masuk dashboard broadcast whatsapp',
      robots: 'index, follow',
      schemas: []
    },
    '/register': {
      title: 'Daftar Gratis — DANQUERE WhatsApp Broadcast',
      description: 'Buat akun DANQUERE gratis dalam 1 menit. Langsung dapatkan akses evaluasi untuk broadcast WhatsApp, cari grup WA, dan WA Story otomatis.',
      keywords: 'daftar danquere, register bot whatsapp gratis, trial broadcast wa',
      robots: 'index, follow',
      schemas: []
    }
  }

  const matched = publicMetaMap[cleanPath]
  if (matched) {
    return {
      ...matched,
      canonical,
      ogType: 'website',
      ogImage: DEFAULT_OG_IMAGE
    }
  }

  return {
    title: null,
    description: 'Dashboard pengelolaan bot dan broadcast WhatsApp cloud profesional DANQUERE.',
    keywords: 'danquere, whatsapp broadcast dashboard, otomasi whatsapp',
    canonical,
    robots: 'noindex, nofollow',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    schemas: []
  }
}

// Expose pengaturan payment, WA admin & metadata SEO/AEO terbaru ke seluruh view EJS
router.use((req, res, next) => {
  const payCfg = Config.getPayment()
  const waNum = normalizeWaNumber(payCfg.waNumber)
  res.locals.adminWaNumber = waNum
  res.locals.adminWaDisplay = formatWaDisplay(waNum)
  res.locals.qrisEnabled = payCfg.qrisEnabled !== false
  res.locals.seo = buildSeoForPath(req.path, waNum)
  next()
})

// ── Dynamic XML Sitemap (SEO & AEO) ──────────────────────────────────────────
router.get('/sitemap.xml', (req, res) => {
  const today = new Date().toISOString().split('T')[0]
  const urls = [
    { loc: '/', changefreq: 'daily', priority: '1.0' },
    { loc: '/tutorial', changefreq: 'weekly', priority: '0.9' },
    { loc: '/faq', changefreq: 'weekly', priority: '0.9' },
    { loc: '/listbot', changefreq: 'hourly', priority: '0.8' },
    { loc: '/changelog', changefreq: 'weekly', priority: '0.7' },
    { loc: '/register', changefreq: 'monthly', priority: '0.8' },
    { loc: '/login', changefreq: 'monthly', priority: '0.6' },
    { loc: '/tos', changefreq: 'monthly', priority: '0.5' }
  ]

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${SITE_ORIGIN}${u.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>`

  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.send(xml)
})

// ── Public pages ──────────────────────────────────────────────────────────────
router.get('/', (req, res) => {
  if (req.session?.isAdmin) return res.redirect('/admin')
  if (req.session?.userId) return res.redirect('/home')
  res.render('landing', { title: 'DANQUERE' })
})

const renderInfoPage = (view, title, page) => (req, res) => {
  const user = req.session?.userId ? Users.findById(req.session.userId) : null
  res.render(view, { title, user, page })
}

router.get('/faq', renderInfoPage('faq', 'FAQ & Bantuan', 'faq'))
router.get('/tutorial', renderInfoPage('tutorial', 'Panduan & Tutorial', 'tutorial'))
router.get('/guide', (req, res) => res.redirect('/tutorial'))
router.get('/panduan', (req, res) => res.redirect('/tutorial'))
router.get('/tos', renderInfoPage('tos', 'Syarat & Ketentuan', 'tos'))
router.get('/terms', (req, res) => res.redirect('/tos'))
router.get('/privacy', (req, res) => res.redirect('/tos'))

router.get('/listbot', renderInfoPage('listbot', 'List Bot — Status Bot Realtime', 'listbot'))
router.get('/list-bot', (req, res) => res.redirect('/listbot'))
router.get('/bot-list', (req, res) => res.redirect('/listbot'))

router.get('/changelog', (req, res) => {
  const user = req.session?.userId ? Users.findById(req.session.userId) : null
  const activeBot = user ? Users.getActiveBot(req.session.userId) : null
  const botStatus = user ? getStatus(req.session.userId) : 'disconnected'
  res.render('changelog', { title: 'Changelog & Pembaruan Sistem', user, activeBot, botStatus, page: 'changelog' })
})
router.get('/update', (req, res) => res.redirect('/changelog'))
router.get('/updates', (req, res) => res.redirect('/changelog'))

// ── Auth routes: /login /register /verify-otp /forgot-password /reset-password /logout
router.use('/', authRouter)
router.use('/auth', authRouter)

// ── Payment routes: /api/payment/*
router.use('/api/payment', paymentRouter)

// ── API routes: /api/*
router.use('/api', apiRouter)

// ── Admin routes: /admin/*
router.use('/admin', adminRouter)

// ── Dashboard routes: /home /connect /groups /contacts /story /history /profile /pricing
// Dipasang setelah /api agar route publik dan api tidak terkena requireAuth dashboard
router.use('/', dashboardRouter)

export default router
