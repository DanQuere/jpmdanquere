/**
 * Admin Panel Routes
 * All routes require isAdmin session flag
 */
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { v4 as uuidv4 } from 'uuid'
import { Users, ContactsDB, Templates, BroadcastHistory, Blacklist, Scheduled, Config, AdsDB, PaymentsDB, ReferralsDB } from '../database.js'
import { requireAdmin } from '../middleware/auth.js'
import { forceDisconnectAllBots, disconnectBotById, getAdminConnectedBots, getAdminBotGroups, startAdminBroadcast, stopAdminBroadcast, getAdminBroadcastStatus, cleanDeadAndOrphanedSessions } from '../bot/manager.js'
import { MarketingService } from '../lib/marketing.js'
import { syncAllPendingPayments, syncSinglePayment, activatePlanForPayment } from '../lib/paymentSync.js'
import { uploadToVyDrive } from '../lib/vydrive.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)
const DATA_DIR   = path.join(__dirname, '..', 'data')

const router = Router()
router.use(requireAdmin)

// ─────────────────────────────────────────
// VIEWS
// ─────────────────────────────────────────

router.get('/', (req, res) => res.redirect('/admin/dashboard'))

router.get('/dashboard', (req, res) => {
  const users    = Users.getAll()
  const contacts = _readFile('contacts.json')
  const history  = _readFile('broadcast_history.json')
  const scheduled = _readFile('scheduled.json')
  const templates = _readFile('templates.json')
  const blacklist = _readFile('blacklist.json')
  const ads       = AdsDB.getAll()
  const rawPayments = PaymentsDB.getAll()

  const planCounts = { free: 0, basic: 0, lite: 0, pro: 0, business: 0, premium: 0 }
  let totalBots = 0, connectedBots = 0, adminCount = 0
  for (const u of users) {
    planCounts[u.plan || 'free'] = (planCounts[u.plan || 'free'] || 0) + 1
    if (u.role === 'admin' || u.isAdmin === true) adminCount++
    for (const b of (u.bots || [])) {
      totalBots++
      if (b.status === 'connected') connectedBots++
    }
  }

  let totalRevenue = 0
  let successPayments = 0
  for (const p of rawPayments) {
    const st = (p.status || '').toLowerCase()
    if (st === 'success' || st === 'paid' || st === 'settlement') {
      successPayments++
      totalRevenue += Number(p.amount || p.total || p.nominal || 0)
    }
  }

  res.render('admin/dashboard', {
    title: 'Admin Dashboard',
    page: 'dashboard',
    stats: {
      users: users.length,
      adminCount,
      totalBots,
      connectedBots,
      contacts: contacts.length,
      historyCount: history.length,
      scheduledPending: scheduled.filter(s => s.status === 'pending').length,
      templates: templates.length,
      blacklist: blacklist.length,
      totalPayments: rawPayments.length,
      successPayments,
      totalRevenue,
      adsCount: ads.length,
      activeAdsCount: ads.filter(a => a.active).length,
    },
    planCounts,
    recentUsers: [...users].sort((a,b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5),
    ads,
    recentPayments: rawPayments.slice(0, 5).map(p => {
      const u = users.find(user => user.id === p.userId)
      return {
        ...p,
        userName: u ? u.username : (p.username || 'User'),
        userEmail: u ? u.email : (p.email || '-')
      }
    }),
    config: Config.get(),
  })
})

router.get('/payments', (req, res) => {
  const rawPayments = PaymentsDB.getAll()
  const users = Users.getAll()
  const userMap = new Map(users.map(u => [u.id, u]))

  const payments = rawPayments.map(p => {
    const user = userMap.get(p.userId) || null
    return {
      ...p,
      userName: user ? user.username : (p.username || 'User Dihapus'),
      userEmail: user ? user.email : (p.email || '-'),
      userPhone: user ? user.phone : (p.phone || '-'),
      currentPlan: user ? user.plan : 'unknown',
    }
  })

  let totalRevenue = 0
  let successCount = 0
  let pendingCount = 0
  let failedCount = 0

  for (const p of payments) {
    const st = (p.status || '').toLowerCase()
    const amt = Number(p.amount || p.total || p.nominal || 0)
    if (st === 'success' || st === 'paid' || st === 'settlement') {
      successCount++
      totalRevenue += amt
    } else if (st === 'pending') {
      pendingCount++
    } else {
      failedCount++
    }
  }

  res.render('admin/payments', {
    title: 'Riwayat Pembelian Plan',
    page: 'payments',
    payments,
    stats: {
      total: payments.length,
      successCount,
      pendingCount,
      failedCount,
      totalRevenue
    },
    config: Config.get(),
  })
})

const ADMIN_USERS_PAGE_SIZE = 25

function _getFilteredSortedUsers({ q = '', role = '', plan = '' } = {}) {
  const query = String(q || '').toLowerCase().trim()
  const roleFilter = String(role || '').trim()
  const planFilter = String(plan || '').trim()

  const sorted = Users.getAll().sort((a, b) => {
    const aAdmin = (a.role === 'admin' || a.isAdmin === true) ? 1 : 0
    const bAdmin = (b.role === 'admin' || b.isAdmin === true) ? 1 : 0
    if (aAdmin !== bAdmin) return bAdmin - aAdmin
    return new Date(b.created_at) - new Date(a.created_at)
  })

  if (!query && !roleFilter && !planFilter) return sorted

  return sorted.filter(u => {
    const isAdminUser = u.role === 'admin' || u.isAdmin === true
    const uRole = isAdminUser ? 'admin' : 'user'
    const uPlan = u.plan || 'free'

    if (roleFilter && uRole !== roleFilter) return false
    if (planFilter && uPlan !== planFilter) return false
    if (query) {
      const hay = `${u.username || ''} ${u.email || ''} ${u.phone || ''} ${u.id || ''}`.toLowerCase()
      if (!hay.includes(query)) return false
    }
    return true
  })
}

router.get('/users', (req, res) => {
  const allUsers = _getFilteredSortedUsers()
  const adminCount = allUsers.filter(u => u.role === 'admin' || u.isAdmin === true).length
  const users = allUsers.slice(0, ADMIN_USERS_PAGE_SIZE)
  res.render('admin/users', {
    title: 'Manajemen User',
    page: 'users',
    users,
    totalUsers: allUsers.length,
    adminCount,
    pageSize: ADMIN_USERS_PAGE_SIZE,
    hasMore: allUsers.length > ADMIN_USERS_PAGE_SIZE,
    config: Config.get(),
  })
})

router.get('/data', (req, res) => {
  const files = ['users','contacts','templates','broadcast_history','blacklist','scheduled']
  const counts = {}
  for (const f of files) {
    counts[f] = _readFile(f + '.json').length
  }
  res.render('admin/data', {
    title: 'Manajemen Data',
    page: 'data',
    counts,
    config: Config.get(),
  })
})

router.get('/config', (req, res) => {
  const users = Users.getAll()
  const adminUsers = users.filter(u => u.role === 'admin' || u.isAdmin === true)
  res.render('admin/config', {
    title: 'Konfigurasi Aplikasi',
    page: 'config',
    config: Config.get(),
    adminUsers,
  })
})

router.get('/ads', (req, res) => {
  const ads = AdsDB.getAll()
  res.render('admin/ads', {
    title: 'Manajemen Iklan Banner',
    page: 'ads',
    ads,
    config: Config.get(),
  })
})

router.get('/marketing', (req, res) => {
  const stats = MarketingService.getStats()
  res.render('admin/marketing', {
    title: 'Marketing & Broadcast Email',
    page: 'marketing',
    stats,
    config: Config.get(),
  })
})

// ─────────────────────────────────────────
// API — Banner Ads
// ─────────────────────────────────────────

router.get('/api/ads', (req, res) => {
  res.json({ ok: true, ads: AdsDB.getAll() })
})

router.post('/api/ads', (req, res) => {
  const { title, image, description, link, buttonText, badge, active } = req.body
  if (!title || !image || !link) {
    return res.json({ ok: false, message: 'Judul, gambar URL, dan link wajib diisi' })
  }
  const newAd = AdsDB.create({ title, image, description, link, buttonText, badge, active })
  res.json({ ok: true, ad: newAd })
})

router.put('/api/ads/:id', (req, res) => {
  const updated = AdsDB.update(req.params.id, req.body)
  if (!updated) return res.json({ ok: false, message: 'Iklan tidak ditemukan' })
  res.json({ ok: true, ad: updated })
})

router.post('/api/ads/:id/toggle', (req, res) => {
  const ad = AdsDB.getById(req.params.id)
  if (!ad) return res.json({ ok: false, message: 'Iklan tidak ditemukan' })
  const updated = AdsDB.update(req.params.id, { active: !ad.active })
  res.json({ ok: true, ad: updated })
})

router.delete('/api/ads/:id', (req, res) => {
  const deleted = AdsDB.delete(req.params.id)
  if (!deleted) return res.json({ ok: false, message: 'Gagal menghapus iklan' })
  res.json({ ok: true })
})

// ─────────────────────────────────────────
// API — Payments
// ─────────────────────────────────────────

router.get('/api/payments', (req, res) => {
  res.json({ ok: true, payments: PaymentsDB.getAll() })
})

router.get('/api/payments/:id', (req, res) => {
  const payment = PaymentsDB.findById(req.params.id)
  if (!payment) return res.json({ ok: false, message: 'Transaksi tidak ditemukan' })
  const user = payment.userId ? Users.findById(payment.userId) : null
  res.json({ ok: true, payment, user })
})

router.post('/api/payments/:id/status', (req, res) => {
  const { status, autoUpgrade } = req.body
  if (!status) return res.json({ ok: false, message: 'Status wajib dipilih' })

  const payment = PaymentsDB.findById(req.params.id)
  if (!payment) return res.json({ ok: false, message: 'Transaksi pembayaran tidak ditemukan' })

  const normalizedStatus = status.toLowerCase()
  const updateData = { status: normalizedStatus }
  if (normalizedStatus === 'success' || normalizedStatus === 'paid') {
    updateData.paidAt = payment.paidAt || new Date().toISOString()
  }

  const updated = PaymentsDB.update(payment.id, updateData)

  let upgraded = false
  if ((normalizedStatus === 'success' || normalizedStatus === 'paid') && autoUpgrade && payment.userId) {
    const actResult = activatePlanForPayment(payment.depositId, { force: true })
    upgraded = Boolean(actResult.ok)
  }

  res.json({ ok: true, payment: updated, upgraded })
})

router.post('/api/payments/sync-gateway', async (req, res) => {
  try {
    const result = await syncAllPendingPayments()
    res.json({ ok: true, result })
  } catch (err) {
    console.error('[Admin:SyncGateway] Error:', err.message)
    res.status(500).json({ ok: false, message: 'Gagal sinkron gateway: ' + err.message })
  }
})

router.post('/api/payments/:id/check-gateway', async (req, res) => {
  try {
    const payment = PaymentsDB.findById(req.params.id)
    if (!payment) return res.json({ ok: false, message: 'Transaksi tidak ditemukan' })

    const result = await syncSinglePayment(payment.depositId)
    const updated = PaymentsDB.findById(payment.id)
    res.json({ ok: true, payment: updated, result })
  } catch (err) {
    console.error('[Admin:CheckSingleGateway] Error:', err.message)
    res.status(500).json({ ok: false, message: 'Gagal cek status gateway: ' + err.message })
  }
})

router.delete('/api/payments/:id', (req, res) => {
  const deleted = PaymentsDB.delete(req.params.id)
  if (!deleted) return res.json({ ok: false, message: 'Transaksi gagal dihapus atau tidak ditemukan' })
  res.json({ ok: true })
})

router.post('/api/payments/auto-expire', async (req, res) => {
  // Sync dengan gateway dulu sebelum tandai expired
  const syncResult = await syncAllPendingPayments().catch(() => null)
  const changed = PaymentsDB.autoExpire()
  res.json({ ok: true, changed, syncResult })
})

// ─────────────────────────────────────────
// API — Marketing & Broadcast Email
// ─────────────────────────────────────────

router.get('/api/marketing/stats', (req, res) => {
  res.json({ ok: true, stats: MarketingService.getStats() })
})

router.post('/api/marketing/broadcast', async (req, res) => {
  try {
    const { target, subject, title, body, promoBadge, ctaUrl, ctaLabel, testEmail } = req.body
    if (!subject || !body) {
      return res.json({ ok: false, message: 'Subject dan isi pesan email wajib diisi' })
    }
    const result = await MarketingService.sendBroadcast({
      target: target || 'expired',
      subject,
      title,
      body,
      promoBadge,
      ctaUrl,
      ctaLabel,
      testEmail
    })
    res.json({ ok: true, result })
  } catch (err) {
    res.json({ ok: false, message: err.message || 'Gagal mengirim email broadcast' })
  }
})

router.post('/api/marketing/routine/run', async (req, res) => {
  try {
    const result = await MarketingService.runRetentionRoutine(true)
    res.json({ ok: true, result })
  } catch (err) {
    res.json({ ok: false, message: err.message || 'Gagal menjalankan rutin marketing' })
  }
})

// ─────────────────────────────────────────
// API — Users
// ─────────────────────────────────────────

/** GET users as JSON (supports pagination & server-side search/filter) */
router.get('/api/users', (req, res) => {
  const { q = '', role = '', plan = '' } = req.query
  const hasPaging = req.query.offset !== undefined || req.query.limit !== undefined || q || role || plan
  const filtered = _getFilteredSortedUsers({ q, role, plan })

  if (!hasPaging) {
    const users = filtered.map(u => {
      const { password, ...safe } = u
      return safe
    })
    return res.json({ ok: true, users, total: users.length, hasMore: false })
  }

  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0)
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || ADMIN_USERS_PAGE_SIZE))
  const slice = filtered.slice(offset, offset + limit).map(u => {
    const { password, ...safe } = u
    return safe
  })

  res.json({
    ok: true,
    users: slice,
    total: filtered.length,
    offset,
    limit,
    hasMore: offset + slice.length < filtered.length
  })
})

