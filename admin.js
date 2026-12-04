/**
 * Admin Panel Routes
 * All routes require isAdmin session flag
 */
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { Users, ContactsDB, Templates, BroadcastHistory, Blacklist, Scheduled, Config, AdsDB, PaymentsDB } from './database.js'
import { requireAdmin } from './middleware/auth.js'
import { forceDisconnectAllBots, disconnectBotById } from './bot/manager.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)
const DATA_DIR   = path.join(__dirname, 'data')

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

  const planCounts = { free: 0, basic: 0, lite: 0, pro: 0, business: 0, premium: 0 }
  let totalBots = 0, connectedBots = 0
  for (const u of users) {
    planCounts[u.plan || 'free'] = (planCounts[u.plan || 'free'] || 0) + 1
    for (const b of (u.bots || [])) {
      totalBots++
      if (b.status === 'connected') connectedBots++
    }
  }

  res.render('admin/dashboard', {
    title: 'Admin Dashboard',
    page: 'dashboard',
    stats: {
      users: users.length,
      totalBots,
      connectedBots,
      contacts: contacts.length,
      historyCount: history.length,
      scheduledPending: scheduled.filter(s => s.status === 'pending').length,
      templates: templates.length,
      blacklist: blacklist.length,
    },
    planCounts,
    recentUsers: [...users].sort((a,b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5),
    config: Config.get(),
  })
})

router.get('/users', (req, res) => {
  const users = Users.getAll().sort((a,b) => new Date(b.created_at) - new Date(a.created_at))
  res.render('admin/users', {
    title: 'Manajemen User',
    page: 'users',
    users,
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
  res.render('admin/config', {
    title: 'Konfigurasi Aplikasi',
    page: 'config',
    config: Config.get(),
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
// API — Users
// ─────────────────────────────────────────

/** GET all users as JSON */
router.get('/api/users', (req, res) => {
  const users = Users.getAll().map(u => ({
    ...u,
    password: undefined   // never expose hash
  }))
  res.json({ ok: true, users })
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
    fields.plan = plan
    if (plan_expires_at !== undefined) {
      fields.plan_expires_at = plan_expires_at ? new Date(plan_expires_at).toISOString() : null
    } else if (plan !== user.plan) {
      const planCfg      = Config.getPlan(plan)
      const durationDays = planCfg?.durationDays || 0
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

export default router
