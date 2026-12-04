/**
 * JSON file-based database
 * Bot sessions disimpan di dalam user.bots[] — tidak ada tabel terpisah
 * Schema user:
 * {
 *   id, username, email, password, plan, created_at,
 *   bots: [{ sessionId, phone, status, connectedAt }]
 * }
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { v4 as uuidv4 } from 'uuid'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_DIR    = path.join(__dirname, 'data')
const USERS_FILE  = path.join(DATA_DIR, 'users.json')
const CONFIG_FILE = path.join(__dirname, 'config.json')

// ---- Config ----
export const Config = {
  _read() {
    try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) } catch { return {} }
  },
  _write(data) {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2))
  },
  get() { return this._read() },
  getApp() { return this._read().app || {} },
  getPlans() { return this._read().plans || {} },
  getPlan(name) { return (this._read().plans || {})[name] || null },
  getAdmin() { return this._read().admin || {} },
  getSmtp()    { return this._read().smtp    || {} },
  getPayment() { return this._read().payment || {} },
  getNotify()  { return this._read().notify  || {} },
  update(path_arr, value) {
    const cfg = this._read()
    let obj = cfg
    for (let i = 0; i < path_arr.length - 1; i++) {
      if (!obj[path_arr[i]]) obj[path_arr[i]] = {}
      obj = obj[path_arr[i]]
    }
    obj[path_arr[path_arr.length - 1]] = value
    this._write(cfg)
    return cfg
  },
  updateApp(fields) {
    const cfg = this._read()
    cfg.app = { ...cfg.app, ...fields }
    this._write(cfg)
    return cfg
  },
  updatePlan(planKey, fields) {
    const cfg = this._read()
    if (!cfg.plans) cfg.plans = {}
    cfg.plans[planKey] = { ...cfg.plans[planKey], ...fields }
    this._write(cfg)
    return cfg
  },
  updateAdmin(fields) {
    const cfg = this._read()
    cfg.admin = { ...cfg.admin, ...fields }
    this._write(cfg)
    return cfg
  },
  getReferral() {
    const cfg = this._read()
    return cfg.referral || {
      enabled: true,
      minPlanToQualify: 'basic',
      allowedQualifyPlans: ['basic', 'lite', 'pro', 'business', 'premium'],
      rewardPlan: 'basic',
      rewardDays: 3,
      milestones: [
        { count: 1, rewardPlan: 'basic', rewardDays: 3, title: '1 Teman: Bonus Basic 3 Hari' },
        { count: 3, rewardPlan: 'lite', rewardDays: 7, title: '3 Teman: Bonus Lite 7 Hari' },
        { count: 5, rewardPlan: 'pro', rewardDays: 15, title: '5 Teman: Bonus PRO 15 Hari' },
        { count: 10, rewardPlan: 'pro', rewardDays: 30, title: '10 Teman: Bonus PRO 30 Hari' }
      ],
      blockSameIp: true,
      autoGrantReward: true
    }
  },
  updateReferral(fields) {
    const cfg = this._read()
    cfg.referral = { ...(cfg.referral || {}), ...fields }
    this._write(cfg)
    return cfg
  },
  updatePayment(fields) {
    const cfg = this._read()
    cfg.payment = { ...(cfg.payment || {}), ...fields }
    this._write(cfg)
    return cfg
  }
}


export function generateReferralCode(existingCodes = new Set()) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  let code = ''
  do {
    code = 'DQ'
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length))
    }
  } while (existingCodes.has(code))
  return code
}

// ---- Init ----
export function initDatabase() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]')

  // Pastikan semua file data lain ada
  const extraFiles = [
    path.join(DATA_DIR, 'contacts.json'),
    path.join(DATA_DIR, 'templates.json'),
    path.join(DATA_DIR, 'broadcast_history.json'),
    path.join(DATA_DIR, 'blacklist.json'),
    path.join(DATA_DIR, 'scheduled.json'),
    path.join(DATA_DIR, 'payments.json'),
    path.join(DATA_DIR, 'referrals.json'),
    path.join(DATA_DIR, 'autoreplies.json'),
  ]
  for (const f of extraFiles) {
    if (!fs.existsSync(f)) fs.writeFileSync(f, '[]')
  }

  // Init Banner Ads
  const ADS_FILE = path.join(DATA_DIR, 'ads.json')
  if (!fs.existsSync(ADS_FILE)) {
    fs.writeFileSync(ADS_FILE, JSON.stringify([
      {
        id: "ad-1",
        image: "https://g.top4top.io/p_3864os70y0.jpg",
        title: "Ikuti Saluran Resmi DanQuere di WhatsApp",
        description: "Dapatkan informasi terbaru, pembaruan fitur, dan promo eksklusif langsung di WhatsApp.",
        link: "https://whatsapp.com/channel/0029VbDr1TE1SWssPF1uHx40",
        buttonText: "Gabung Saluran",
        badge: "Resmi",
        active: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "ad-2",
        image: "https://d.top4top.io/p_38644pfhu0.jpg",
        title: "Platform Digital Marketing Terpercaya",
        description: "Solusi Digital Marketing Profesional untuk Bisnis Anda. Kami menyediakan layanan manajemen pemasaran digital yang aman.",
        link: "https://smm.danquere.cloud",
        buttonText: "Kunjungi SMM",
        badge: "Sponsored",
        active: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "ad-3",
        image: "https://files.catbox.moe/27qe9l.jpeg",
        title: "Verifikasi Akun Jadi Lebih Mudah",
        description: "Nikmati layanan nomor virtual dengan performa cepat, banyak pilihan platform, dan sistem realtime yang siap menemani kebutuhan harianmu.",
        link: "https://otp.vtech.biz.id",
        buttonText: "Beli Nomor Virtual",
        badge: "Rekomendasi",
        active: true,
        createdAt: new Date().toISOString()
      }
    ], null, 2))
  }

  // Migrasi: pastikan semua user punya field bots[], plan, avatar, dan field baru
  const users = _read()
  let dirty = false
  const existingCodes = new Set(users.map(u => u.referral_code).filter(Boolean))
  for (const u of users) {
    if (!u.referral_code) {
      u.referral_code = generateReferralCode(existingCodes)
      existingCodes.add(u.referral_code)
      dirty = true
    }
    if (u.referred_by === undefined)   { u.referred_by = null; dirty = true }
    if (u.registered_ip === undefined) { u.registered_ip = ''; dirty = true }
    if (u.last_ip === undefined)       { u.last_ip = ''; dirty = true }
    if (!Array.isArray(u.bots))            { u.bots = []; dirty = true }
    if (!u.plan)                            { u.plan = 'free'; dirty = true }
    if (u.avatar === undefined)             { u.avatar = null; dirty = true }
    if (u.phone === undefined)              { u.phone = ''; dirty = true }
    if (u.plan_expires_at === undefined)    { u.plan_expires_at = null; dirty = true }
    if (u.plan_reminder_sent === undefined) { u.plan_reminder_sent = false; dirty = true }
    if (!u.role)                            { u.role = u.isAdmin ? 'admin' : 'user'; dirty = true }
    if (u.isAdmin === undefined)            { u.isAdmin = (u.role === 'admin'); dirty = true }
    if (!u.daily_msgs)                      { u.daily_msgs = { date: '', count: 0 }; dirty = true }
    for (const b of u.bots) {
      if (!b.settings) {
        b.settings = {
          autoRead: false,
          autoReadSw: false,
          autoTyping: false,
          autoRecord: false,
          alwaysOnline: false,
          autoJoinGroup: false,
          autoJoinFilterMode: 'all',
          autoJoinOwnerNumber: '',
          autoJoinNotifyOwner: true,
          autoJoinReplySender: false
        }
        dirty = true
      }
    }
  }
  if (dirty) _write(users)
  // Bersihkan status 'running' yang tertinggal saat server crash/restart menjadi 'interrupted'
  try {
    const histFile = path.join(DATA_DIR, 'broadcast_history.json')
    if (fs.existsSync(histFile)) {
      const histories = JSON.parse(fs.readFileSync(histFile, 'utf8'))
      let hDirty = false
      for (const h of histories) {
        if (h.status === 'running') {
          h.status = 'interrupted'
          hDirty = true
        }
      }
      if (hDirty) fs.writeFileSync(histFile, JSON.stringify(histories, null, 2))
    }
  } catch {}

  console.log('[DB] Database initialized')
}

// ---- Internal helpers ----
function _read() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) } catch { return [] }
}

function _write(data) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(data, null, 2))
}

// ---- Users ----
export const Users = {

  getAll() { return _read() },

  findById(id) {
    return _read().find(u => u.id === id) || null
  },

  findByEmail(email) {
    if (!email) return null
    const target = String(email).trim().toLowerCase()
    return _read().find(u => (u.email || '').trim().toLowerCase() === target) || null
  },

  findByUsername(username) {
    return _read().find(u => u.username === username.trim()) || null
  },

  findByPhone(phone) {
    if (!phone) return null
    let clean = String(phone).replace(/[^0-9]/g, '')
    if (clean.startsWith('0')) clean = '62' + clean.slice(1)
    if (clean.startsWith('8')) clean = '62' + clean
    return _read().find(u => (u.phone && (u.phone === clean || u.phone === phone))) || null
  },

  findByEmailOrUsername(email, username) {
    const e = (email || '').trim().toLowerCase()
    const n = (username || '').trim()
    return _read().find(u => u.email === e || u.username === n) || null
  },

  findByReferralCode(code) {
    if (!code) return null
    const clean = String(code).trim().toUpperCase()
    return _read().find(u => u.referral_code && u.referral_code.toUpperCase() === clean) || null
  },

  findByEmailOrUsernameExcept(email, username, id) {
    const e = (email || '').trim().toLowerCase()
    const n = (username || '').trim()
    return _read().find(u => (u.email === e || u.username === n) && u.id !== id) || null
  },

  create({ username, email, phone, password, referred_by = null, registered_ip = '' }) {
    const users = _read()
    let cleanPhone = String(phone || '').replace(/[^0-9]/g, '')
    if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.slice(1)
    if (cleanPhone.startsWith('8')) cleanPhone = '62' + cleanPhone

    const existingCodes = new Set(users.map(u => u.referral_code).filter(Boolean))
    const referral_code = generateReferralCode(existingCodes)

    const user = {
      id: uuidv4(),
      username: username.trim(),
      email: email.trim().toLowerCase(),
      phone: cleanPhone,
      password,
      avatar: null,
      plan: 'free',
      bots: [],
      referral_code,
      referred_by,
      registered_ip,
      last_ip: registered_ip,
      created_at: new Date().toISOString()
    }
    users.push(user)
    _write(users)
    return user
  },

  delete(id) {
    const users = _read()
    const i = users.findIndex(u => u.id === id)
    if (i === -1) return false
    users.splice(i, 1)
    _write(users)
    return true
  },

  update(id, fields) {
    const users = _read()
    const i = users.findIndex(u => u.id === id)
    if (i === -1) return false
    // jangan overwrite bots[] kalau tidak ada di fields
    users[i] = { ...users[i], ...fields }
    _write(users)
    return true
  },

  updateAvatar(id, avatarUrl) {
    return this.update(id, { avatar: avatarUrl || null })
  },

  // ---- Bot management ----

  /** Tambah bot baru ke user.bots[], return sessionId */
  addBot(userId, { phone, sessionId }) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return false
    users[i].bots.push({
      sessionId,
      phone,
      status: 'connecting',
      connectedAt: null,
      settings: {
        autoRead: false,
        autoReadSw: false,
        autoTyping: false,
        autoRecord: false,
        alwaysOnline: false,
        autoJoinGroup: false,
        autoJoinFilterMode: 'all',
        autoJoinOwnerNumber: '',
        autoJoinNotifyOwner: true,
        autoJoinReplySender: false
      }
    })
    _write(users)
    return true
  },

  /** Update status (dan opsional connectedAt) sebuah bot berdasarkan sessionId */
  updateBotStatus(userId, sessionId, status, connectedAt = undefined) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return false
    const bi = users[i].bots.findIndex(b => b.sessionId === sessionId)
    if (bi === -1) return false
    users[i].bots[bi].status = status
    if (connectedAt !== undefined) users[i].bots[bi].connectedAt = connectedAt
    _write(users)
    return true
  },

  /** Update nomor phone sebuah bot berdasarkan sessionId */
  updateBotPhone(userId, sessionId, phone) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return false
    const bi = users[i].bots.findIndex(b => b.sessionId === sessionId)
    if (bi === -1) return false
    users[i].bots[bi].phone = phone
    _write(users)
    return true
  },

  /** Update settings sebuah bot berdasarkan sessionId */
  updateBotSettings(userId, sessionId, newSettings) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return null
    const bi = users[i].bots.findIndex(b => b.sessionId === sessionId)
    if (bi === -1) return null
    const current = users[i].bots[bi].settings || {
      autoRead: false,
      autoReadSw: false,
      autoTyping: false,
      autoRecord: false,
      alwaysOnline: false,
      autoJoinGroup: false,
      autoJoinFilterMode: 'all',
      autoJoinOwnerNumber: '',
      autoJoinNotifyOwner: true,
      autoJoinReplySender: false
    }
    users[i].bots[bi].settings = { ...current, ...newSettings }
    _write(users)
    return users[i].bots[bi].settings
  },

  /** Ambil bot tertentu milik user berdasarkan sessionId */
  getBotBySessionId(userId, sessionId) {
    const user = this.findById(userId)
    if (!user?.bots?.length) return null
    return user.bots.find(b => b.sessionId === sessionId) || null
  },

  /** Hapus bot dari user.bots[] */
  removeBot(userId, sessionId) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return false
    users[i].bots = users[i].bots.filter(b => b.sessionId !== sessionId)
    _write(users)
    return true
  },

  /** Ambil bot aktif (connected/connecting) milik user — untuk sekarang max 1 */
  getActiveBot(userId) {
    const user = this.findById(userId)
    if (!user?.bots?.length) return null
    return user.bots.find(b => b.status === 'connected' || b.status === 'connecting') || null
  },

  /** Ambil bot yang sedang di-stop (masih punya session file tapi dimatikan) */
  getStoppedBot(userId) {
    const user = this.findById(userId)
    if (!user?.bots?.length) return null
    return user.bots.find(b => b.status === 'stopped') || null
  },

  /** Ambil bot APAPUN yang masih punya session (connected/connecting/stopped) */
  getAnyLiveBot(userId) {
    const user = this.findById(userId)
    if (!user?.bots?.length) return null
    return user.bots.find(b => ['connected','connecting','stopped'].includes(b.status)) || null
  },

  /** Ambil SEMUA bot milik user (termasuk disconnected) */
  getAllBots(userId) {
    const user = this.findById(userId)
    return user?.bots || []
  },

  /** Hapus SEMUA bot milik user (untuk force-clear) */
  removeAllBots(userId) {
    const users = _read()
    const i = users.findIndex(u => u.id === userId)
    if (i === -1) return false
    users[i].bots = []
    _write(users)
    return true
  }
}