/** GET user detail (with plan status, expiry, stats & counts) */
router.get('/api/users/:id/detail', (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  const { password, ...safe } = user
  const planKey = user.plan || 'free'
  const planCfg = Config.getPlan(planKey) || { name: 'Free', maxBots: 1, maxMsgsPerDay: 1000, features: [] }
  const now = new Date()
  const isExpired = Boolean(user.plan_expires_at && now > new Date(user.plan_expires_at))

  let daysRemaining = null
  let expiresFormatted = null
  if (user.plan_expires_at) {
    const expDate = new Date(user.plan_expires_at)
    const diffMs = expDate.getTime() - now.getTime()
    daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
    expiresFormatted = expDate.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }) + ' WIB'
  }

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
  const todayMsgs = (user.daily_msgs && user.daily_msgs.date === today) ? (user.daily_msgs.count || 0) : 0
  const todaySearches = (user.daily_searches && user.daily_searches.date === today) ? (user.daily_searches.count || 0) : 0

  const contacts = ContactsDB.getByUserId(req.params.id)
  const templates = Templates.getByUserId(req.params.id)
  const history = BroadcastHistory.getByUserId(req.params.id, 500)
  const blacklist = Blacklist.getByUserId(req.params.id)
  const scheduled = Scheduled.getByUserId(req.params.id)
  const payments = PaymentsDB.getByUserId(req.params.id, 10)

  const stats = {
    totalBots: (user.bots || []).length,
    connectedBots: (user.bots || []).filter(b => b.status === 'connected').length,
    maxBots: planCfg.maxBots || 1,
    todayMsgs,
    maxMsgsPerDay: planCfg.maxMsgsPerDay ?? 1000,
    todaySearches,
    contactsCount: contacts.length,
    templatesCount: templates.length,
    broadcastHistoryCount: history.length,
    blacklistCount: blacklist.length,
    scheduledCount: scheduled.length,
    scheduledPendingCount: scheduled.filter(s => s.status === 'pending').length,
    paymentsCount: payments.length,
  }

  res.json({
    ok: true,
    user: safe,
    plan: {
      key: planKey,
      name: planCfg.name || planKey.toUpperCase(),
      price: planCfg.price || 0,
      features: planCfg.features || [],
      isExpired,
      expiresAt: user.plan_expires_at || null,
      expiresFormatted,
      daysRemaining,
    },
    stats,
    payments,
    bots: (user.bots || []).map(b => ({
      sessionId: b.sessionId,
      phone: b.phone,
      status: b.status,
      connectedAt: b.connectedAt || null,
      settings: b.settings || {}
    })),
    recentBroadcasts: history.slice(0, 5)
  })
})

