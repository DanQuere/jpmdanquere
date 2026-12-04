import { Router } from 'express'
import { Users, Config } from '../database.js'
import { getStatus } from '../bot/manager.js'
import authRouter from './auth.js'
import dashboardRouter from './dashboard.js'
import apiRouter from './api.js'
import adminRouter from './admin.js'
import paymentRouter from './payment.js'

const router = Router()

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

// Expose pengaturan payment & WA admin terbaru ke seluruh view EJS
router.use((req, res, next) => {
  const payCfg = Config.getPayment()
  const waNum = normalizeWaNumber(payCfg.waNumber)
  res.locals.adminWaNumber = waNum
  res.locals.adminWaDisplay = formatWaDisplay(waNum)
  res.locals.qrisEnabled = payCfg.qrisEnabled !== false
  next()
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