// ---- Contacts ----
const CONTACTS_FILE = path.join(DATA_DIR, 'contacts.json')

export const ContactsDB = {
  _read() { try { return JSON.parse(fs.readFileSync(CONTACTS_FILE, 'utf8')) } catch { return [] } },
  _write(d) { fs.writeFileSync(CONTACTS_FILE, JSON.stringify(d, null, 2)) },

  getByUserId(userId) { return this._read().filter(c => c.userId === userId) },

  upsertMany(userId, contacts) {
    const all = this._read()
    let added = 0, skipped = 0
    for (const c of contacts) {
      if (all.find(x => x.userId === userId && x.jid === c.jid)) { skipped++; continue }
      all.push({ id: uuidv4(), userId, ...c, savedAt: new Date().toISOString() })
      added++
    }
    this._write(all)
    return { added, skipped }
  },

  remove(userId, jid) {
    this._write(this._read().filter(c => !(c.userId === userId && c.jid === jid)))
  },

  clearByUserId(userId) {
    this._write(this._read().filter(c => c.userId !== userId))
  }
}

// ---- Templates ----
const TEMPLATES_FILE = path.join(DATA_DIR, 'templates.json')

export const Templates = {
  _read() { try { return JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf8')) } catch { return [] } },
  _write(d) { fs.writeFileSync(TEMPLATES_FILE, JSON.stringify(d, null, 2)) },

  getByUserId(userId) { return this._read().filter(t => t.userId === userId) },

  create(userId, data) {
    const all = this._read()
    const t = { id: uuidv4(), userId, ...data, createdAt: new Date().toISOString() }
    all.push(t); this._write(all); return t
  },

  remove(userId, id) {
    this._write(this._read().filter(t => !(t.userId === userId && t.id === id)))
  }
}

// ---- Blacklist ----
const BLACKLIST_FILE = path.join(DATA_DIR, 'blacklist.json')

export const Blacklist = {
  _read() { try { return JSON.parse(fs.readFileSync(BLACKLIST_FILE, 'utf8')) } catch { return [] } },
  _write(d) { fs.writeFileSync(BLACKLIST_FILE, JSON.stringify(d, null, 2)) },

  getByUserId(userId) { return this._read().filter(b => b.userId === userId) },

  isBlocked(userId, jid) {
    return this._read().some(b => b.userId === userId && b.jid === jid)
  },

  add(userId, { jid, name, type }) {
    const all = this._read()
    if (all.find(b => b.userId === userId && b.jid === jid)) return false
    all.push({ id: uuidv4(), userId, jid, name: name || jid, type: type || 'group', addedAt: new Date().toISOString() })
    this._write(all)
    return true
  },

  remove(userId, jid) {
    const prev = this._read()
    const next = prev.filter(b => !(b.userId === userId && b.jid === jid))
    if (next.length === prev.length) return false
    this._write(next)
    return true
  }
}

// ---- Scheduled Broadcasts ----
const SCHEDULED_FILE = path.join(DATA_DIR, 'scheduled.json')

export const Scheduled = {
  _read() { try { return JSON.parse(fs.readFileSync(SCHEDULED_FILE, 'utf8')) } catch { return [] } },
  _write(d) { fs.writeFileSync(SCHEDULED_FILE, JSON.stringify(d, null, 2)) },

  getByUserId(userId) { return this._read().filter(s => s.userId === userId) },
  getAll() { return this._read() },

  create(userId, data) {
    const all = this._read()
    const s = { id: uuidv4(), userId, ...data, status: 'pending', createdAt: new Date().toISOString() }
    all.push(s)
    this._write(all)
    return s
  },

  markDone(id) {
    const all = this._read()
    const i = all.findIndex(s => s.id === id)
    if (i === -1) return false
    all[i].status = 'done'; all[i].doneAt = new Date().toISOString()
    this._write(all)
    return true
  },

  remove(userId, id) {
    this._write(this._read().filter(s => !(s.userId === userId && s.id === id)))
  }
}

// ---- Broadcast History ----
const HISTORY_FILE = path.join(DATA_DIR, 'broadcast_history.json')

export const BroadcastHistory = {
  _read() { try { return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')) } catch { return [] } },
  _write(d) { fs.writeFileSync(HISTORY_FILE, JSON.stringify(d, null, 2)) },

  getByUserId(userId, limit = 30) {
    return this._read()
      .filter(h => h.userId === userId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit)
  },

  findById(userId, id) {
    return this._read().find(h => h.userId === userId && h.id === id) || null
  },

  add(userId, data) {
    const all = this._read()
    const h = { id: uuidv4(), userId, status: 'completed', sent: 0, failed: 0, total: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...data }
    all.push(h)
    // Prune: simpan maks 200 per user
    const ids = all.filter(x => x.userId === userId)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .slice(0, Math.max(0, all.filter(x => x.userId === userId).length - 200))
      .map(x => x.id)
    this._write(ids.length ? all.filter(x => !ids.includes(x.id)) : all)
    return h
  },

  update(userId, id, updates) {
    const all = this._read()
    const idx = all.findIndex(h => h.userId === userId && h.id === id)
    if (idx === -1) return null
    all[idx] = { ...all[idx], ...updates, updatedAt: new Date().toISOString() }
    this._write(all)
    return all[idx]
  },

  remove(userId, id) {
    const all = this._read()
    const filtered = all.filter(h => !(h.userId === userId && h.id === id))
    this._write(filtered)
    return true
  },

  clearByUserId(userId) {
    const all = this._read()
    const filtered = all.filter(h => h.userId !== userId)
    this._write(filtered)
    return true
  }
}

// ---- Banner Ads ----
const ADS_FILE = path.join(DATA_DIR, 'ads.json')

export const AdsDB = {
  _read() {
    try {
      if (!fs.existsSync(ADS_FILE)) return []
      return JSON.parse(fs.readFileSync(ADS_FILE, 'utf8'))
    } catch {
      return []
    }
  },
  _write(d) { fs.writeFileSync(ADS_FILE, JSON.stringify(d, null, 2)) },

  getAll() {
    return this._read().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  getActive() {
    return this._read().filter(a => a.active !== false)
  },

  getById(id) {
    return this._read().find(a => a.id === id) || null
  },

  create(data) {
    const all = this._read()
    const ad = {
      id: uuidv4(),
      image: data.image || '',
      title: data.title || '',
      description: data.description || '',
      link: data.link || '#',
      buttonText: data.buttonText || 'Buka Link',
      badge: data.badge || 'Sponsored',
      active: data.active !== undefined ? !!data.active : true,
      createdAt: new Date().toISOString()
    }
    all.push(ad)
    this._write(all)
    return ad
  },

  update(id, fields) {
    const all = this._read()
    const idx = all.findIndex(a => a.id === id)
    if (idx === -1) return null
    all[idx] = { ...all[idx], ...fields }
    this._write(all)
    return all[idx]
  },

  delete(id) {
    const all = this._read()
    const filtered = all.filter(a => a.id !== id)
    if (filtered.length === all.length) return false
    this._write(filtered)
    return true
  }
}

// ---- Payments / Transactions ----
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.json')

export const PaymentsDB = {
  _read() {
    try {
      if (!fs.existsSync(PAYMENTS_FILE)) return []
      return JSON.parse(fs.readFileSync(PAYMENTS_FILE, 'utf8'))
    } catch {
      return []
    }
  },
  _write(d) {
    fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(d, null, 2))
  },

  autoExpire() {
    const all = this._read()
    const now = Date.now()
    let changed = false
    for (const p of all) {
      if ((p.status || '').toLowerCase() === 'pending') {
        const createdMs = p.createdAt ? new Date(p.createdAt).getTime() : now
        const expMs = p.expiredAt ? new Date(p.expiredAt).getTime() : (createdMs + 30 * 60 * 1000)
        if (now > expMs) {
          p.status = 'expired'
          p.updatedAt = new Date().toISOString()
          changed = true
        }
      }
    }
    if (changed) {
      this._write(all)
    }
    return changed
  },

  getAll() {
    this.autoExpire()
    return this._read().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  getByUserId(userId, limit = 50) {
    this.autoExpire()
    return this._read()
      .filter(p => p.userId === userId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit)
  },

  findById(id) {
    return this._read().find(p => p.id === id) || null
  },

  findByDepositId(depositId) {
    return this._read().find(p => p.depositId === depositId || p.unique_code === depositId) || null
  },

  create(data) {
    const all = this._read()
    const p = {
      id: uuidv4(),
      invoiceNumber: `INV-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 900 + 100)}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
      paidAt: null,
      ...data
    }
    all.push(p)
    this._write(all)
    return p
  },

  update(id, fields) {
    const all = this._read()
    const idx = all.findIndex(p => p.id === id)
    if (idx === -1) return null
    all[idx] = { ...all[idx], ...fields, updatedAt: new Date().toISOString() }
    this._write(all)
    return all[idx]
  },

  updateByDepositId(depositId, fields) {
    const all = this._read()
    const idx = all.findIndex(p => p.depositId === depositId || p.unique_code === depositId)
    if (idx === -1) return null
    all[idx] = { ...all[idx], ...fields, updatedAt: new Date().toISOString() }
    this._write(all)
    return all[idx]
  },

  delete(id) {
    const all = this._read()
    const filtered = all.filter(p => p.id !== id)
    if (filtered.length === all.length) return false
    this._write(filtered)
    return true
  },

  clearByUserId(userId) {
    const all = this._read()
    const filtered = all.filter(p => p.userId !== userId)
    this._write(filtered)
    return true
  }
}


// ---- Referrals / Afiliasi ----
const REFERRALS_FILE = path.join(DATA_DIR, 'referrals.json')

export const ReferralsDB = {
  _read() {
    try {
      if (!fs.existsSync(REFERRALS_FILE)) return []
      return JSON.parse(fs.readFileSync(REFERRALS_FILE, 'utf8'))
    } catch {
      return []
    }
  },
  _write(data) {
    fs.writeFileSync(REFERRALS_FILE, JSON.stringify(data, null, 2))
  },

  getAll() {
    return this._read().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  findById(id) {
    return this._read().find(r => r.id === id) || null
  },

  findByRefereeId(refereeId) {
    return this._read().find(r => r.refereeId === refereeId) || null
  },

  getByReferrerId(referrerId) {
    return this._read()
      .filter(r => r.referrerId === referrerId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  create({
    code,
    referrerId,
    referrerUsername,
    refereeId,
    refereeUsername,
    refereeEmail,
    refereePhone,
    referrerIp = '',
    refereeIp = '',
    isPotentialFraud = false,
    fraudReason = null
  }) {
    const all = this._read()
    if (all.some(r => r.refereeId === refereeId)) {
      return null
    }

    const item = {
      id: uuidv4(),
      code: String(code || '').toUpperCase(),
      referrerId,
      referrerUsername: referrerUsername || 'User',
      refereeId,
      refereeUsername: refereeUsername || 'User',
      refereeEmail: refereeEmail || '',
      refereePhone: refereePhone || '',
      referrerIp: referrerIp || '',
      refereeIp: refereeIp || '',
      isPotentialFraud: Boolean(isPotentialFraud),
      fraudReason: fraudReason || null,
      status: 'pending', // 'pending' | 'qualified' | 'rewarded' | 'rejected'
      refereePlan: 'free',
      rewardGranted: false,
      rewardPlan: null,
      rewardDays: 0,
      createdAt: new Date().toISOString(),
      qualifiedAt: null,
      rewardedAt: null,
      adminNotes: null
    }

    all.push(item)
    this._write(all)
    return item
  },

  update(id, fields) {
    const all = this._read()
    const idx = all.findIndex(r => r.id === id)
    if (idx === -1) return null
    all[idx] = { ...all[idx], ...fields, updatedAt: new Date().toISOString() }
    this._write(all)
    return all[idx]
  },

  delete(id) {
    const all = this._read()
    const filtered = all.filter(r => r.id !== id)
    if (filtered.length === all.length) return false
    this._write(filtered)
    return true
  },

  getStats(referrerId) {
    const userReferrals = this.getByReferrerId(referrerId)
    const total = userReferrals.length
    const pending = userReferrals.filter(r => r.status === 'pending').length
    const qualified = userReferrals.filter(r => r.status === 'qualified' || r.status === 'rewarded').length
    const rewarded = userReferrals.filter(r => r.rewardGranted).length
    const totalBonusDays = userReferrals.reduce((sum, r) => sum + (Number(r.rewardDays) || 0), 0)

    return { total, pending, qualified, rewarded, totalBonusDays, referrals: userReferrals }
  },

  getAllStats() {
    const all = this.getAll()
    const total = all.length
    const pending = all.filter(r => r.status === 'pending').length
    const qualified = all.filter(r => r.status === 'qualified' || r.status === 'rewarded').length
    const rewarded = all.filter(r => r.rewardGranted).length
    const fraudCount = all.filter(r => r.isPotentialFraud).length

    const map = {}
    for (const r of all) {
      if (!map[r.referrerId]) {
        map[r.referrerId] = {
          userId: r.referrerId,
          username: r.referrerUsername,
          total: 0,
          qualified: 0,
          pending: 0,
          rewarded: 0
        }
      }
      map[r.referrerId].total++
      if (r.status === 'qualified' || r.status === 'rewarded') map[r.referrerId].qualified++
      if (r.status === 'pending') map[r.referrerId].pending++
      if (r.rewardGranted) map[r.referrerId].rewarded++
    }
    const topReferrers = Object.values(map).sort((a, b) => b.qualified - a.qualified || b.total - a.total).slice(0, 10)

    return { total, pending, qualified, rewarded, fraudCount, topReferrers }
  },

  grantReward(referralId, force = false) {
    const referral = this.findById(referralId)
    if (!referral) return { ok: false, msg: 'Referral tidak ditemukan' }
    if (referral.rewardGranted && !force) return { ok: false, msg: 'Reward sudah pernah diberikan' }

    const referrer = Users.findById(referral.referrerId)
    if (!referrer) return { ok: false, msg: 'Akun referrer tidak ditemukan' }

    const refCfg = Config.getReferral()
    const referrerReferrals = this.getByReferrerId(referral.referrerId)
    const qualifiedCount = referrerReferrals.filter(r => r.status === 'qualified' || r.status === 'rewarded' || r.id === referralId).length

    let rewardPlan = refCfg.rewardPlan || 'basic'
    let rewardDays = refCfg.rewardDays || 3

    if (Array.isArray(refCfg.milestones) && refCfg.milestones.length > 0) {
      const sortedMilestones = [...refCfg.milestones].sort((a, b) => b.count - a.count)
      const matched = sortedMilestones.find(m => qualifiedCount >= m.count)
      if (matched) {
        rewardPlan = matched.rewardPlan || rewardPlan
        rewardDays = matched.rewardDays || rewardDays
      }
    }

    const planRanks = { free: 0, basic: 1, lite: 2, pro: 3, business: 4, premium: 5 }
    const currentPlan = referrer.plan || 'free'
    const currentRank = planRanks[currentPlan] || 0
    const rewardRank = planRanks[rewardPlan] || 1

    const now = Date.now()
    const currentExpiresMs = (referrer.plan_expires_at && new Date(referrer.plan_expires_at).getTime() > now)
      ? new Date(referrer.plan_expires_at).getTime()
      : now

    let newPlan = currentPlan
    let newExpiresAt = null

    if (currentPlan === 'free' || currentRank < rewardRank) {
      newPlan = rewardPlan
      newExpiresAt = new Date(now + rewardDays * 24 * 60 * 60 * 1000).toISOString()
    } else {
      newPlan = currentPlan
      newExpiresAt = new Date(currentExpiresMs + rewardDays * 24 * 60 * 60 * 1000).toISOString()
    }

    Users.update(referrer.id, {
      plan: newPlan,
      plan_expires_at: newExpiresAt,
      plan_reminder_sent: false
    })

    this.update(referralId, {
      status: 'rewarded',
      rewardGranted: true,
      rewardPlan,
      rewardDays,
      rewardedAt: new Date().toISOString()
    })

    console.log('[Referral:Reward] Sukses berikan reward ke ' + referrer.username + ': Plan ' + newPlan + ' (+' + rewardDays + ' hari)')
    return { ok: true, rewardPlan, rewardDays, newPlan, newExpiresAt }
  },

  processRefereeUpgrade(refereeUserId, newPlan) {
    if (!newPlan || newPlan === 'free') return null

    const refCfg = Config.getReferral()
    if (!refCfg.enabled) {
      return null
    }

    const referral = this.findByRefereeId(refereeUserId)
    if (!referral) return null
    if (referral.status !== 'pending') {
      this.update(referral.id, { refereePlan: newPlan })
      return null
    }

    const allowedPlans = refCfg.allowedQualifyPlans || ['basic', 'lite', 'pro', 'business', 'premium']
    if (!allowedPlans.includes(newPlan)) {
      this.update(referral.id, { refereePlan: newPlan })
      return null
    }

    const now = new Date().toISOString()

    if (referral.isPotentialFraud && refCfg.blockSameIp) {
      console.warn('[Referral:FraudHold] Referee ' + refereeUserId + ' upgraded but referral ' + referral.id + ' has potential fraud flag.')
      this.update(referral.id, {
        refereePlan: newPlan,
        status: 'pending',
        adminNotes: 'Tertahan otomatis: Kesamaan IP dengan pengundang.'
      })
      return { ok: true, held: true, reason: 'held_for_fraud_review' }
    }

    this.update(referral.id, {
      refereePlan: newPlan,
      status: 'qualified',
      qualifiedAt: now
    })

    console.log('[Referral:Qualified] Referral ' + referral.id + ' qualified! Referee ' + referral.refereeUsername + ' upgraded to ' + newPlan)

    if (refCfg.autoGrantReward !== false) {
      return this.grantReward(referral.id)
    }

    return { ok: true, qualified: true }
  }
}

// ---- AutoReply Rules DB ----
const AUTOREPLY_FILE = path.join(DATA_DIR, 'autoreplies.json')

function _readAutoReplies() {
  try { return JSON.parse(fs.readFileSync(AUTOREPLY_FILE, 'utf8')) } catch { return [] }
}
function _writeAutoReplies(data) {
  fs.writeFileSync(AUTOREPLY_FILE, JSON.stringify(data, null, 2))
}

export const AutoReplyDB = {
  getAll() { return _readAutoReplies() },
  getByUserId(userId) {
    return _readAutoReplies().filter(r => r.userId === userId)
  },
  findById(userId, id) {
    return _readAutoReplies().find(r => r.userId === userId && r.id === id) || null
  },
  add(userId, rule) {
    const all = _readAutoReplies()
    const entry = {
      id: uuidv4(),
      userId,
      keyword: String(rule.keyword || '').trim(),
      matchType: ['exact', 'startsWith', 'contains'].includes(rule.matchType) ? rule.matchType : 'contains',
      scope: ['private', 'group', 'all'].includes(rule.scope) ? rule.scope : 'private',
      response: String(rule.response || '').trim(),
      cooldownSec: Math.min(3600, Math.max(15, parseInt(rule.cooldownSec, 10) || 60)),
      enabled: rule.enabled !== false,
      hitCount: 0,
      createdAt: new Date().toISOString()
    }
    all.unshift(entry)
    _writeAutoReplies(all)
    return entry
  },
  update(userId, id, fields) {
    const all = _readAutoReplies()
    const idx = all.findIndex(r => r.userId === userId && r.id === id)
    if (idx === -1) return null
    const updated = { ...all[idx] }
    if (fields.keyword !== undefined) updated.keyword = String(fields.keyword).trim()
    if (fields.matchType !== undefined && ['exact', 'startsWith', 'contains'].includes(fields.matchType)) updated.matchType = fields.matchType
    if (fields.scope !== undefined && ['private', 'group', 'all'].includes(fields.scope)) updated.scope = fields.scope
    if (fields.response !== undefined) updated.response = String(fields.response).trim()
    if (fields.cooldownSec !== undefined) updated.cooldownSec = Math.min(3600, Math.max(15, parseInt(fields.cooldownSec, 10) || 60))
    if (fields.enabled !== undefined) updated.enabled = Boolean(fields.enabled)
    updated.updatedAt = new Date().toISOString()
    all[idx] = updated
    _writeAutoReplies(all)
    return updated
  },
  incrementHit(userId, id) {
    const all = _readAutoReplies()
    const idx = all.findIndex(r => r.userId === userId && r.id === id)
    if (idx === -1) return
    all[idx].hitCount = (all[idx].hitCount || 0) + 1
    all[idx].lastHitAt = new Date().toISOString()
    _writeAutoReplies(all)
  },
  remove(userId, id) {
    const all = _readAutoReplies()
    const next = all.filter(r => !(r.userId === userId && r.id === id))
    if (next.length === all.length) return false
    _writeAutoReplies(next)
    return true
  }
}