/** GET single user */
router.get('/api/users/:id', (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  const { password, ...safe } = user
  res.json({ ok: true, user: safe })
})

/** PATCH update user (username, email, phone, plan, role, plan_expires_at) */
router.patch('/api/users/:id', (req, res) => {
  const { username, email, phone, plan, role, plan_expires_at } = req.body
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  const fields = {}
  if (username) {
    const conflict = Users.findByEmailOrUsernameExcept(email || user.email, username, req.params.id)
    if (conflict) return res.json({ ok: false, message: 'Username atau email sudah digunakan' })
    fields.username = username.trim()
  }
  if (email) {
    const conflict = Users.findByEmailOrUsernameExcept(email, username || user.username, req.params.id)
    if (conflict) return res.json({ ok: false, message: 'Username atau email sudah digunakan' })
    fields.email = email.trim().toLowerCase()
  }
  if (phone !== undefined) {
    let cleanPhone = String(phone).replace(/[^0-9]/g, '')
    if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.slice(1)
    if (cleanPhone.startsWith('8')) cleanPhone = '62' + cleanPhone
    fields.phone = cleanPhone
  }
  if (plan && ['free','basic','lite','pro','business','premium'].includes(plan)) {
    const planChanged = (plan !== user.plan)
    fields.plan = plan
    const planCfg = Config.getPlan(plan)
    const durationDays = planCfg?.durationDays || 0

    const isOldPrefill = planChanged && plan_expires_at && user.plan_expires_at &&
      (new Date(plan_expires_at).getTime() === new Date(user.plan_expires_at).getTime())

    if (plan_expires_at !== undefined && !isOldPrefill) {
      fields.plan_expires_at = plan_expires_at ? new Date(plan_expires_at).toISOString() : null
    } else if (planChanged) {
      fields.plan_expires_at = (durationDays > 0)
        ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString()
        : null
    }
  } else if (plan_expires_at !== undefined) {
    fields.plan_expires_at = plan_expires_at ? new Date(plan_expires_at).toISOString() : null
  }

  if (role && ['admin','user'].includes(role)) {
    fields.role = role
    fields.isAdmin = (role === 'admin')
  }

  Users.update(req.params.id, fields)
  if (fields.plan && fields.plan !== 'free') {
    try {
      ReferralsDB.processRefereeUpgrade(req.params.id, fields.plan)
    } catch (refErr) {
      console.error('[Referral] Error in admin user patch plan:', refErr.message)
    }
  }
  res.json({ ok: true })
})

/** POST toggle/set user role */
router.post('/api/users/:id/role', (req, res) => {
  const { role } = req.body
  if (!['admin','user'].includes(role)) return res.json({ ok: false, message: 'Role tidak valid' })
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  Users.update(req.params.id, { role, isAdmin: (role === 'admin') })
  res.json({ ok: true, role })
})

/** POST reset user password */
router.post('/api/users/:id/reset-password', async (req, res) => {
  const { newPassword } = req.body
  if (!newPassword || newPassword.length < 6)
    return res.json({ ok: false, message: 'Password minimal 6 karakter' })

  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  const hashed = await bcrypt.hash(newPassword, 10)
  Users.update(req.params.id, { password: hashed })
  res.json({ ok: true })
})

/** POST set user plan & expiry */
router.post('/api/users/:id/plan', (req, res) => {
  const { plan, durationDays, customExpiresAt, lifetime } = req.body
  if (!['free','basic','lite','pro','business','premium'].includes(plan))
    return res.json({ ok: false, message: 'Plan tidak valid' })

  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  let plan_expires_at = null

  if (lifetime === true || lifetime === 'true') {
    plan_expires_at = null
  } else if (customExpiresAt) {
    plan_expires_at = new Date(customExpiresAt).toISOString()
  } else if (durationDays !== undefined && !isNaN(parseInt(durationDays))) {
    const days = parseInt(durationDays)
    plan_expires_at = days > 0 ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() : null
  } else {
    // Default dari config plan
    const planCfg = Config.getPlan(plan)
    const days = planCfg?.durationDays || (plan === 'free' ? 0 : 30)
    plan_expires_at = (days > 0)
      ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
      : null
  }

  Users.update(req.params.id, { plan, plan_expires_at, plan_reminder_sent: false })
  console.log(`[Admin] Plan user ${req.params.id} diubah ke ${plan}` + (plan_expires_at ? ` (exp: ${plan_expires_at})` : ' (no expiry / lifetime)'))
  res.json({ ok: true, plan, plan_expires_at })
})

/** POST update or extend user expiry date */
router.post('/api/users/:id/expiry', (req, res) => {
  const { addDays, customExpiresAt, lifetime, expireNow } = req.body
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  let plan_expires_at = user.plan_expires_at

  if (lifetime === true || lifetime === 'true') {
    plan_expires_at = null
  } else if (expireNow === true || expireNow === 'true') {
    plan_expires_at = new Date(Date.now() - 60000).toISOString()
  } else if (customExpiresAt) {
    plan_expires_at = new Date(customExpiresAt).toISOString()
  } else if (addDays !== undefined && !isNaN(parseInt(addDays))) {
    const days = parseInt(addDays)
    const baseTime = (user.plan_expires_at && new Date(user.plan_expires_at) > new Date())
      ? new Date(user.plan_expires_at).getTime()
      : Date.now()
    plan_expires_at = new Date(baseTime + days * 24 * 60 * 60 * 1000).toISOString()
  }

  Users.update(req.params.id, { plan_expires_at, plan_reminder_sent: false })
  console.log(`[Admin] Expiry user ${req.params.id} diubah menjadi: ${plan_expires_at || 'LIFETIME'}`)
  res.json({ ok: true, plan_expires_at })
})

/** DELETE user and all their data */
router.delete('/api/users/:id', (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  // Remove all user-specific data from other tables
  ContactsDB.clearByUserId(req.params.id)
  _clearUserFromFile('templates.json', req.params.id)
  _clearUserFromFile('broadcast_history.json', req.params.id)
  _clearUserFromFile('blacklist.json', req.params.id)
  _clearUserFromFile('scheduled.json', req.params.id)

  Users.delete(req.params.id)
  res.json({ ok: true })
})

// ─────────────────────────────────────────
// API — Config
// ─────────────────────────────────────────

/** GET current config */
router.get('/api/config', (req, res) => {
  res.json({ ok: true, config: Config.get() })
})

/** PATCH app settings */
router.patch('/api/config/app', (req, res) => {
  const allowed = ['siteName','siteTagline','registrationOpen','maintenanceMode','maxFileUploadMB']
  const fields = {}
  for (const key of allowed) {
    if (req.body[key] !== undefined) fields[key] = req.body[key]
  }
  Config.updateApp(fields)
  res.json({ ok: true, config: Config.get() })
})

/** PATCH plan config */
router.patch('/api/config/plans/:planKey', (req, res) => {
  const { planKey } = req.params
  if (!['free','basic','lite','pro','business','premium'].includes(planKey))
    return res.json({ ok: false, message: 'Plan tidak valid' })

  const allowed = ['name','price','maxBots','maxMsgsPerDay','features']
  const fields = {}
  for (const key of allowed) {
    if (req.body[key] !== undefined) fields[key] = req.body[key]
  }
  Config.updatePlan(planKey, fields)
  res.json({ ok: true, config: Config.get() })
})

/** PATCH payment gateway config */
router.patch('/api/config/payment', (req, res) => {
  const { activeGateway, waNumber, qrisEnabled, paydisini, dqpay } = req.body
  const fields = {}
  if (activeGateway !== undefined) fields.activeGateway = activeGateway
  if (qrisEnabled !== undefined)   fields.qrisEnabled = Boolean(qrisEnabled)
  if (waNumber !== undefined) {
    let cleanWa = String(waNumber).replace(/\D/g, '')
    if (cleanWa.startsWith('0')) cleanWa = '62' + cleanWa.slice(1)
    if (!cleanWa || cleanWa.length < 9) {
      return res.json({ ok: false, message: 'Nomor WhatsApp admin tidak valid (contoh: 6282389924037 atau 082389924037)' })
    }
    fields.waNumber = cleanWa
  }
  if (paydisini !== undefined)     fields.paydisini = paydisini
  if (dqpay !== undefined)         fields.dqpay = dqpay

  Config.updatePayment(fields)
  res.json({ ok: true, config: Config.get() })
})

/** POST change admin password */
router.post('/api/config/admin-password', async (req, res) => {
  const { currentPassword, newPassword } = req.body
  if (!currentPassword || !newPassword || newPassword.length < 8)
    return res.json({ ok: false, message: 'Password baru minimal 8 karakter' })

  const adminCfg = Config.getAdmin()
  const match = await bcrypt.compare(currentPassword, adminCfg.passwordHash)
  if (!match) return res.json({ ok: false, message: 'Password saat ini salah' })

  const hashed = await bcrypt.hash(newPassword, 12)
  Config.updateAdmin({ passwordHash: hashed })
  res.json({ ok: true })
})

// ─────────────────────────────────────────
// API — Data Management
// ─────────────────────────────────────────

/** GET counts of all data files */
router.get('/api/data/counts', (req, res) => {
  const files = ['users','contacts','templates','broadcast_history','blacklist','scheduled']
  const counts = {}
  for (const f of files) counts[f] = _readFile(f + '.json').length
  res.json({ ok: true, counts })
})

/** POST backup — download all user data as JSON */
router.get('/api/backup', (req, res) => {
  const backup = {
    exportedAt: new Date().toISOString(),
    version: 1,
    data: {}
  }

  const files = ['users','contacts','templates','broadcast_history','blacklist','scheduled']
  for (const f of files) {
    backup.data[f] = _readFile(f + '.json')
  }

  // Strip password hashes from users
  backup.data.users = backup.data.users.map(u => {
    const { password, ...safe } = u
    return safe
  })

  const json = JSON.stringify(backup, null, 2)
  const filename = `danquere-backup-${new Date().toISOString().slice(0,10)}.json`
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('Content-Type', 'application/json')
  res.send(json)
})

/** POST backup users only (without passwords) */
router.get('/api/backup/users', (req, res) => {
  const users = Users.getAll().map(u => {
    const { password, ...safe } = u
    return safe
  })
  const json = JSON.stringify({ exportedAt: new Date().toISOString(), users }, null, 2)
  const filename = `danquere-users-${new Date().toISOString().slice(0,10)}.json`
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('Content-Type', 'application/json')
  res.send(json)
})

/** POST restore — upload backup JSON and merge */
import multer from 'multer'
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } })

router.post('/api/restore', upload.single('backup'), (req, res) => {
  if (!req.file) return res.json({ ok: false, message: 'File backup tidak ditemukan' })

  let backup
  try {
    backup = JSON.parse(req.file.buffer.toString('utf8'))
  } catch {
    return res.json({ ok: false, message: 'File backup tidak valid (bukan JSON)' })
  }

  if (!backup.data || !backup.data.users)
    return res.json({ ok: false, message: 'Format backup tidak valid' })

  // Merge users: only add users that don't exist yet (by email)
  const existingUsers = Users.getAll()
  let added = 0
  for (const u of backup.data.users) {
    if (!u.email || !u.username) continue
    const exists = existingUsers.find(e => e.email === u.email)
    if (exists) continue
    // Restored users need a placeholder password since hashes aren't included
    const restored = {
      ...u,
      id: u.id || `restored-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      plan: u.plan || 'free',
      bots: [],
      password: u.password || '$2a$10$PLACEHOLDER_HASH_NEEDS_RESET', // will need password reset
    }
    const all = Users.getAll()
    all.push(restored)
    fs.writeFileSync(path.join(DATA_DIR, 'users.json'), JSON.stringify(all, null, 2))
    added++
  }

  res.json({ ok: true, added, message: `${added} user berhasil dipulihkan` })
})

/** DELETE clear a specific data table */
router.delete('/api/data/:table', (req, res) => {
  const { table } = req.params
  const allowed = ['contacts','templates','broadcast_history','blacklist','scheduled']
  if (!allowed.includes(table))
    return res.json({ ok: false, message: 'Tabel tidak valid atau tidak dapat dihapus' })

  const file = path.join(DATA_DIR, table + '.json')
  fs.writeFileSync(file, '[]')
  res.json({ ok: true, message: `Tabel ${table} berhasil dikosongkan` })
})

// ─────────────────────────────────────────
// API — Session Management (Bot Sessions)
// ─────────────────────────────────────────

/** GET all bot sessions for a user */
router.get('/api/users/:id/sessions', (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  const bots = (user.bots || []).map(b => ({
    sessionId:   b.sessionId,
    phone:       b.phone,
    status:      b.status,
    connectedAt: b.connectedAt || null,
  }))
  res.json({ ok: true, bots })
})

/** DELETE all bot sessions for a user (force disconnect + delete files) */
router.delete('/api/users/:id/sessions', async (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  try {
    await forceDisconnectAllBots(req.params.id)
    console.log(`[Admin] Semua sesi user ${req.params.id} dihapus oleh admin`)
    res.json({ ok: true })
  } catch (err) {
    console.error('[Admin] Gagal hapus semua sesi:', err.message)
    res.json({ ok: false, message: 'Gagal menghapus sesi: ' + err.message })
  }
})

/** DELETE a single bot session by sessionId */
router.delete('/api/users/:id/sessions/:sessionId', async (req, res) => {
  const { id, sessionId } = req.params
  const user = Users.findById(id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  try {
    const result = await disconnectBotById(id, sessionId)
    console.log(`[Admin] Sesi ${sessionId.slice(0,8)}... user ${id} dihapus oleh admin`)
    res.json(result)
  } catch (err) {
    console.error('[Admin] Gagal hapus sesi:', err.message)
    res.json({ ok: false, message: 'Gagal menghapus sesi: ' + err.message })
  }
})

/** POST reset limit pesan dan pencarian harian user */
router.post('/api/users/:id/reset-limit', (req, res) => {
  const user = Users.findById(req.params.id)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  Users.update(req.params.id, {
    daily_msgs: { date: '', count: 0 },
    daily_searches: { date: '', count: 0 }
  })
  console.log(`[Admin] Limit harian user ${user.username} (${user.id}) berhasil direset`)
  res.json({ ok: true, message: `Limit harian user ${user.username} berhasil direset ke 0` })
})

/** POST clear dead sessions (>7 days) & orphaned folders */
router.post('/api/sessions/clear-dead', async (req, res) => {
  try {
    const result = await cleanDeadAndOrphanedSessions({ maxInactiveDays: 7 })
    res.json({
      ok: true,
      message: `Pembersihan berhasil: ${result.totalDeleted} sesi dihapus (${result.orphanedDeleted} folder yatim/orphaned, ${result.inactiveDeleted} sesi mati >7 hari).`,
      ...result
    })
  } catch (err) {
    console.error('[Admin:ClearDeadSessions] Error:', err)
    res.status(500).json({ ok: false, message: err.message || 'Gagal membersihkan sesi' })
  }
})

/** DELETE clear data for a specific user from a specific table */
router.delete('/api/data/:table/user/:userId', (req, res) => {
  const { table, userId } = req.params
  const allowed = ['contacts','templates','broadcast_history','blacklist','scheduled']
  if (!allowed.includes(table))
    return res.json({ ok: false, message: 'Tabel tidak valid' })

  _clearUserFromFile(table + '.json', userId)
  res.json({ ok: true })
})

// ─────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────

function _readFile(filename) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8'))
  } catch { return [] }
}

function _clearUserFromFile(filename, userId) {
  try {
    const file = path.join(DATA_DIR, filename)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    const filtered = data.filter(item => item.userId !== userId)
    fs.writeFileSync(file, JSON.stringify(filtered, null, 2))
  } catch {}
}


// ── Admin Referrals View & APIs ──────────────────────────────────────────────

router.get('/referrals', (req, res) => {
  const allReferrals = ReferralsDB.getAll()
  const stats = ReferralsDB.getAllStats()
  const refConfig = Config.getReferral()
  res.render('admin/referrals', {
    title: 'Manajemen Referral & Afiliasi',
    page: 'referrals',
    referrals: allReferrals,
    stats,
    refConfig,
    config: Config.get()
  })
})

router.get('/api/referrals', (req, res) => {
  const allReferrals = ReferralsDB.getAll()
  const stats = ReferralsDB.getAllStats()
  const refConfig = Config.getReferral()
  res.json({ ok: true, stats, referrals: allReferrals, refConfig })
})

router.post('/api/referrals/:id/grant', (req, res) => {
  const { id } = req.params
  const result = ReferralsDB.grantReward(id, true)
  if (!result.ok) {
    return res.status(400).json(result)
  }
  return res.json({ ok: true, msg: 'Reward referral berhasil diberikan ke pengundang!', ...result })
})

router.post('/api/referrals/:id/approve', (req, res) => {
  const { id } = req.params
  const ref = ReferralsDB.findById(id)
  if (!ref) return res.status(404).json({ ok: false, msg: 'Referral tidak ditemukan' })

  ReferralsDB.update(id, {
    status: 'qualified',
    isPotentialFraud: false,
    adminNotes: 'Disetujui oleh admin (Fraud bypass manual)',
    qualifiedAt: new Date().toISOString()
  })

  const rewardRes = ReferralsDB.grantReward(id)
  res.json({ ok: true, msg: 'Referral berhasil disetujui & reward dikreditkan!', reward: rewardRes })
})

router.post('/api/referrals/:id/reject', (req, res) => {
  const { id } = req.params
  const ref = ReferralsDB.findById(id)
  if (!ref) return res.status(404).json({ ok: false, msg: 'Referral tidak ditemukan' })

  ReferralsDB.update(id, {
    status: 'rejected',
    adminNotes: req.body.reason || 'Ditolak oleh admin karena terindikasi kecurangan/spam.'
  })
  res.json({ ok: true, msg: 'Referral berhasil ditolak.' })
})

router.delete('/api/referrals/:id', (req, res) => {
  const { id } = req.params
  const ok = ReferralsDB.delete(id)
  if (!ok) return res.status(404).json({ ok: false, msg: 'Referral tidak ditemukan' })
  res.json({ ok: true, msg: 'Data referral berhasil dihapus.' })
})

router.post('/api/referrals/config', (req, res) => {
  const {
    enabled,
    minPlanToQualify,
    rewardPlan,
    rewardDays,
    blockSameIp,
    autoGrantReward,
    milestones
  } = req.body

  const updated = Config.updateReferral({
    enabled: Boolean(enabled),
    minPlanToQualify: minPlanToQualify || 'basic',
    rewardPlan: rewardPlan || 'basic',
    rewardDays: Number(rewardDays) || 3,
    blockSameIp: Boolean(blockSameIp),
    autoGrantReward: Boolean(autoGrantReward),
    milestones: Array.isArray(milestones) ? milestones : undefined
  })

  res.json({ ok: true, msg: 'Pengaturan referral berhasil disimpan!', config: updated.referral })
})


// ── Admin Broadcast via User Bot Sessions ────────────────────────────────────

router.get('/broadcast', (req, res) => {
  const connectedBots = getAdminConnectedBots()
  const histFile = path.join(DATA_DIR, 'admin_broadcast_history.json')
  let history = []
  if (fs.existsSync(histFile)) {
    try { history = JSON.parse(fs.readFileSync(histFile, 'utf8')) } catch { history = [] }
  }
  const activeState = getAdminBroadcastStatus()

  res.render('admin/broadcast', {
    title: 'Broadcast Sesi Bot User',
    page: 'broadcast',
    connectedBots,
    history,
    activeState,
    config: Config.get()
  })
})

router.get('/api/broadcast/bots', (req, res) => {
  res.json({ ok: true, bots: getAdminConnectedBots() })
})

router.get('/api/broadcast/groups', async (req, res) => {
  const { sessionId } = req.query
  if (!sessionId) return res.status(400).json({ ok: false, message: 'Session ID bot wajib dipilih' })
  const result = await getAdminBotGroups(sessionId)
  res.json(result)
})

router.post('/api/broadcast/send', upload.single('media'), async (req, res) => {
  try {
    const {
      botSessionIds,
      targetMode,
      manualJids,
      selectedGroupJids,
      messageText,
      mediaType,
      delayMs,
      ptt
    } = req.body

    let parsedBotSessionIds = []
    if (botSessionIds) {
      if (typeof botSessionIds === 'string') {
        try { parsedBotSessionIds = JSON.parse(botSessionIds) }
        catch { parsedBotSessionIds = botSessionIds.split(',').map(s => s.trim()).filter(Boolean) }
      } else if (Array.isArray(botSessionIds)) {
        parsedBotSessionIds = botSessionIds
      }
    }

    let finalTargetJids = []

    if (targetMode === 'manual' && manualJids) {
      const lines = String(manualJids).split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)
      finalTargetJids = lines
    } else if (targetMode === 'groups' && selectedGroupJids) {
      let grps = []
      if (typeof selectedGroupJids === 'string') {
        try { grps = JSON.parse(selectedGroupJids) }
        catch { grps = selectedGroupJids.split(',').map(s => s.trim()).filter(Boolean) }
      } else if (Array.isArray(selectedGroupJids)) {
        grps = selectedGroupJids
      }
      finalTargetJids = grps
    } else if (targetMode === 'contacts') {
      const allContacts = ContactsDB.getAll() || []
      finalTargetJids = allContacts.map(c => c.phone || c.jid).filter(Boolean)
    }

    if (finalTargetJids.length === 0) {
      return res.status(400).json({ ok: false, message: 'Daftar nomor atau grup target tidak boleh kosong' })
    }

    let mediaBuffer = null
    let mediaUrl = req.body.mediaUrl ? req.body.mediaUrl.trim() : null
    let mediaFilename = ''
    let detectedMediaType = mediaType || 'none'

    if (req.file) {
      mediaBuffer = req.file.buffer
      mediaFilename = req.file.originalname
      const ext = path.extname(req.file.originalname) || '.dat'
      const safeName = `admin_bc_${Date.now()}_${uuidv4().slice(0, 8)}${ext}`
      const uploadDir = path.join(__dirname, '..', 'public', 'uploads', 'admin')
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true })
      }
      const savePath = path.join(uploadDir, safeName)
      fs.writeFileSync(savePath, req.file.buffer)
      mediaUrl = `/uploads/admin/${safeName}`

      try {
        const vyRes = await uploadToVyDrive(req.file.buffer, req.file.originalname, req.file.mimetype)
        if (vyRes.ok && vyRes.url) {
          mediaUrl = vyRes.url
        }
      } catch (vyErr) {
        console.warn('[Admin BC] VyDrive upload fallback to local:', vyErr.message)
      }

      const mime = (req.file.mimetype || '').toLowerCase()
      if (mime.startsWith('image/')) detectedMediaType = 'image'
      else if (mime.startsWith('audio/')) {
        detectedMediaType = (ptt === 'true' || ptt === true) ? 'voice' : 'audio'
      }
    } else if (mediaUrl) {
      if (detectedMediaType === 'none') {
        if (/\.(jpe?g|png|gif|webp)(\?.*)?$/i.test(mediaUrl)) {
          detectedMediaType = 'image'
        } else if (/\.(mp3|wav|ogg|m4a)(\?.*)?$/i.test(mediaUrl)) {
          detectedMediaType = (ptt === 'true' || ptt === true) ? 'voice' : 'audio'
        }
      }
    }

    const result = await startAdminBroadcast({
      botSessionIds: parsedBotSessionIds,
      targetJids: finalTargetJids,
      messageText: messageText || '',
      mediaType: detectedMediaType,
      mediaBuffer,
      mediaUrl,
      mediaFilename,
      delayMs: Number(delayMs) || 3000,
      ptt: ptt === 'true' || ptt === true
    })

    res.json(result)
  } catch (err) {
    console.error('[AdminBroadcast:Route]', err)
    res.status(500).json({ ok: false, message: err.message || 'Terjadi kesalahan sistem' })
  }
})

router.get('/api/broadcast/status', (req, res) => {
  const state = getAdminBroadcastStatus()
  res.json({ ok: true, state })
})

router.post('/api/broadcast/stop', (req, res) => {
  const result = stopAdminBroadcast()
  res.json(result)
})

router.get('/api/broadcast/history', (req, res) => {
  const histFile = path.join(DATA_DIR, 'admin_broadcast_history.json')
  let list = []
  if (fs.existsSync(histFile)) {
    try { list = JSON.parse(fs.readFileSync(histFile, 'utf8')) } catch { list = [] }
  }
  res.json({ ok: true, history: list })
})

router.delete('/api/broadcast/history/:id', (req, res) => {
  const { id } = req.params
  const histFile = path.join(DATA_DIR, 'admin_broadcast_history.json')
  if (fs.existsSync(histFile)) {
    try {
      let list = JSON.parse(fs.readFileSync(histFile, 'utf8'))
      list = list.filter(h => h.id !== id)
      fs.writeFileSync(histFile, JSON.stringify(list, null, 2))
    } catch {}
  }
  res.json({ ok: true, message: 'Riwayat broadcast berhasil dihapus' })
})

export default router
