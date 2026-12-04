/**
 * WhatsApp Session Manager
 *
 * Setiap sesi disimpan di: /DanquereSesi/<SESSION_ID>/
 * Session ID dibuat random (UUID) saat user menghubungkan nomor baru.
 * Runtime map: sessionId -> { sock, status, pairingCode, phone, userId }
 *
 * Fix pairing code:
 *   requestPairingCode() butuh WebSocket SUDAH open + noise handshake selesai.
 *   Sinyal bahwa WS siap = connection.update({ qr }) fires (pair-device IQ dari server).
 *   Kita tunggu event itu dulu, baru panggil requestPairingCode().
 */

import {
  makeWASocket,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  generateWAMessageContent,
  generateWAMessageFromContent,
  generateMessageID,
  proto,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import path from 'path'
import fs from 'fs'
import https from 'https'
import http from 'http'
import crypto from 'crypto'
import QRCode from 'qrcode'
import { fileURLToPath } from 'url'
import { v4 as uuidv4 } from 'uuid'
import { Users, BroadcastHistory, ContactsDB, AutoReplyDB } from '../database.js'
import { emitBotStatus, emitBroadcastProgress, emitAutoBCStatus } from '../socket.js'
import handler from './handler.js'
import {
  checkFeature,
  getDailyQuota,
  incrementDailyCount,
  needsWatermark,
  applyWatermark,
  getUserPlanConfig,
  getDailyHidetagQuota,
  incrementDailyHidetagCount,
  getDailyStoryQuota,
  incrementDailyStoryCount,
  getDailyWaCheckQuota,
  incrementDailyWaCheckCount,
  getAutoReplyLimit,
  getDailyChannelJoinQuota,
  incrementDailyChannelJoinCount
} from '../lib/plan.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)

const SESSIONS_ROOT = path.join(__dirname, '..', 'DanquereSesi')

// sessionId -> { sock, status, pairingCode, phone, userId, isPairing }
const runtime = new Map()

// Cache versi Baileys — tidak perlu fetch tiap koneksi
let _cachedVersion = null
let _versionExpiry = 0
async function getBaileysVersion() {
  if (_cachedVersion && Date.now() < _versionExpiry) return _cachedVersion
  const { version } = await fetchLatestBaileysVersion()
  _cachedVersion = version
  _versionExpiry = Date.now() + 6 * 60 * 60 * 1000 // cache 6 jam
  return version
}

// ---- Helpers ----

function sessionDir(sessionId) {
  return path.join(SESSIONS_ROOT, sessionId)
}

function makeSocket(state, version) {
  return makeWASocket({
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
    },
    version,
    syncFullHistory: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    markOnlineOnConnect: false,
    keepAliveIntervalMs: 10_000,   // kirim ping tiap 10s agar WS tidak idle-timeout
    connectTimeoutMs: 60_000,
    generateHighQualityLinkPreview: false,
  })
}

// ---- Public API ----

export function getSession(userId) {
  const bot = Users.getActiveBot(userId) || Users.getStoppedBot(userId)
  if (!bot) return null
  return runtime.get(bot.sessionId) || null
}

export function getStatus(userId) {
  const sess = getSession(userId)
  if (sess) return sess.status
  const bot = Users.getAnyLiveBot(userId)
  if (bot) return bot.status
  return 'disconnected'
}

/**
 * Hubungkan nomor WhatsApp baru.
 *
 * Baileys v7: requestPairingCode() menangani kesiapan WS secara internal,
 * tidak perlu menunggu event 'qr' terlebih dahulu.
 * Ini jauh lebih cepat (~2-3 detik vs 15-30 detik).
 */
export async function connectUser(userId, phoneNumber, connectionMethod = 'pairing') {
  let cleanPhone = (phoneNumber || '').replace(/\D/g, '')
  if (cleanPhone.startsWith('0')) {
    cleanPhone = '62' + cleanPhone.slice(1)
  } else if (!cleanPhone.startsWith('62') && cleanPhone.startsWith('8')) {
    cleanPhone = '62' + cleanPhone
  }
  phoneNumber = cleanPhone

  const existing = getSession(userId)
  if (existing?.status === 'connected')  return { ok: false, message: 'Bot sudah terhubung' }
  if (existing?.status === 'connecting') return { ok: false, message: 'Sedang dalam proses koneksi, silakan tunggu atau cek kode/QR' }

  const sessionId = uuidv4()
  const dir       = sessionDir(sessionId)
  fs.mkdirSync(dir, { recursive: true })

  const { state, saveCreds } = await useMultiFileAuthState(dir)
  const version              = await getBaileysVersion()
  const sock                 = makeSocket(state, version)

  const entry = {
    sock,
    status: 'connecting',
    method: connectionMethod,
    pairingCode: null,
    qr: null,
    phone: phoneNumber,
    userId,
    isPairing: true
  }
  runtime.set(sessionId, entry)
  Users.addBot(userId, { phone: phoneNumber, sessionId, method: connectionMethod })

  // Wajib pasang listener creds.update & lifecycle
  sock.ev.on('creds.update', saveCreds)
  _attachLifecycle(sock, entry, sessionId, userId, phoneNumber, dir)

  if (sock.authState.creds.registered) {
    return { ok: true, method: connectionMethod, pairingCode: null, qr: null, sessionId }
  }

  // ── Mode QR Code ──────────────────────────────────────────────────────────
  if (connectionMethod === 'qr') {
    // Tunggu sampai QR pertama siap (maks 8 detik)
    let firstQr = null
    try {
      firstQr = await new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(entry.qr || null), 8000)
        const checkInterval = setInterval(() => {
          if (entry.qr) {
            clearTimeout(timeout)
            clearInterval(checkInterval)
            resolve(entry.qr)
          }
        }, 300)
      })
    } catch {}

    return {
      ok: true,
      method: 'qr',
      qr: firstQr || entry.qr || null,
      sessionId
    }
  }

  // ── Mode Pairing Code: Tunggu WS open + noise handshake selesai ───────────
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WS open timeout')), 20000)
      if (sock.ws.isOpen) {
        clearTimeout(timeout)
        resolve()
        return
      }
      const onOpen  = () => { clearTimeout(timeout); resolve() }
      const onClose = () => { clearTimeout(timeout); reject(new Error('WS closed')) }
      sock.ws.once('open', onOpen)
      sock.ws.once('close', onClose)
    })
    // Delay untuk noise handshake (Noise XX protokol WA ~500-1200ms)
    await new Promise(r => setTimeout(r, 1200))

    const raw = await sock.requestPairingCode(phoneNumber)
    entry.pairingCode = raw?.match(/.{1,4}/g)?.join('-') || raw
    emitBotStatus(userId, { status: 'connecting', method: 'pairing', phone: phoneNumber, sessionId, pairingCode: entry.pairingCode })
    console.log(`[Manager] Pairing code for ${phoneNumber}: ${entry.pairingCode}`)
  } catch (err) {
    console.error('[Manager] requestPairingCode failed:', err.message)
    _destroySession(sessionId, userId, dir, sock)
    return { ok: false, message: 'Gagal mendapatkan pairing code. Pastikan internet stabil lalu coba lagi.' }
  }

  return { ok: true, method: 'pairing', pairingCode: entry.pairingCode, sessionId }
}

/** Putuskan koneksi bot user (logout — hapus session WA) */
export async function disconnectUser(userId) {
  const bot = Users.getActiveBot(userId)
  if (!bot) return

  const entry = runtime.get(bot.sessionId)
  if (entry) entry.isStopped = true
  if (entry?.sock) {
    try { await entry.sock.logout() } catch {}
    try { entry.sock.end?.() }       catch {}
  }
  runtime.delete(bot.sessionId)
  Users.updateBotStatus(userId, bot.sessionId, 'disconnected')
  emitBotStatus(userId, { status: 'disconnected', phone: bot.phone, sessionId: bot.sessionId })
}

/**
 * Stop bot — tutup socket TANPA logout.
 * Session file tetap ada, bisa di-start lagi tanpa pairing code.
 */
export async function stopBot(userId) {
  const bot = Users.getActiveBot(userId)
  if (!bot) return { ok: false, message: 'Tidak ada bot yang aktif' }

  const entry = runtime.get(bot.sessionId)
  if (entry) {
    entry.isStopped = true   // flag agar lifecycle tidak auto-reconnect
    try { entry.sock?.end?.() } catch {}
  }
  runtime.delete(bot.sessionId)
  Users.updateBotStatus(userId, bot.sessionId, 'stopped')
  emitBotStatus(userId, { status: 'stopped', phone: bot.phone, sessionId: bot.sessionId })
  console.log(`[Manager] ${bot.sessionId.slice(0, 8)}... stopped by user`)
  return { ok: true }
}

/**
 * Start bot dari session yang sudah distop — resume tanpa pairing code.
 */
export async function startBot(userId) {
  // Cari bot yang distop atau disconnected tapi masih punya session file
  const bot = Users.getStoppedBot(userId) || (() => {
    // fallback: disconnected tapi file masih ada
    const allBots = Users.getAllBots(userId)
    return allBots.find(b => {
      if (b.status !== 'disconnected') return false
      const dir = sessionDir(b.sessionId)
      try {
        const raw = fs.readFileSync(path.join(dir, 'creds.json'), 'utf8')
        return JSON.parse(raw)?.registered === true
      } catch { return false }
    }) || null
  })()

  if (!bot) return { ok: false, message: 'Tidak ada session yang bisa dilanjutkan' }

  const dir = sessionDir(bot.sessionId)
  if (!fs.existsSync(dir)) {
    Users.updateBotStatus(userId, bot.sessionId, 'disconnected')
    return { ok: false, message: 'File session tidak ditemukan, hubungkan ulang' }
  }

  // Pastikan tidak ada socket lama yang masih jalan
  const old = runtime.get(bot.sessionId)
  if (old) { try { old.sock?.end?.() } catch {}; runtime.delete(bot.sessionId) }

  Users.updateBotStatus(userId, bot.sessionId, 'connecting')
  emitBotStatus(userId, { status: 'connecting', phone: bot.phone, sessionId: bot.sessionId })
  _resume(userId, bot.sessionId, bot.phone, dir).catch(() => {})
  console.log(`[Manager] ${bot.sessionId.slice(0, 8)}... starting...`)
  return { ok: true }
}

/** Restart bot — stop lalu start ulang dari session yang sama */
export async function restartBot(userId) {
  // Cari bot apapun (connected/connecting/stopped)
  const bot = Users.getAnyLiveBot(userId)
  if (!bot) return { ok: false, message: 'Tidak ada session yang bisa di-restart' }

  const entry = runtime.get(bot.sessionId)
  if (entry) {
    entry.isStopped = true
    try { entry.sock?.end?.() } catch {}
  }
  runtime.delete(bot.sessionId)

  const dir = sessionDir(bot.sessionId)
  if (!fs.existsSync(dir)) {
    Users.updateBotStatus(userId, bot.sessionId, 'disconnected')
    return { ok: false, message: 'File session tidak ditemukan' }
  }

  Users.updateBotStatus(userId, bot.sessionId, 'connecting')
  emitBotStatus(userId, { status: 'connecting', phone: bot.phone, sessionId: bot.sessionId })
  await new Promise(r => setTimeout(r, 1000))
  _resume(userId, bot.sessionId, bot.phone, dir).catch(() => {})
  console.log(`[Manager] ${bot.sessionId.slice(0, 8)}... restarting...`)
  return { ok: true }
}

/** Resume semua sesi 'connected' saat server start; hapus sesi 'connecting' tanpa kredensial */
export async function resumeAllSessions() {
  const users = Users.getAll()
  let count   = 0

  for (const user of users) {
    if (!Array.isArray(user.bots)) continue

    // Jika plan expired → stop semua sesi, jangan resume
    const planCfg = getUserPlanConfig(user)
    if (planCfg._expired) {
      const hasActive = user.bots.some(b => ['connected','connecting','stopped'].includes(b.status))
      if (hasActive) {
        await forceDisconnectAllBots(user.id).catch(() => {})
        console.log(`[Manager] User ${user.id} plan expired — sesi tidak di-resume`)
      }
      continue
    }

    for (const bot of user.bots) {
      const dir = sessionDir(bot.sessionId)

      if (bot.status === 'connected') {
        if (!fs.existsSync(dir)) {
          Users.updateBotStatus(user.id, bot.sessionId, 'disconnected')
          continue
        }
        _resume(user.id, bot.sessionId, bot.phone, dir).catch(() => {})
        count++

      } else if (bot.status === 'connecting') {
        // Sesi pairing yang tergantung (server restart saat pairing).
        // Cek registered di creds.json — kalau false/tidak ada, berarti pairing belum selesai
        let registered = false
        try {
          const credsRaw = fs.readFileSync(path.join(dir, 'creds.json'), 'utf8')
          registered = JSON.parse(credsRaw)?.registered === true
        } catch {}
        if (!registered) {
          Users.removeBot(user.id, bot.sessionId)
          try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
          console.log(`[Manager] Cleaned up stale pairing session ${bot.sessionId.slice(0, 8)}...`)
        }
      }
    }
  }

  if (count > 0) console.log(`[Manager] Resuming ${count} session(s)...`)
}

/**
 * Ambil semua bot milik user beserta status runtime-nya
 * (untuk halaman /connect multi-bot)
 */
export function getAllBotsStatus(userId) {
  const user = Users.findById(userId)
  if (!user?.bots) return []
  return user.bots
    .filter(b => b.status !== 'disconnected')
    .map(bot => {
      const entry = runtime.get(bot.sessionId)
      return {
        ...bot,
        settings: bot.settings || {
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
        },
        status:      entry ? entry.status : bot.status,
        method:      entry?.method || bot.method || 'pairing',
        pairingCode: entry?.pairingCode || null,
        qr:          entry?.qr || null,
      }
    })
}

/** Update settings bot berdasarkan sessionId */
export async function updateBotSettingsById(userId, sessionId, newSettings) {
  if (newSettings?.autoJoinChannel === true) {
    const user = Users.findById(userId)
    const fc = checkFeature(user, 'channel_join')
    if (!fc.ok) return { ok: false, message: fc.message }
  }
  const updated = Users.updateBotSettings(userId, sessionId, newSettings)
  if (!updated) return { ok: false, message: 'Bot tidak ditemukan' }

  const entry = runtime.get(sessionId)
  if (entry?.sock && entry.status === 'connected') {
    if (newSettings.alwaysOnline !== undefined) {
      try {
        await entry.sock.sendPresenceUpdate(newSettings.alwaysOnline ? 'available' : 'unavailable')
      } catch (err) {}
    }
  }
  return { ok: true, settings: updated }
}

/** Stop bot tertentu berdasarkan sessionId */
export async function stopBotById(userId, sessionId) {
  const user = Users.findById(userId)
  const bot  = user?.bots?.find(b => b.sessionId === sessionId)
  if (!bot) return { ok: false, message: 'Bot tidak ditemukan' }

  const entry = runtime.get(sessionId)
  if (entry) { entry.isStopped = true; try { entry.sock?.end?.() } catch {} }
  runtime.delete(sessionId)
  Users.updateBotStatus(userId, sessionId, 'stopped')
  emitBotStatus(userId, { status: 'stopped', phone: bot.phone, sessionId })
  console.log(`[Manager] ${sessionId.slice(0,8)}... stopped (by-id)`)
  return { ok: true }
}

/** Start (resume) bot tertentu berdasarkan sessionId */
export async function startBotById(userId, sessionId) {
  const user = Users.findById(userId)
  const bot  = user?.bots?.find(b => b.sessionId === sessionId)
  if (!bot) return { ok: false, message: 'Bot tidak ditemukan' }
  if (!['stopped','disconnected'].includes(bot.status))
    return { ok: false, message: 'Bot tidak dalam kondisi stopped' }

  const dir = sessionDir(sessionId)
  if (!fs.existsSync(dir)) {
    Users.updateBotStatus(userId, sessionId, 'disconnected')
    return { ok: false, message: 'File session tidak ditemukan, hubungkan ulang' }
  }

  const old = runtime.get(sessionId)
  if (old) { try { old.sock?.end?.() } catch {}; runtime.delete(sessionId) }

  Users.updateBotStatus(userId, sessionId, 'connecting')
  emitBotStatus(userId, { status: 'connecting', phone: bot.phone, sessionId })
  _resume(userId, sessionId, bot.phone, dir).catch(() => {})
  console.log(`[Manager] ${sessionId.slice(0,8)}... starting (by-id)`)
  return { ok: true }
}

/** Restart bot tertentu berdasarkan sessionId */
export async function restartBotById(userId, sessionId) {
  const user = Users.findById(userId)
  const bot  = user?.bots?.find(b => b.sessionId === sessionId)
  if (!bot) return { ok: false, message: 'Bot tidak ditemukan' }

  const entry = runtime.get(sessionId)
  if (entry) { entry.isStopped = true; try { entry.sock?.end?.() } catch {} }
  runtime.delete(sessionId)

  const dir = sessionDir(sessionId)
  if (!fs.existsSync(dir)) {
    Users.updateBotStatus(userId, sessionId, 'disconnected')
    return { ok: false, message: 'File session tidak ditemukan' }
  }

  Users.updateBotStatus(userId, sessionId, 'connecting')
  emitBotStatus(userId, { status: 'connecting', phone: bot.phone, sessionId })
  await new Promise(r => setTimeout(r, 800))
  _resume(userId, sessionId, bot.phone, dir).catch(() => {})
  console.log(`[Manager] ${sessionId.slice(0,8)}... restarting (by-id)`)
  return { ok: true }
}

/** Putuskan (logout) bot tertentu berdasarkan sessionId */
export async function disconnectBotById(userId, sessionId) {
  const user = Users.findById(userId)
  const bot  = user?.bots?.find(b => b.sessionId === sessionId)

  const entry = runtime.get(sessionId)
  if (entry) {
    entry.isStopped = true
    try { await entry.sock?.logout() } catch {}
    try { entry.sock?.end?.() }       catch {}
  }
  runtime.delete(sessionId)
  Users.removeBot(userId, sessionId)
  const dir = sessionDir(sessionId)
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
  emitBotStatus(userId, { status: 'disconnected', phone: bot?.phone, sessionId })
  console.log(`[Manager] ${sessionId.slice(0,8)}... disconnected (by-id)`)
  return { ok: true }
}

/**
 * Paksa stop + hapus SEMUA sesi user (dipanggil saat plan expired).
 * Berbeda dengan clearSession: tidak perlu ada bot di DB, cukup sweep runtime.
 */
export async function forceDisconnectAllBots(userId) {
  const allBots    = Users.getAllBots(userId)
  const rtSessions = [...runtime.entries()]
    .filter(([, e]) => e.userId === userId)
    .map(([sid]) => sid)
  const sessionIds = new Set([...allBots.map(b => b.sessionId), ...rtSessions])

  for (const sessionId of sessionIds) {
    const entry = runtime.get(sessionId)
    // Ambil phone sebelum dihapus dari runtime/DB
    const phone = entry?.phone || allBots.find(b => b.sessionId === sessionId)?.phone
    if (entry) { entry.isStopped = true; try { entry.sock?.end?.() } catch {} }
    runtime.delete(sessionId)
    try { fs.rmSync(sessionDir(sessionId), { recursive: true, force: true }) } catch {}
    // Emit ke frontend agar UI langsung update (tidak perlu tunggu close event)
    emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
  }
  Users.removeAllBots(userId)
  console.log(`[PlanExpiry] Semua sesi user ${userId} dihapus paksa (${sessionIds.size} sesi)`)
}

/** Hapus paksa sesi aktif (termasuk yang stuck 'connecting') */
export async function clearSession(userId) {
  // Ambil semua bot user (termasuk disconnected) dari DB
  const allBots = Users.getAllBots(userId)

  // Juga cek runtime untuk sesi yang mungkin ada di memory tapi tidak di DB
  const runtimeSessions = [...runtime.entries()]
    .filter(([, entry]) => entry.userId === userId)
    .map(([sessionId]) => sessionId)

  // Gabungkan sessionId dari DB dan runtime
  const sessionIds = new Set([
    ...allBots.map(b => b.sessionId),
    ...runtimeSessions
  ])

  if (sessionIds.size === 0) {
    // Tidak ada di DB/runtime — cek folder orphaned di DanquereSesi
    // (tidak bisa tahu milik user siapa, jadi skip)
    return { ok: false, message: 'Tidak ada session yang bisa dihapus' }
  }

  // Hapus semua session yang ditemukan
  for (const sessionId of sessionIds) {
    const entry = runtime.get(sessionId)
    if (entry?.sock) {
      try { entry.sock.end?.() } catch {}
    }
    runtime.delete(sessionId)
    const dir = sessionDir(sessionId)
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
    console.log(`[Manager] Session ${sessionId.slice(0, 8)}... force-cleared by user`)
  }

  // Hapus semua bot dari DB sekaligus
  Users.removeAllBots(userId)

  return { ok: true }
}

/**
 * Auto-clean sesi WhatsApp yang mati/terputus lebih dari maxInactiveDays (default 7 hari)
 * dan seluruh folder orphaned (yatim) di DanquereSesi yang tidak terdaftar di users.json.
 */
export async function cleanDeadAndOrphanedSessions({ maxInactiveDays = 7 } = {}) {
  let orphanedDeleted = 0
  let inactiveDeleted = 0
  const maxAgeMs = maxInactiveDays * 24 * 60 * 60 * 1000
  const now = Date.now()

  try {
    const users = Users.getAll()
    const registeredBots = new Map()
    for (const u of users) {
      if (Array.isArray(u.bots)) {
        for (const b of u.bots) {
          if (b.sessionId) {
            registeredBots.set(b.sessionId, { userId: u.id, bot: b })
          }
        }
      }
    }

    if (fs.existsSync(SESSIONS_ROOT)) {
      const entries = fs.readdirSync(SESSIONS_ROOT)
      for (const sessionId of entries) {
        const dir = path.join(SESSIONS_ROOT, sessionId)
        let isDir = false
        try {
          isDir = fs.statSync(dir).isDirectory()
        } catch { continue }
        if (!isDir) continue

        // 1. Orphaned check: folder ada tapi tidak ada di database users
        if (!registeredBots.has(sessionId)) {
          const entry = runtime.get(sessionId)
          if (entry?.sock) {
            try { entry.sock.end?.() } catch {}
          }
          runtime.delete(sessionId)
          try {
            fs.rmSync(dir, { recursive: true, force: true })
            orphanedDeleted++
            console.log(`[AutoClear] Sesi Yatim (Orphaned) dibersihkan: ${sessionId}`)
          } catch (e) {
            console.error(`[AutoClear] Gagal hapus folder orphaned ${sessionId}:`, e.message)
          }
          continue
        }

        // 2. Inactive > 7 days check
        const { userId, bot } = registeredBots.get(sessionId)
        if (bot.status !== 'connected') {
          let mtimeMs = 0
          try {
            const stats = fs.statSync(dir)
            mtimeMs = stats.mtimeMs
          } catch {}

          if (mtimeMs > 0 && (now - mtimeMs > maxAgeMs)) {
            const entry = runtime.get(sessionId)
            if (entry?.sock) {
              try { entry.sock.end?.() } catch {}
            }
            runtime.delete(sessionId)
            try {
              fs.rmSync(dir, { recursive: true, force: true })
              Users.removeBot(userId, sessionId)
              inactiveDeleted++
              console.log(`[AutoClear] Sesi terputus > ${maxInactiveDays} hari dihapus: ${sessionId} (User: ${userId})`)
            } catch (e) {
              console.error(`[AutoClear] Gagal hapus sesi inactive ${sessionId}:`, e.message)
            }
          }
        }
      }
    }

    return {
      ok: true,
      orphanedDeleted,
      inactiveDeleted,
      totalDeleted: orphanedDeleted + inactiveDeleted
    }
  } catch (err) {
    console.error('[AutoClear] Error cleaning sessions:', err)
    return { ok: false, message: err.message }
  }
}

// ---- Internal ----

/** Hapus session dari runtime, DB, dan folder */
function _destroySession(sessionId, userId, dir, sock) {
  try { sock?.end?.() } catch {}
  runtime.delete(sessionId)
  Users.removeBot(userId, sessionId)
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
}

// Recent joined invite codes cache to avoid join loops (15 minutes TTL per code)
const _recentJoinedCodes = new Set()
// Anti-flood cooldown per session for auto join (min 12s between joins)
const _lastAutoJoinAt = new Map()
// Auto-reply anti-spam cooldown per session:sender:rule
const _autoReplyCooldowns = new Map()

/** Deteksi apakah teks memakai SpinText {a|b} atau variabel {{nama}} */
export function hasSpinOrVars(text) {
  if (!text || typeof text !== 'string') return false
  return /\{[^{}|]+\|[^{}]+\}/.test(text) || /\{\{(nama|grup|tanggal|jam|kode)\}\}/i.test(text)
}

/** Resolve SpinText {a|b|c} + variabel dinamis {{nama}}, {{grup}}, {{tanggal}}, {{jam}}, {{kode}} */
export function resolveSpinText(text, ctx = {}) {
  if (!text || typeof text !== 'string') return ''
  let out = text
  // Resolve innermost {a|b|c} up to 10 passes safely
  for (let pass = 0; pass < 10; pass++) {
    const next = out.replace(/\{([^{}]+)\}/g, (full, inner) => {
      if (!inner.includes('|')) return full
      const opts = inner.split('|')
      return opts[Math.floor(Math.random() * opts.length)]
    })
    if (next === out) break
    out = next
  }

  const now = new Date()
  const tanggal = now.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })
  const jam = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  const kode = crypto.randomBytes(2).toString('hex').toUpperCase()

  out = out
    .replace(/\{\{nama\}\}/gi, ctx.nama || 'Kak')
    .replace(/\{\{grup\}\}/gi, ctx.grup || '')
    .replace(/\{\{tanggal\}\}/gi, tanggal)
    .replace(/\{\{jam\}\}/gi, jam)
    .replace(/\{\{kode\}\}/gi, kode)

  return out
}

/** Ekstrak seluruh invite code Saluran/Channel WhatsApp dari teks */
export function extractAllChannelCodes(text) {
  if (!text || typeof text !== 'string') return []
  const regex = /(?:https?:\/\/)?(?:www\.)?(?:whatsapp\.com|wa\.me)\/channel\/([0-9A-Za-z_-]{15,40})/gi
  const codes = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (match[1] && !codes.includes(match[1])) {
      codes.push(match[1])
    }
  }
  return codes
}

function _extractMsgText(msg) {
  const raw = msg?.message || {}
  return (
    raw.conversation ||
    raw.extendedTextMessage?.text ||
    raw.imageMessage?.caption ||
    raw.videoMessage?.caption ||
    raw.documentMessage?.caption ||
    raw.buttonsResponseMessage?.selectedDisplayText ||
    raw.buttonsResponseMessage?.selectedButtonId ||
    raw.listResponseMessage?.title ||
    ''
  ).trim()
}

/** Ekstrak seluruh invite code WhatsApp dari string teks */
export function extractAllInviteCodes(text) {
  if (!text || typeof text !== 'string') return []
  const regex = /(?:https?:\/\/)?(?:www\.)?chat\.whatsapp\.com\/(?:invite\/)?([0-9A-Za-z]{20,26})/gi
  const codes = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (match[1] && !codes.includes(match[1])) {
      codes.push(match[1])
    }
  }
  return codes
}

/** Ekstrak invite code pertama dari URL atau teks */
export function extractInviteCode(text) {
  const codes = extractAllInviteCodes(text)
  return codes[0] || null
}

/** Proses Auto Join Group jika ada link grup terdeteksi di pesan masuk */
async function _handleAutoJoinGroup(sock, userId, sessionId, bot, settings, msg) {
  if (!settings.autoJoinGroup) return
  if (msg.key.fromMe) return

  const jid = msg.key.remoteJid
  if (jid === 'status@broadcast') return
  const isGroup = jid.endsWith('@g.us')

  // Filter mode: 'all' | 'private_only' | 'group_only'
  const filterMode = settings.autoJoinFilterMode || 'all'
  if (filterMode === 'private_only' && isGroup) return
  if (filterMode === 'group_only' && !isGroup) return

  // Ekstrak teks dari berbagai tipe pesan
  const raw = msg.message
  const text =
    raw.conversation ||
    raw.extendedTextMessage?.text ||
    raw.imageMessage?.caption ||
    raw.videoMessage?.caption ||
    raw.documentMessage?.caption ||
    raw.buttonsResponseMessage?.selectedButtonId ||
    ''

  const nativeInviteCode =
    raw.extendedTextMessage?.contextInfo?.quotedMessage?.groupInviteMessage?.inviteCode ||
    raw.groupInviteMessage?.inviteCode

  const inviteCodes = extractAllInviteCodes(text)
  if (nativeInviteCode && !inviteCodes.includes(nativeInviteCode)) {
    inviteCodes.push(nativeInviteCode)
  }

  if (!inviteCodes.length) return

  const senderJid = isGroup ? (msg.key.participant || jid) : jid
  const senderPhone = senderJid ? senderJid.replace(/@.*$/, '').replace(/:\d+$/, '') : ''
  const senderName = msg.pushName || senderPhone || 'Pengguna'

  // Ambil metadata grup sumber jika pesan berasal dari grup
  let sourceGroupName = ''
  if (isGroup) {
    try {
      const gMeta = await sock.groupMetadata(jid).catch(() => null)
      sourceGroupName = gMeta?.subject || jid
    } catch {}
  }

  for (const code of inviteCodes) {
    const cacheKey = `${sessionId}:grp:${code}`
    if (_recentJoinedCodes.has(cacheKey)) continue

    // Anti-spam / anti-banned join rate limit (min 12 detik antar auto-join)
    const lastAt = _lastAutoJoinAt.get(sessionId) || 0
    const elapsed = Date.now() - lastAt
    if (elapsed < 12000) {
      await new Promise(r => setTimeout(r, 12000 - elapsed))
    }
    _lastAutoJoinAt.set(sessionId, Date.now())

    _recentJoinedCodes.add(cacheKey)
    setTimeout(() => _recentJoinedCodes.delete(cacheKey), 15 * 60 * 1000)

    console.log(`[AutoJoin] 🔗 Link terdeteksi: ${code} dari ${senderName} (${isGroup ? `Grup: ${sourceGroupName}` : 'Chat Pribadi'})`)

    let inviteInfo = null
    try {
      inviteInfo = await sock.groupGetInviteInfo(code)
    } catch (infoErr) {
      console.warn(`[AutoJoin] Gagal ambil metadata invite ${code}:`, infoErr.message)
    }

    const groupSubject = inviteInfo?.subject || 'Grup WhatsApp'
    const groupSize = inviteInfo?.size || inviteInfo?.participants?.length || '?'

    // Target Owner untuk Notifikasi
    const ownerNum = (settings.autoJoinOwnerNumber || '').replace(/[^0-9]/g, '') || bot?.phone || ''
    const ownerJid = ownerNum ? (ownerNum.includes('@') ? ownerNum : `${ownerNum}@s.whatsapp.net`) : null
    const shouldNotify = settings.autoJoinNotifyOwner !== false

    try {
      const joinedJid = await sock.groupAcceptInvite(code)
      console.log(`[AutoJoin] ✅ Berhasil bergabung ke grup: "${groupSubject}" (${joinedJid || inviteInfo?.id || code})`)

      // Invalidate cache grup agar grup baru langsung muncul
      clearGroupsCache(sessionId)

      // Notifikasi ke Owner WhatsApp
      if (shouldNotify && ownerJid) {
        const formattedDate = new Date().toLocaleString('id-ID', {
          timeZone: 'Asia/Jakarta',
          dateStyle: 'full',
          timeStyle: 'medium'
        })

        let notifMsg = `🔔 *[NOTIFIKASI AUTO JOIN GRUP]*\n`
        notifMsg += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`
        notifMsg += `✅ *Bot telah berhasil bergabung ke grup baru!*\n\n`
        notifMsg += `📌 *Nama Grup:* ${groupSubject}\n`
        notifMsg += `🆔 *ID Grup:* \`${joinedJid || inviteInfo?.id || 'N/A'}\`\n`
        notifMsg += `👥 *Jumlah Anggota:* ${groupSize} orang\n`
        notifMsg += `👤 *Pengirim Link:* ${senderName} (+${senderPhone})\n`
        notifMsg += `💬 *Sumber Chat:* ${isGroup ? `Grup *${sourceGroupName || jid}*` : 'Chat Pribadi (Japri)'}\n`
        notifMsg += `🔗 *Link Invite:* https://chat.whatsapp.com/${code}\n`
        notifMsg += `⏰ *Waktu:* ${formattedDate}\n`
        notifMsg += `━━━━━━━━━━━━━━━━━━━━━━━━━━`

        try {
          await sock.sendMessage(ownerJid, { text: notifMsg })
        } catch (nErr) {
          console.error('[AutoJoin] Gagal kirim notif ke Owner:', nErr.message)
        }
      }

      // Balas konfirmasi ke chat pengirim jika diaktifkan
      if (settings.autoJoinReplySender) {
        try {
          await sock.sendMessage(jid, { text: `✅ *Bot berhasil bergabung ke grup:* "${groupSubject}"` }, { quoted: msg })
        } catch {}
      }

    } catch (joinErr) {
      const errMsg = joinErr.message || String(joinErr)
      const isAlready = errMsg.includes('409') || errMsg.toLowerCase().includes('already')

      if (isAlready) {
        console.log(`[AutoJoin] Bot sudah berada di dalam grup: "${groupSubject}" (${code})`)
        continue
      }

      console.error(`[AutoJoin] ❌ Gagal bergabung ke link https://chat.whatsapp.com/${code}:`, errMsg)

      if (shouldNotify && ownerJid) {
        let failNotif = `⚠️ *[GAGAL AUTO JOIN GRUP]*\n`
        failNotif += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`
        failNotif += `Bot mendeteksi link grup dari *${senderName}* (+${senderPhone}), tetapi gagal bergabung:\n\n`
        failNotif += `📌 *Nama Grup:* ${groupSubject}\n`
        failNotif += `🔗 *Link:* https://chat.whatsapp.com/${code}\n`
        failNotif += `💬 *Sumber:* ${isGroup ? `Grup *${sourceGroupName || jid}*` : 'Chat Pribadi'}\n`
        failNotif += `❌ *Penyebab:* ${errMsg || 'Link tidak valid / kedaluwarsa / butuh persetujuan admin'}\n`
        failNotif += `━━━━━━━━━━━━━━━━━━━━━━━━━━`

        try {
          await sock.sendMessage(ownerJid, { text: failNotif })
        } catch {}
      }
    }
  }
}

/** Proses Auto Join Saluran (Channel) WhatsApp saat link channel terdeteksi */
async function _handleAutoJoinChannel(sock, userId, sessionId, bot, settings, msg) {
  if (!settings.autoJoinChannel) return
  if (msg.key.fromMe) return

  const jid = msg.key.remoteJid
  if (!jid || jid === 'status@broadcast') return
  const isGroup = jid.endsWith('@g.us')

  const filterMode = settings.autoJoinChannelFilterMode || 'all'
  if (filterMode === 'private_only' && isGroup) return
  if (filterMode === 'group_only' && !isGroup) return

  const text = _extractMsgText(msg)
  const channelCodes = extractAllChannelCodes(text)
  if (!channelCodes.length) return

  const user = Users.findById(userId)
  if (!user) return

  const ownerNum = (settings.autoJoinOwnerNumber || '').replace(/[^0-9]/g, '') || bot?.phone || ''
  const ownerJid = ownerNum ? (ownerNum.includes('@') ? ownerNum : `${ownerNum}@s.whatsapp.net`) : null
  const shouldNotify = settings.autoJoinNotifyOwner !== false

  for (const code of channelCodes) {
    const cacheKey = `${sessionId}:ch:${code}`
    if (_recentJoinedCodes.has(cacheKey)) continue

    // Cek kuota plan Auto Join Saluran
    const chQuota = getDailyChannelJoinQuota(Users.findById(userId))
    if (!chQuota.ok) {
      console.log(`[AutoJoinChannel] Skipped ${code} for user ${userId}: ${chQuota.message}`)
      break
    }

    // Anti-spam / anti-banned delay 12 detik antar auto-join
    const lastAt = _lastAutoJoinAt.get(sessionId) || 0
    const elapsed = Date.now() - lastAt
    if (elapsed < 12000) {
      await new Promise(r => setTimeout(r, 12000 - elapsed))
    }
    _lastAutoJoinAt.set(sessionId, Date.now())

    _recentJoinedCodes.add(cacheKey)
    setTimeout(() => _recentJoinedCodes.delete(cacheKey), 30 * 60 * 1000)

    try {
      const meta = await sock.newsletterMetadata('invite', code)
      if (!meta || !meta.id) continue
      await sock.newsletterFollow(meta.id)
      incrementDailyChannelJoinCount(userId, 1)
      console.log(`[AutoJoinChannel] ✅ Berhasil follow saluran: "${meta.name || meta.id}" (${code})`)

      if (shouldNotify && ownerJid) {
        const notifMsg =
          `📢 *[AUTO JOIN SALURAN WA]*\n` +
          `✅ Berhasil mengikuti saluran baru!\n\n` +
          `📌 *Nama:* ${meta.name || 'Saluran WhatsApp'}\n` +
          `🆔 *ID:* \`${meta.id}\`\n` +
          `👥 *Pengikut:* ${meta.subscribers || '-'}\n` +
          `🔗 *Link:* https://whatsapp.com/channel/${code}`
        await sock.sendMessage(ownerJid, { text: notifMsg }).catch(() => {})
      }
    } catch (chErr) {
      console.warn(`[AutoJoinChannel] Gagal follow saluran ${code}:`, chErr.message)
    }
  }
}

/** Proses Auto-Reply Keyword 24/7 dengan proteksi anti-spam cooldown & plan gating */
async function _handleAutoReply(sock, userId, sessionId, msg) {
  if (msg.key.fromMe) return
  const jid = msg.key.remoteJid
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return

  const text = _extractMsgText(msg)
  if (!text) return

  const user = Users.findById(userId)
  if (!user) return
  const arCheck = checkFeature(user, 'autoreply')
  if (!arCheck.ok) return

  const limit = getAutoReplyLimit(user)
  if (limit === 0) return

  const allRules = AutoReplyDB.getByUserId(userId).filter(r => r.enabled)
  if (!allRules.length) return
  const activeRules = limit === -1 ? allRules : allRules.slice(0, limit)

  const isGroup = jid.endsWith('@g.us')
  const lower = text.toLowerCase()
  const senderJid = isGroup ? (msg.key.participant || jid) : jid
  const senderPhone = (senderJid || '').replace(/@.*$/, '').replace(/:\d+$/, '')
  const senderName = msg.pushName || senderPhone || 'Kak'

  for (const rule of activeRules) {
    if (rule.scope === 'private' && isGroup) continue
    if (rule.scope === 'group' && !isGroup) continue

    const kw = (rule.keyword || '').toLowerCase().trim()
    if (!kw) continue

    let matched = false
    if (rule.matchType === 'exact') matched = lower === kw
    else if (rule.matchType === 'startsWith') matched = lower.startsWith(kw)
    else matched = lower.includes(kw)

    if (!matched) continue

    // Anti-spam cooldown per sender + rule (minimal 15 detik)
    const cdKey = `${sessionId}:${senderJid}:${rule.id}`
    const cdMs = Math.max(15, parseInt(rule.cooldownSec, 10) || 60) * 1000
    const lastSent = _autoReplyCooldowns.get(cdKey) || 0
    if (Date.now() - lastSent < cdMs) return

    _autoReplyCooldowns.set(cdKey, Date.now())
    if (_autoReplyCooldowns.size > 5000) {
      const cutoff = Date.now() - 3600000
      for (const [k, ts] of _autoReplyCooldowns) {
        if (ts < cutoff) _autoReplyCooldowns.delete(k)
      }
    }

    try {
      // Simulasi mengetik alami sebelum membalas
      await sock.sendPresenceUpdate('composing', jid).catch(() => {})
      await new Promise(r => setTimeout(r, 900 + Math.floor(Math.random() * 700)))
      await sock.sendPresenceUpdate('paused', jid).catch(() => {})

      const canSpin = checkFeature(user, 'spintext').ok
      const replyText = canSpin
        ? resolveSpinText(rule.response, { nama: senderName })
        : rule.response

      await sock.sendMessage(jid, { text: replyText }, { quoted: msg })
      AutoReplyDB.incrementHit(userId, rule.id)
    } catch (arErr) {
      console.warn(`[AutoReply] Gagal membalas ke ${jid}:`, arErr.message)
    }
    break // hanya eksekusi 1 aturan pertama yang cocok per pesan
  }
}

/** Proses fitur otomatis bot (autoread, autotyping, autorecord, read status, auto join group/channel, auto-reply) */
async function _processBotFeatures(sock, userId, sessionId, m) {
  const msg = m.messages[0]
  if (!msg?.message) return

  const jid = msg.key.remoteJid
  const isFromMe = !!msg.key.fromMe

  const bot = Users.getBotBySessionId(userId, sessionId)
  const settings = bot?.settings || {}

  // Auto Join Group
  if (settings.autoJoinGroup && !isFromMe) {
    try {
      await _handleAutoJoinGroup(sock, userId, sessionId, bot, settings, msg)
    } catch (ajErr) {
      console.error('[AutoJoin] Error running auto join:', ajErr.message)
    }
  }

  // Auto Join Saluran / Channel WA
  if (settings.autoJoinChannel && !isFromMe) {
    try {
      await _handleAutoJoinChannel(sock, userId, sessionId, bot, settings, msg)
    } catch (chErr) {
      console.error('[AutoJoinChannel] Error running auto join channel:', chErr.message)
    }
  }

  // Auto-Reply Keyword 24/7
  if (!isFromMe && jid !== 'status@broadcast') {
    try {
      await _handleAutoReply(sock, userId, sessionId, msg)
    } catch (arErr) {
      console.error('[AutoReply] Error:', arErr.message)
    }
  }

  // Auto Read SW / Story WhatsApp
  if (settings.autoReadSw && jid === 'status@broadcast' && !isFromMe) {
    try { await sock.readMessages([msg.key]) } catch {}
  }

  // Auto Read Chat biasa
  if (settings.autoRead && jid !== 'status@broadcast' && !isFromMe) {
    try { await sock.readMessages([msg.key]) } catch {}
  }

  // Auto Typing & Auto Recording
  if (!isFromMe && jid !== 'status@broadcast') {
    if (settings.autoTyping) {
      try { await sock.sendPresenceUpdate('composing', jid) } catch {}
    } else if (settings.autoRecord) {
      try { await sock.sendPresenceUpdate('recording', jid) } catch {}
    }
  }
}

/** Pasang event handler lifecycle (open/close) ke socket */
function _attachLifecycle(sock, entry, sessionId, userId, phone, dir) {
  sock.ev.on('connection.update', async (update) => {
    const { qr, connection, lastDisconnect } = update

    if (qr && entry.status === 'connecting') {
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 8 })
        entry.qr = qrDataUrl
        entry.qrRaw = qr
        emitBotStatus(userId, {
          status: 'connecting',
          method: entry.method || 'pairing',
          qr: qrDataUrl,
          phone: entry.phone || phone,
          sessionId,
          pairingCode: entry.pairingCode
        })
        console.log(`[Manager] QR Code generated & emitted for session ${sessionId.slice(0, 8)}...`)
      } catch (qrErr) {
        console.error('[Manager] QR generation error:', qrErr.message)
      }
    }

    if (connection === 'open') {
      const botPhone = sock.user?.id ? sock.user.id.replace(/@.*$/, '').replace(/:\d+$/, '') : (entry.phone || phone)
      entry.status      = 'connected'
      entry.pairingCode = null
      entry.qr          = null
      entry.isPairing   = false
      entry.phone       = botPhone

      Users.updateBotPhone(userId, sessionId, botPhone)
      Users.updateBotStatus(userId, sessionId, 'connected', new Date().toISOString())
      emitBotStatus(userId, { status: 'connected', phone: botPhone, sessionId })
      console.log(`[Manager] ${sessionId.slice(0, 8)}... connected (+${botPhone})`)

      const bot = Users.getBotBySessionId(userId, sessionId)
      if (bot?.settings?.alwaysOnline) {
        try { sock.sendPresenceUpdate('available') } catch {}
      }

    } else if (connection === 'close') {
      const code   = lastDisconnect?.error?.output?.statusCode
      const logout = code === DisconnectReason.loggedOut

      if (entry.isStopped) {
        console.log(`[Manager] ${sessionId.slice(0, 8)}... socket closed (stopped by user)`)
        emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
        return
      }

      entry.status = 'disconnected'
      Users.updateBotStatus(userId, sessionId, 'disconnected')

      if (logout) {
        runtime.delete(sessionId)
        Users.removeBot(userId, sessionId)
        emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
        console.log(`[Manager] ${sessionId.slice(0, 8)}... logged out`)
      } else if (code === DisconnectReason.restartRequired) {
        console.log(`[Manager] ${sessionId.slice(0, 8)}... restartRequired (515), reconnecting now...`)
        entry.isPairing = false
        emitBotStatus(userId, { status: 'connecting', phone, sessionId })
        setTimeout(() => _resume(userId, sessionId, phone, dir).catch(() => {}), 1000)
      } else if (entry.isPairing) {
        if (code === DisconnectReason.timedOut || code == 408 || code == 515 || code == 428) {
          console.log(`[Manager] ${sessionId.slice(0, 8)}... pairing socket cycle (code ${code}), reconnecting...`)
          setTimeout(() => _resume(userId, sessionId, phone, dir).catch(() => {}), 1000)
        } else {
          emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
          console.log(`[Manager] ${sessionId.slice(0, 8)}... pairing dropped (code ${code}), not retrying`)
        }
      } else {
        emitBotStatus(userId, { status: 'connecting', phone, sessionId })
        console.log(`[Manager] ${sessionId.slice(0, 8)}... closed (code ${code}), retry 5s`)
        setTimeout(() => _resume(userId, sessionId, phone, dir).catch(() => {}), 5000)
      }
    }
  })

  sock.ev.on('messages.upsert', async (m) => {
    await _processBotFeatures(sock, userId, sessionId, m)
    if (!m.messages[0]?.message || m.messages[0]?.key.fromMe) return
    await handler(sock, m)
  })
}

// ── Reconnect sesi yang sudah punya kredensial ────────────────────────────────
/** Reconnect sesi yang sudah punya kredensial */
async function _resume(userId, sessionId, phone, dir) {
  if (!fs.existsSync(dir)) return

  // Cek plan expired sebelum reconnect — cegah auto-reconnect setelah forceDisconnect
  const user = Users.findById(userId)
  if (user) {
    const planCfg = getUserPlanConfig(user)
    if (planCfg._expired) {
      console.log(`[Manager] ${sessionId.slice(0, 8)}... reconnect dibatalkan (plan expired)`)
      await forceDisconnectAllBots(userId).catch(() => {})
      return
    }
  }

  const { state, saveCreds } = await useMultiFileAuthState(dir)
  const { version }          = await fetchLatestBaileysVersion()
  const sock                 = makeSocket(state, version)

  const entry = { sock, status: 'connecting', pairingCode: null, phone, userId, isStopped: false }
  runtime.set(sessionId, entry)

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update

    if (connection === 'open') {
      const botPhone = sock.user?.id ? sock.user.id.replace(/@.*$/, '').replace(/:\d+$/, '') : phone
      entry.status = 'connected'
      entry.phone  = botPhone
      Users.updateBotPhone(userId, sessionId, botPhone)
      Users.updateBotStatus(userId, sessionId, 'connected', new Date().toISOString())
      emitBotStatus(userId, { status: 'connected', phone: botPhone, sessionId })
      console.log(`[Manager] ${sessionId.slice(0, 8)}... reconnected (+${botPhone})`)

      const bot = Users.getBotBySessionId(userId, sessionId)
      if (bot?.settings?.alwaysOnline) {
        try { sock.sendPresenceUpdate('available') } catch {}
      }

    } else if (connection === 'close') {
      const code   = lastDisconnect?.error?.output?.statusCode
      const logout = code === DisconnectReason.loggedOut

      if (entry.isStopped) {
        console.log(`[Manager] ${sessionId.slice(0, 8)}... socket closed (stopped by user)`)
        emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
        return
      }

      entry.status = 'disconnected'
      Users.updateBotStatus(userId, sessionId, 'disconnected')

      if (logout) {
        runtime.delete(sessionId)
        Users.removeBot(userId, sessionId)
        emitBotStatus(userId, { status: 'disconnected', phone, sessionId })
      } else {
        emitBotStatus(userId, { status: 'connecting', phone, sessionId })
        setTimeout(() => _resume(userId, sessionId, phone, dir).catch(() => {}), 5000)
      }
    }
  })

  sock.ev.on('messages.upsert', async (m) => {
    await _processBotFeatures(sock, userId, sessionId, m)
    if (!m.messages[0]?.message || m.messages[0]?.key.fromMe) return
    await handler(sock, m)
  })
}

// ── GROUP FEATURES ────────────────────────────────────────────────────────────

const _groupsCache      = new Map()   // sessionId -> { data, expiry }
const GROUPS_TTL        = 5 * 60 * 1000
const _activeBroadcasts = new Map()   // userId -> state

/** Invalidate cache grup saat bot reconnect */
export function clearGroupsCache(sessionId) {
  _groupsCache.delete(sessionId)
}

/**
 * Helper: deteksi apakah bot adalah admin di suatu grup.
 * Mendukung format JID @s.whatsapp.net dan @lid (WhatsApp Privacy ID).
 * @param {object[]} participants - Array participant dari groupMetadata/groupFetchAllParticipating
 * @param {string}   botJidFull  - sock.user?.id  (contoh: "628xxx:15@s.whatsapp.net")
 * @param {string}   botPhone    - Nomor HP bot tanpa kode negara-prefix (contoh: "628xxx")
 * @returns {{ member: object|undefined, isAdmin: boolean }}
 */
function detectBotAdmin(participants, botJidFull, botPhone) {
  // Normalisasi JID bot: hapus device-suffix (:15) → "628xxx@s.whatsapp.net"
  const botJidNorm = botJidFull.replace(/:.*@/, '@')
  // Phone-only prefix, misal "628xxx"
  const botPhoneNum = botPhone
    ? String(botPhone).replace(/\D/g, '')
    : botJidFull.replace(/@.*$/, '').replace(/:\d+$/, '')

  let member

  // 1) Cocokkan via field `id` (format umum @s.whatsapp.net, bisa juga @lid)
  member = participants.find(p => {
    const pNorm = (p.id || '').replace(/:.*@/, '@')
    return pNorm === botJidNorm
  })

  // 2) Jika gagal, coba cocokkan via field `jid` (Baileys v9+: phone_number || jid)
  if (!member) {
    member = participants.find(p => {
      const pJidNorm = (p.jid || '').replace(/:.*@/, '@')
      return pJidNorm === botJidNorm
    })
  }

  // 3) Jika masih gagal (grup mode @lid), cocokkan via nomor HP saja
  if (!member && botPhoneNum) {
    member = participants.find(p => {
      // id bisa "@lid" — coba ambil phone dari field jid atau phoneNumber
      const pPhone = (p.phoneNumber || p.jid || '')
        .replace(/@.*$/, '')
        .replace(/:\d+$/, '')
        .replace(/\D/g, '')
      if (pPhone && pPhone === botPhoneNum) return true
      // Fallback: id berformat @s.whatsapp.net → ambil nomor dari sana
      const pFromId = (p.id || '')
        .replace(/@.*$/, '')
        .replace(/:\d+$/, '')
        .replace(/\D/g, '')
      return pFromId && pFromId === botPhoneNum
    })
  }

  const isAdmin = member?.admin === 'admin' || member?.admin === 'superadmin'
  return { member, isAdmin }
}

/** Ambil semua grup yang diikuti bot */
export async function getGroups(userId, forceRefresh = false) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected')
    return { ok: false, message: 'Bot tidak terhubung' }

  const bot = Users.getActiveBot(userId)
  if (!bot) return { ok: false, message: 'Tidak ada bot aktif' }

  const cacheKey = bot.sessionId
  if (forceRefresh) {
    _groupsCache.delete(cacheKey)
  }
  const cached   = _groupsCache.get(cacheKey)
  if (!forceRefresh && cached && Date.now() < cached.expiry)
    return { ok: true, groups: cached.data, total: cached.data.length, cached: true }

  try {
    const sock = sess.sock
    const raw  = await sock.groupFetchAllParticipating()

    const botJidFull = sock.user?.id || ''
    const botPhone   = bot.phone || botJidFull.replace(/@.*$/, '').replace(/:\d+$/, '')

    const groups = Object.values(raw).map(g => {
      const participants    = g.participants || []
      const { isAdmin: botIsAdmin } = detectBotAdmin(participants, botJidFull, botPhone)

      return {
        jid:              g.id,
        name:             g.subject || 'Unknown',
        desc:             g.desc || '',
        memberCount:      participants.length,
        adminCount:       participants.filter(p => p.admin).length,
        superAdminCount:  participants.filter(p => p.admin === 'superadmin').length,
        memberOnlyCount:  participants.filter(p => !p.admin).length,
        announce:         !!g.announce,
        restrict:         !!g.restrict,
        creation:         g.creation ? g.creation * 1000 : null,
        owner:            g.owner || null,
        isCommunity:      !!g.isCommunity,
        isCommunityAnnounce: !!g.isCommunityAnnounce,
        linkedParent:     g.linkedParent || null,
        subjectOwner:     g.subjectOwner || null,
        subjectTime:      g.subjectTime ? g.subjectTime * 1000 : null,
        descOwner:        g.descOwner || null,
        descTime:         g.descTime ? g.descTime * 1000 : null,
        author:           g.author || null,
        joinApprovalMode: g.joinApprovalMode ?? null,
        memberAddMode:    g.memberAddMode ?? null,
        ephemeralDuration:g.ephemeralDuration || 0,
        botIsAdmin,
      }
    })

    groups.sort((a, b) => a.name.localeCompare(b.name, 'id'))
    _groupsCache.set(cacheKey, { data: groups, expiry: Date.now() + GROUPS_TTL })
    return { ok: true, groups, total: groups.length, cached: false }
  } catch (err) {
    console.error('[Groups] getGroups error:', err.message)
    return { ok: false, message: 'Gagal mengambil data grup: ' + err.message }
  }
}

/** Ambil detail satu grup + invite link */
export async function getGroupDetail(userId, jid) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected')
    return { ok: false, message: 'Bot tidak terhubung' }

  const bot = Users.getActiveBot(userId)

  try {
    const sock = sess.sock
    const g    = await sock.groupMetadata(jid)

    let inviteLink = null
    try {
      const code = await sock.groupInviteCode(jid)
      inviteLink = `https://chat.whatsapp.com/${code}`
    } catch { /* bukan admin */ }

    const participants  = g.participants || []
    const botJidFull2   = sock.user?.id || ''
    const botPhone2     = bot?.phone || botJidFull2.replace(/@.*$/, '').replace(/:\d+$/, '')
    const { isAdmin: botIsAdmin } = detectBotAdmin(participants, botJidFull2, botPhone2)

    return {
      ok: true,
      detail: {
        jid:              g.id,
        name:             g.subject || 'Unknown',
        desc:             g.desc || '',
        memberCount:      participants.length,
        adminCount:       participants.filter(p => p.admin).length,
        superAdminCount:  participants.filter(p => p.admin === 'superadmin').length,
        memberOnlyCount:  participants.filter(p => !p.admin).length,
        announce:         !!g.announce,
        restrict:         !!g.restrict,
        creation:         g.creation ? g.creation * 1000 : null,
        owner:            g.owner || null,
        isCommunity:      !!g.isCommunity,
        isCommunityAnnounce: !!g.isCommunityAnnounce,
        linkedParent:     g.linkedParent || null,
        subjectOwner:     g.subjectOwner || null,
        subjectTime:      g.subjectTime ? g.subjectTime * 1000 : null,
        descOwner:        g.descOwner || null,
        descTime:         g.descTime ? g.descTime * 1000 : null,
        author:           g.author || null,
        joinApprovalMode: g.joinApprovalMode ?? null,
        memberAddMode:    g.memberAddMode ?? null,
        ephemeralDuration:g.ephemeralDuration || 0,
        inviteLink,
        botIsAdmin,
        participants: participants.map(p => ({ id: p.id, admin: p.admin || null }))
      }
    }
  } catch (err) {
    return { ok: false, message: 'Gagal mengambil detail grup: ' + err.message }
  }
}

/** Mulai broadcast ke grup-grup yang dipilih (async background)
 * @param {string} userId
 * @param {string[]} jids
 * @param {string} message
 * @param {number} delayMs
 * @param {{ mediaType?: string, mediaUrl?: string, mediaFilename?: string }} opts
 */
export async function broadcastToGroups(userId, jids, message, delayMs = 3000, opts = {}) {
  if (_activeBroadcasts.has(userId))
    return { ok: false, message: 'Broadcast sedang berjalan, tunggu selesai dulu.' }
  if (_autoBCs.has(userId))
    return { ok: false, message: 'Auto BC sedang berjalan, tunggu selesai atau hentikan dulu.' }

  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected')
    return { ok: false, message: 'Bot tidak terhubung' }

  if (!Array.isArray(jids) || jids.length === 0)
    return { ok: false, message: opts.broadcastType === 'contact' ? 'Pilih minimal 1 kontak' : 'Pilih minimal 1 grup' }

  // ── Plan enforcement ────────────────────────────────────────────────────────
  const user      = Users.findById(userId)
  const mediaType = opts.mediaType || 'text'
  const mediaUrl  = opts.mediaUrl  || null

  // Cek fitur broadcast kontak (Khusus Basic+)
  if (opts.broadcastType === 'contact') {
    const fcContact = checkFeature(user, 'broadcast_contact')
    if (!fcContact.ok) return { ok: false, message: fcContact.message }
  }

  // Cek fitur per tipe pesan
  const standardMediaTypes = ['image', 'video', 'audio', 'voice', 'document']
  if (standardMediaTypes.includes(mediaType)) {
    const fc = checkFeature(user, 'media')
    if (!fc.ok) return { ok: false, message: fc.message }
  } else if (mediaType === 'poll') {
    const fc = checkFeature(user, 'poll_broadcast')
    if (!fc.ok) return { ok: false, message: fc.message }
  } else if (mediaType === 'ptv') {
    const fc = checkFeature(user, 'ptv_broadcast')
    if (!fc.ok) return { ok: false, message: fc.message }
  } else if (mediaType === 'event') {
    const fc = checkFeature(user, 'event_broadcast')
    if (!fc.ok) return { ok: false, message: fc.message }
  } else if (mediaType === 'album') {
    const fc = checkFeature(user, 'album_broadcast')
    if (!fc.ok) return { ok: false, message: fc.message }
  }

  // Cek fitur SpinText & Variabel Dinamis
  const albumCapTexts = Array.isArray(opts.albumItems) ? opts.albumItems.map(it => it?.caption || '') : []
  const rawCheckText = [message, opts.pollName, opts.eventName, opts.eventDesc, ...albumCapTexts].filter(Boolean).join(' ')
  const wantsSpin = Boolean(opts.useSpintext) || hasSpinOrVars(rawCheckText)
  if (wantsSpin) {
    const fcSpin = checkFeature(user, 'spintext')
    if (!fcSpin.ok) return { ok: false, message: fcSpin.message }
    opts = { ...opts, useSpintext: true }
  }

  // Cek fitur Anti-Banned & Anti-Spam Shield
  if (opts.antiBannedMode === 'shield' || opts.batchRest || opts.warmUp) {
    const fcShield = checkFeature(user, 'antibanned_shield')
    if (!fcShield.ok) return { ok: false, message: fcShield.message }
  } else if (opts.simulateTyping || opts.antiBannedMode === 'basic') {
    const fcBasic = checkFeature(user, 'antibanned_basic')
    if (!fcBasic.ok) return { ok: false, message: fcBasic.message }
  }

  // Validasi payload per tipe pesan
  if (mediaType === 'poll') {
    const pName = String(opts.pollName || message || '').trim()
    const pOpts = Array.isArray(opts.pollOptions)
      ? [...new Set(opts.pollOptions.map(s => String(s || '').trim()).filter(Boolean))]
      : []
    if (!pName) return { ok: false, message: 'Pertanyaan polling tidak boleh kosong' }
    if (pOpts.length < 2 || pOpts.length > 12) return { ok: false, message: 'Polling harus memiliki 2 sampai 12 pilihan jawaban unik' }
    opts = { ...opts, pollName: pName.slice(0, 255), pollOptions: pOpts, pollSelectableCount: opts.pollMultiple ? 0 : 1 }
  } else if (mediaType === 'event') {
    const evName = String(opts.eventName || message || '').trim()
    const evStart = opts.eventStartTime ? new Date(opts.eventStartTime).getTime() : NaN
    if (!evName) return { ok: false, message: 'Nama acara/event wajib diisi' }
    if (!Number.isFinite(evStart)) return { ok: false, message: 'Waktu mulai event tidak valid' }
    const evEnd = opts.eventEndTime ? new Date(opts.eventEndTime).getTime() : null
    opts = {
      ...opts,
      eventName: evName.slice(0, 120),
      eventDesc: String(opts.eventDesc || '').trim().slice(0, 500),
      eventStartMs: evStart,
      eventEndMs: (evEnd && Number.isFinite(evEnd) && evEnd > evStart) ? evEnd : null,
      eventLocation: String(opts.eventLocation || '').trim().slice(0, 140)
    }
  } else if (mediaType === 'album') {
    const items = Array.isArray(opts.albumItems)
      ? opts.albumItems
          .map(it => ({
            type: it?.type === 'video' ? 'video' : 'image',
            url: String(it?.url || '').trim(),
            caption: String(it?.caption || '').trim()
          }))
          .filter(it => it.url)
      : []
    if (items.length < 2 || items.length > 8) {
      return { ok: false, message: 'Album Media harus berisi 2 sampai 8 foto/video' }
    }
    opts = { ...opts, albumItems: items }
  }

  // Cek kuota harian
  const quota = getDailyQuota(user)
  if (!quota.ok) return { ok: false, message: quota.message }

  // Batasi jids sesuai sisa kuota (kecuali unlimited)
  let targetJids = jids
  if (quota.limit !== -1 && jids.length > quota.remaining) {
    targetJids = jids.slice(0, quota.remaining)
    console.log(`[Broadcast] User ${userId} quota limited: ${quota.remaining}/${jids.length} targets`)
  }
  // Mode Warm-Up Nomor Baru: batasi maks 30 target per sesi agar aman
  if (opts.warmUp && targetJids.length > 30) {
    targetJids = targetJids.slice(0, 30)
  }
  if (targetJids.length === 0)
    return { ok: false, message: quota.message }

  // Cek kuota Hidetag jika opsi hidetag aktif
  if (opts.hidetag) {
    const htQuota = getDailyHidetagQuota(user)
    if (!htQuota.ok) return { ok: false, message: htQuota.message }
    if (htQuota.limit !== -1 && targetJids.length > htQuota.remaining) {
      targetJids = targetJids.slice(0, htQuota.remaining)
      console.log(`[Broadcast] User ${userId} hidetag quota limited: ${htQuota.remaining}/${jids.length} targets`)
    }
    if (targetJids.length === 0)
      return { ok: false, message: htQuota.message }
  }

  // ── Terapkan watermark untuk Free ──────────────────────────────────────────
  let finalMessage = message?.trim() || ''
  if (needsWatermark(user)) {
    finalMessage = applyWatermark(finalMessage)
    opts = { ...opts, _watermark: true }
  }
  // ────────────────────────────────────────────────────────────────────────────

  if (mediaType === 'text' && !finalMessage.replace(/\s/g, ''))
    return { ok: false, message: 'Pesan tidak boleh kosong' }
  if ((standardMediaTypes.includes(mediaType) || mediaType === 'ptv') && !mediaUrl)
    return { ok: false, message: 'URL media tidak boleh kosong' }

  let delayMin = Math.min(Math.max(opts.delayMin || delayMs || 3000, 1000), 60000)
  let delayMax = Math.min(Math.max(opts.delayMax || delayMin, delayMin), 60000)

  // Atur parameter aman Anti-Banned Shield & Warm-Up
  if (opts.warmUp) {
    delayMin = Math.max(delayMin, 8000)
    delayMax = Math.max(delayMax, 15000)
    opts = { ...opts, simulateTyping: true, batchRest: true, batchSize: 10, batchRestSec: 45 }
  } else if (opts.antiBannedMode === 'shield' || opts.batchRest) {
    delayMin = Math.max(delayMin, 3000)
    delayMax = Math.max(delayMax, delayMin + 2500)
    opts = {
      ...opts,
      simulateTyping: true,
      batchRest: true,
      batchSize: Math.min(50, Math.max(5, parseInt(opts.batchSize, 10) || 15)),
      batchRestSec: Math.min(180, Math.max(15, parseInt(opts.batchRestSec, 10) || 40))
    }
  } else if (opts.antiBannedMode === 'basic' || opts.simulateTyping) {
    delayMin = Math.max(delayMin, 2500)
    delayMax = Math.max(delayMax, delayMin + 2000)
    opts = { ...opts, simulateTyping: true }
  }

  const originalTotal = opts.originalTotal || (opts.initialSent ? opts.initialSent + targetJids.length : targetJids.length)
  let historyId = opts.existingHistoryId || null
  try {
    const { BroadcastHistory } = await import('../database.js')
    if (historyId) {
      BroadcastHistory.update(userId, historyId, {
        status: 'running',
        remainingJids: [...targetJids],
        total: originalTotal,
        updatedAt: new Date().toISOString()
      })
    } else {
      const historyPreviewSrc = mediaType === 'poll'
        ? `[Polling] ${opts.pollName || finalMessage}`
        : mediaType === 'event'
          ? `[Event] ${opts.eventName || finalMessage}`
          : mediaType === 'album'
            ? `[Album ${(opts.albumItems || []).length} media] ${finalMessage || (opts.albumItems?.[0]?.caption || '')}`
            : (finalMessage || '')
      const h = BroadcastHistory.add(userId, {
        type: opts.broadcastType || 'group',
        mode: 'normal',
        status: 'running',
        total: originalTotal,
        sent: 0,
        failed: 0,
        mediaType,
        mediaUrl: opts.mediaUrl || null,
        mediaFilename: opts.mediaFilename || null,
        messagePreview: historyPreviewSrc.trim().slice(0, 120),
        rawMessage: message,
        jids: [...targetJids],
        remainingJids: [...targetJids],
        delayMin: Math.round(delayMin / 1000),
        delayMax: Math.round(delayMax / 1000),
      })
      historyId = h.id
    }
  } catch (err) {
    console.error('[Broadcast] History record error:', err.message)
  }

  const state = {
    id: historyId,
    userId,
    type: opts.broadcastType || 'group',
    jids: targetJids,
    remainingJids: [...targetJids],
    message: finalMessage,
    rawMessage: message,
    delayMin,
    delayMax,
    delayMs,
    opts,
    total: originalTotal,
    sent: opts.initialSent || 0,
    failed: opts.initialFailed || 0,
    currentIdx: 0,
    status: 'running',
    paused: false,
    stopped: false,
    results: opts.initialResults || [],
  }

  _activeBroadcasts.set(userId, state)

  _runBroadcast(userId, state).catch(err => {
    console.error('[Broadcast] loop error:', err.message)
    _activeBroadcasts.delete(userId)
  })

  return { ok: true, total: targetJids.length, originalTotal, historyId }
}

export function isBroadcasting(userId) {
  return _activeBroadcasts.has(userId) || _autoBCs.has(userId)
}

export function pauseBroadcast(userId) {
  const state = _activeBroadcasts.get(userId)
  if (!state) return { ok: false, message: 'Tidak ada broadcast yang sedang berjalan' }
  if (state.paused) return { ok: false, message: 'Broadcast sudah dijeda' }
  state.paused = true
  state.status = 'paused'
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'paused' })
    } catch {}
  }
  emitBroadcastProgress(userId, {
    type: 'paused',
    sent: state.sent,
    failed: state.failed,
    total: state.total,
    current: (state.total - state.jids.length) + state.currentIdx + 1,
    historyId: state.id,
    reason: 'Dijeda oleh pengguna'
  })
  return { ok: true }
}

export function resumeBroadcast(userId) {
  const state = _activeBroadcasts.get(userId)
  if (!state) return { ok: false, message: 'Tidak ada broadcast yang sedang berjalan' }
  if (!state.paused) return { ok: false, message: 'Broadcast tidak sedang dijeda' }
  state.paused = false
  state.status = 'running'
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'running' })
    } catch {}
  }
  emitBroadcastProgress(userId, {
    type: 'resumed',
    sent: state.sent,
    failed: state.failed,
    total: state.total,
    current: (state.total - state.jids.length) + state.currentIdx + 1,
    historyId: state.id
  })
  return { ok: true }
}

export function stopBroadcast(userId) {
  const state = _activeBroadcasts.get(userId)
  if (!state) return { ok: false, message: 'Tidak ada broadcast yang sedang berjalan' }
  state.stopped = true
  state.status = 'stopped'
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'stopped' })
    } catch {}
  }
  return { ok: true }
}

export function getBroadcastStatus(userId) {
  if (_activeBroadcasts.has(userId)) {
    const s = _activeBroadcasts.get(userId)
    const current = Math.min(s.total, (s.total - s.jids.length) + s.currentIdx + 1)
    return {
      active: true,
      mode: 'broadcast',
      type: s.type,
      total: s.total,
      sent: s.sent,
      failed: s.failed,
      remaining: Math.max(0, s.total - s.sent - s.failed),
      current: current,
      paused: s.paused,
      status: s.status,
      historyId: s.id,
      mediaType: s.opts?.mediaType || 'text',
      messagePreview: s.message?.slice(0, 100)
    }
  }
  if (_autoBCs.has(userId)) {
    const s = _autoBCs.get(userId)
    return {
      active: true,
      mode: 'autobc',
      type: s.type,
      total: s.jids.length,
      currentIdx: s.currentIdx,
      cycleCount: s.cycleCount,
      totalSent: s.totalSent,
      totalFailed: s.totalFailed,
      phase: s.phase,
      paused: s.paused,
      status: s.paused ? 'paused' : 'running',
      historyId: s.id,
      mediaType: s.opts?.mediaType || 'text',
      messagePreview: s.message?.slice(0, 100)
    }
  }
  return { active: false }
}

export async function continueBroadcastSession(userId, historyId) {
  if (_activeBroadcasts.has(userId) || _autoBCs.has(userId)) {
    return { ok: false, message: 'Masih ada broadcast yang sedang berjalan. Tunggu atau hentikan dulu.' }
  }

  const { BroadcastHistory } = await import('../database.js')
  const item = BroadcastHistory.findById(userId, historyId)
  if (!item) return { ok: false, message: 'Riwayat broadcast tidak ditemukan' }

  let targetJids = item.remainingJids
  if (!targetJids || !Array.isArray(targetJids) || !targetJids.length) {
    if (Array.isArray(item.jids) && item.jids.length > (item.sent || 0)) {
      targetJids = item.jids.slice(item.sent || 0)
    } else {
      return { ok: false, message: 'Semua target pada broadcast ini sudah selesai terkirim.' }
    }
  }

  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') {
    return { ok: false, message: 'Bot WhatsApp belum terhubung. Pastikan bot terhubung sebelum melanjutkan broadcast.' }
  }

  const delayMin = (item.delayMin || 3) * 1000
  const delayMax = (item.delayMax || 6) * 1000
  const originalTotal = item.total || (item.jids ? item.jids.length : (item.sent || 0) + targetJids.length)

  const opts = {
    broadcastType: item.type || 'group',
    mediaType: item.mediaType || 'text',
    mediaUrl: item.mediaUrl || null,
    mediaFilename: item.mediaFilename || null,
    delayMin,
    delayMax,
    existingHistoryId: item.id,
    originalTotal,
    allJids: item.jids || [],
    initialSent: item.sent || 0,
    initialFailed: item.failed || 0,
    initialResults: item.results || [],
  }

  const message = item.rawMessage || item.messagePreview || ''

  // ── FIX BUG: Jika riwayat bertipe Story, lanjutkan sebagai postStory, BUKAN broadcastToGroups! ──
  if (item.type === 'story' || item.mode === 'story') {
    return postStory(userId, {
      mediaType: item.mediaType || 'text',
      mediaUrl: item.mediaUrl || null,
      caption: message,
      bgColor: item.bgColor || '#000000',
      targetGroupJids: targetJids,
      existingHistoryId: item.id,
      initialSent: item.sent || 0,
      initialFailed: item.failed || 0,
      originalTotal: originalTotal,
    })
  }

  if (item.type === 'contact') {
    return broadcastToContacts(userId, targetJids, message, delayMin, opts)
  }
  return broadcastToGroups(userId, targetJids, message, delayMin, opts)
}

/** Ambil semua member dari satu grup */
export async function getGroupMembers(userId, jid) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') return { ok: false, message: 'Bot tidak terhubung' }
  try {
    const g = await sess.sock.groupMetadata(jid)
    const participants = g.participants || []
    return {
      ok: true,
      groupName: g.subject || 'Unknown',
      members: participants.map(p => {
        // WhatsApp LID: format baru pakai @lid bukan @s.whatsapp.net
        // @lid = internal privacy ID, bukan nomor HP — tidak bisa dikonversi
        const isLid = p.id.endsWith('@lid')

        // Untuk @s.whatsapp.net, strip :device suffix jika ada
        // contoh: "628xxx:12@s.whatsapp.net" → "628xxx"
        const phone = isLid
          ? null
          : p.id.replace(/:.*@/, '@').split('@')[0]

        return {
          jid:   p.id,
          phone,
          isLid,
          admin: p.admin || null,
        }
      })
    }
  } catch (err) {
    return { ok: false, message: 'Gagal mengambil member: ' + err.message }
  }
}

/** Broadcast ke kontak individual (private chat) */
export async function broadcastToContacts(userId, jids, message, delayMs = 3000, opts = {}) {
  return broadcastToGroups(userId, jids, message, delayMs, { ...opts, broadcastType: 'contact' })
}

/**
 * Unduh media jadi Buffer dengan toleransi SSL (bypass sertifikat expired / self-signed)
 * dan fallback lokal file jika file ada di disk public/.
 */
export async function fetchMediaBuffer(mediaUrl, maxRedirects = 5) {
  if (!mediaUrl || typeof mediaUrl !== 'string') {
    throw new Error('URL media tidak valid atau kosong')
  }

  // 1. Cek jika URL adalah path lokal (/uploads/...)
  if (mediaUrl.startsWith('/')) {
    const localPath = path.join(__dirname, '..', 'public', mediaUrl.replace(/^\/+/, ''))
    if (fs.existsSync(localPath)) {
      return await fs.promises.readFile(localPath)
    }
  }

  // 2. Cek jika URL mengarah ke domain sendiri
  try {
    const parsed = new URL(mediaUrl)
    if (parsed.hostname === 'danquere.cloud' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      const localPath = path.join(__dirname, '..', 'public', parsed.pathname.replace(/^\/+/, ''))
      if (fs.existsSync(localPath)) {
        return await fs.promises.readFile(localPath)
      }
    }
  } catch (e) {
    // Bukan URL absolut
  }

  // 3. Unduh dari internet dengan toleransi SSL (misal sertifikat expired top4top)
  return new Promise((resolve, reject) => {
    try {
      const targetUrl = new URL(mediaUrl)
      const isHttps = targetUrl.protocol === 'https:'
      const client = isHttps ? https : http

      const req = client.get(mediaUrl, {
        rejectUnauthorized: false, // Bypass expired / self-signed SSL certs
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': '*/*',
        },
        timeout: 25000,
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (maxRedirects <= 0) {
            return reject(new Error('Terlalu banyak pengalihan (redirect loop) saat unduh media'))
          }
          const nextUrl = new URL(res.headers.location, mediaUrl).href
          return resolve(fetchMediaBuffer(nextUrl, maxRedirects - 1))
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`Server media merespons HTTP ${res.statusCode}`))
        }

        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve(Buffer.concat(chunks)))
        res.on('error', err => reject(err))
      })

      req.on('timeout', () => {
        req.destroy()
        reject(new Error('Koneksi timeout (25 detik) saat mengunduh file media'))
      })

      req.on('error', (err) => {
        reject(new Error(`Gagal mengunduh media: ${err.message}`))
      })
    } catch (err) {
      reject(err)
    }
  })
}

/** Build Baileys message content berdasarkan tipe media */
function _buildMessage(text, opts, mentions = []) {
  const { mediaType, mediaUrl, mediaFilename, mediaBuffer } = opts
  const msgObj = {}
  if (Array.isArray(mentions) && mentions.length > 0) {
    msgObj.mentions = mentions
  }

  const mediaSource = mediaBuffer || (mediaUrl ? { url: mediaUrl } : null)

  switch (mediaType) {
    case 'image':
      return { ...msgObj, image: mediaSource, caption: text || '' }
    case 'video':
      return { ...msgObj, video: mediaSource, caption: text || '' }
    case 'ptv':
      return { ...msgObj, video: mediaSource, ptv: true, mimetype: 'video/mp4' }
    case 'audio':
      return { ...msgObj, audio: mediaSource, mimetype: 'audio/mpeg', ptt: false }
    case 'voice':
      return { ...msgObj, audio: mediaSource, mimetype: 'audio/mpeg', ptt: true }
    case 'document': {
      const fname = mediaFilename || 'document'
      const ext   = fname.split('.').pop().toLowerCase()
      const mimes = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip', rar: 'application/x-rar-compressed' }
      return { ...msgObj, document: mediaSource, fileName: fname, mimetype: mimes[ext] || 'application/octet-stream', caption: text || '' }
    }
    case 'poll': {
      const pollTitle = opts._resolvedPollName || opts.pollName || text || 'Polling'
      const pollValues = Array.isArray(opts.pollOptions) ? opts.pollOptions : []
      return {
        ...msgObj,
        poll: {
          name: pollTitle,
          values: pollValues,
          selectableCount: typeof opts.pollSelectableCount === 'number' ? opts.pollSelectableCount : 1
        }
      }
    }
    case 'event': {
      const evPayload = {
        name: opts._resolvedEventName || opts.eventName || text || 'Acara',
        description: opts._resolvedEventDesc ?? opts.eventDesc ?? '',
        startDate: new Date(opts.eventStartMs || (Date.now() + 3600000)),
        extraGuestsAllowed: true
      }
      if (opts.eventEndMs) evPayload.endDate = new Date(opts.eventEndMs)
      if (opts.eventLocation) {
        evPayload.location = { name: opts.eventLocation, degreesLatitude: 0, degreesLongitude: 0 }
      }
      return { ...msgObj, event: evPayload }
    }
    case 'album': {
      const prepared = Array.isArray(opts._preparedAlbum) ? opts._preparedAlbum : []
      const albumPayload = prepared.map((item, idx) => {
        const cap = idx === 0 ? (item.caption || text || '') : (item.caption || '')
        return item.type === 'video'
          ? { video: item.buffer || { url: item.url }, caption: cap }
          : { image: item.buffer || { url: item.url }, caption: cap }
      })
      return { ...msgObj, albumMessage: albumPayload }
    }
    default:
      return { ...msgObj, text: text || '' }
  }
}

// ── WA STORY / STATUS ─────────────────────────────────────────────────────────

/**
 * Download URL jadi Buffer (untuk media story)
 */
async function _fetchBuffer(url) {
  return await fetchMediaBuffer(url)
}

/**
 * Post story ke grup tertentu menggunakan groupStatusMessageV2.
 * Pendekatan ini mengirim ke story board grup, BUKAN ke private story kontak.
 */
async function _postGroupStory(sock, groupJid, content, preparedInside = null) {
  let inside = preparedInside
  if (!inside) {
    const { backgroundColor } = content
    const contentWithoutBg = { ...content }
    delete contentWithoutBg.backgroundColor

    // Pastikan video punya mimetype & gifPlayback=false agar audio ikut terkirim
    if (contentWithoutBg.video) {
      if (!contentWithoutBg.mimetype) contentWithoutBg.mimetype = 'video/mp4'
      contentWithoutBg.gifPlayback = false
    }

    const storyLogger = {
      debug: () => {},
      info:  () => {},
      warn:  (obj, msg) => console.warn('[Baileys-Story WARN]', typeof obj === 'string' ? obj : (msg || JSON.stringify(obj))),
      error: (obj, msg) => console.error('[Baileys-Story ERR]', typeof obj === 'string' ? obj : (msg || JSON.stringify(obj))),
      child: () => storyLogger,
    }

    inside = await generateWAMessageContent(contentWithoutBg, {
      upload: sock.waUploadToServer,
      backgroundColor,
      logger: storyLogger,
    })
  }

  // Siapkan inner message dan pasang contextInfo status grup
  const innerMsg = inside.message || inside
  const msgKey = Object.keys(innerMsg).find(
    (k) => innerMsg[k] && typeof innerMsg[k] === 'object' && k.endsWith('Message')
  )
  if (msgKey && innerMsg[msgKey]) {
    innerMsg[msgKey].contextInfo = innerMsg[msgKey].contextInfo || {}
    innerMsg[msgKey].contextInfo.isGroupStatus = true
    if (!innerMsg[msgKey].contextInfo.statusSourceType) {
      if (innerMsg.imageMessage) innerMsg[msgKey].contextInfo.statusSourceType = 0
      else if (innerMsg.videoMessage) innerMsg[msgKey].contextInfo.statusSourceType = 1
      else if (innerMsg.audioMessage) innerMsg[msgKey].contextInfo.statusSourceType = 3
      else if (innerMsg.extendedTextMessage) innerMsg[msgKey].contextInfo.statusSourceType = 4
    }
  }

  const finalMsg = {
    groupStatusMessageV2: {
      message: innerMsg,
    },
  }

  const msgId = typeof generateMessageID === 'function' ? generateMessageID() : crypto.randomBytes(16).toString('hex').toUpperCase()
  return await sock.relayMessage(groupJid, finalMsg, { messageId: msgId })
}

/**
 * Post ke WhatsApp Status/Story
 * @param {string} userId
 * @param {{
 *   mediaType: 'text'|'image'|'video'|'audio',
 *   mediaUrl?: string,
 *   caption?: string,
 *   bgColor?: string,
 *   targetGroupJids?: string[]   — kosong = semua kontak (personal status)
 * }} opts
 */
export async function postStory(userId, opts) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected')
    return { ok: false, message: 'Bot tidak terhubung' }

  // ── Plan & Quota Enforcement ──
  const user = Users.findById(userId)
  const sf = checkFeature(user, 'story')
  if (!sf.ok) return { ok: false, message: sf.message }

  const storyQuota = getDailyStoryQuota(user)
  if (!storyQuota.ok) return { ok: false, message: storyQuota.message }

  const { mediaType = 'text', mediaUrl, caption = '', bgColor = '#000000', targetGroupJids = [] } = opts

  let activeTargetGroups = targetGroupJids
  // Jika Free user, batasi target grup maksimal 20 grup per story agar lancar
  if (user?.plan === 'free' && activeTargetGroups.length > 20) {
    activeTargetGroups = activeTargetGroups.slice(0, 20)
    console.log(`[Story] User ${userId} (Free) target groups capped at 20`)
  }
  if (activeTargetGroups.length === 0 && targetGroupJids.length > 0) {
    return { ok: false, message: 'Tidak ada target grup yang dipilih' }
  }

  // ── Bangun konten status & unduh media buffer jika ada media ──
  let statusOpts = {}
  if (mediaType === 'text') {
    if (!caption.trim()) return { ok: false, message: 'Teks story tidak boleh kosong' }
    statusOpts = { text: caption.trim(), backgroundColor: bgColor, font: 0 }
  } else {
    if (!mediaUrl) return { ok: false, message: 'URL media tidak boleh kosong' }
    let mediaBuffer = null
    try {
      mediaBuffer = await fetchMediaBuffer(mediaUrl)
    } catch (e) {
      console.error('[Story] gagal fetch media buffer:', e.message)
      return { ok: false, message: `Gagal mengunduh file media story: ${e.message}` }
    }
    switch (mediaType) {
      case 'image': statusOpts = { image: mediaBuffer, caption }; break
      case 'video': statusOpts = { video: mediaBuffer, caption, mimetype: 'video/mp4', gifPlayback: false }; break
      case 'audio': statusOpts = { audio: mediaBuffer, mimetype: 'audio/mpeg', ptt: false }; break
      default: return { ok: false, message: 'Tipe media tidak didukung untuk story' }
    }
  }

  // ── Mode grup: kirim groupStatusMessageV2 ke setiap grup ──
  if (activeTargetGroups.length > 0) {
    if (_activeBroadcasts.has(userId) || _autoBCs.has(userId)) {
      return { ok: false, message: 'Masih ada proses broadcast/story yang sedang berjalan. Tunggu atau hentikan dulu.' }
    }

    // Catat kuota 1x story post untuk postingan grup ini
    incrementDailyStoryCount(userId, 1)

    const originalTotal = opts.originalTotal || (opts.initialSent ? opts.initialSent + activeTargetGroups.length : activeTargetGroups.length)
    let historyEntry = null

    try {
      if (opts.existingHistoryId) {
        historyEntry = BroadcastHistory.findById(userId, opts.existingHistoryId)
        if (historyEntry) {
          BroadcastHistory.update(userId, opts.existingHistoryId, {
            status: 'running',
            remainingJids: [...activeTargetGroups],
            total: originalTotal,
            updatedAt: new Date().toISOString()
          })
        }
      }
      if (!historyEntry) {
        historyEntry = BroadcastHistory.add(userId, {
          type: 'story',
          mode: 'story',
          status: 'running',
          total: originalTotal,
          sent: opts.initialSent || 0,
          failed: opts.initialFailed || 0,
          mediaType,
          mediaUrl: mediaUrl || null,
          messagePreview: (caption || '').trim().slice(0, 120) || (mediaType === 'text' ? 'Teks Story' : `Story ${mediaType}`),
          rawMessage: caption || '',
          jids: [...activeTargetGroups],
          remainingJids: [...activeTargetGroups],
          bgColor,
        })
      }
    } catch (e) {
      console.error('[Story] gagal catat riwayat awal:', e.message)
    }

    const state = {
      id: historyEntry?.id || opts.existingHistoryId || null,
      userId,
      type: 'story',
      mode: 'story',
      jids: activeTargetGroups,
      remainingJids: [...activeTargetGroups],
      message: caption,
      rawMessage: caption,
      mediaType,
      mediaUrl,
      bgColor,
      statusOpts,
      total: originalTotal,
      sent: opts.initialSent || 0,
      failed: opts.initialFailed || 0,
      currentIdx: 0,
      status: 'running',
      paused: false,
      stopped: false,
      results: opts.initialResults || [],
    }

    _activeBroadcasts.set(userId, state)

    // Jalankan di background agar HTTP request tidak timeout (504 Gateway Timeout)
    _runStoryBroadcast(userId, state, sess.sock, activeTargetGroups).catch(err => {
      console.error('[Story] loop error:', err.message)
      _activeBroadcasts.delete(userId)
    })

    return {
      ok: true,
      started: true,
      total: activeTargetGroups.length,
      originalTotal,
      historyId: state.id
    }
  }

  // ── Mode semua kontak: kirim personal status (status@broadcast) ──
  try {
    await sess.sock.sendMessage('status@broadcast', statusOpts)
    incrementDailyStoryCount(userId, 1)
    console.log(`[Story] Personal status posted — type:${mediaType}`)
    try {
      BroadcastHistory.add(userId, {
        type: 'story',
        mode: 'story',
        status: 'completed',
        total: 1,
        sent: 1,
        failed: 0,
        mediaType,
        mediaUrl: mediaUrl || null,
        messagePreview: (caption || '').trim().slice(0, 120) || (mediaType === 'text' ? 'Teks Story' : `Story ${mediaType}`),
        rawMessage: caption || '',
        jids: ['status@broadcast'],
      })
    } catch (e) {}
    return { ok: true, targeted: 0 }
  } catch (err) {
    console.error('[Story] post error:', err.message)
    return { ok: false, message: 'Gagal posting story: ' + err.message }
  }
}

async function _runStoryBroadcast(userId, state, sock, groups) {
  const historyId = state.id
  let success = state.sent || 0
  let failed = state.failed || 0
  const total = state.total || groups.length

  emitBroadcastProgress(userId, {
    type: 'story:start',
    current: success + failed,
    total,
    sent: success,
    failed,
    historyId
  })

  let preparedInside = null
  try {
    const { backgroundColor } = state.statusOpts
    const contentWithoutBg = { ...state.statusOpts }
    delete contentWithoutBg.backgroundColor

    if (contentWithoutBg.video) {
      if (!contentWithoutBg.mimetype) contentWithoutBg.mimetype = 'video/mp4'
      contentWithoutBg.gifPlayback = false
    }

    const storyLogger = {
      debug: () => {},
      info: () => {},
      warn: (obj, msg) => console.warn('[Baileys-Story WARN]', typeof obj === 'string' ? obj : (msg || JSON.stringify(obj))),
      error: (obj, msg) => console.error('[Baileys-Story ERR]', typeof obj === 'string' ? obj : (msg || JSON.stringify(obj))),
      child: () => storyLogger,
    }

    preparedInside = await generateWAMessageContent(contentWithoutBg, {
      upload: sock.waUploadToServer,
      backgroundColor,
      logger: storyLogger,
    })

    if (preparedInside) {
      const inner = preparedInside.message || preparedInside
      const msgKey = Object.keys(inner).find(
        (k) => inner[k] && typeof inner[k] === 'object' && k.endsWith('Message')
      )
      if (msgKey && inner[msgKey]) {
        inner[msgKey].contextInfo = inner[msgKey].contextInfo || {}
        inner[msgKey].contextInfo.isGroupStatus = true
        if (!inner[msgKey].contextInfo.statusSourceType) {
          if (inner.imageMessage) inner[msgKey].contextInfo.statusSourceType = 0
          else if (inner.videoMessage) inner[msgKey].contextInfo.statusSourceType = 1
          else if (inner.audioMessage) inner[msgKey].contextInfo.statusSourceType = 3
          else if (inner.extendedTextMessage) inner[msgKey].contextInfo.statusSourceType = 4
        }
      }
    }
    console.log(`[Story] Media pre-upload success: keys=${JSON.stringify(Object.keys(preparedInside || {}))}`)
  } catch (err) {
    console.error(`[Story] pre-upload error, fallback per group:`, err.message)
  }

  for (let i = 0; i < groups.length; i++) {
    if (state.stopped) {
      console.log(`[Story] User ${userId} menghentikan story broadcast`)
      if (historyId) {
        try {
          BroadcastHistory.update(userId, historyId, {
            status: 'stopped',
            sent: success,
            failed: failed,
            remainingJids: groups.slice(i),
            updatedAt: new Date().toISOString()
          })
        } catch {}
      }
      break
    }

    while (state.paused && !state.stopped) {
      await new Promise(r => setTimeout(r, 1000))
    }
    if (state.stopped) {
      if (historyId) {
        try {
          BroadcastHistory.update(userId, historyId, {
            status: 'stopped',
            sent: success,
            failed: failed,
            remainingJids: groups.slice(i),
            updatedAt: new Date().toISOString()
          })
        } catch {}
      }
      break
    }

    const gJid = groups[i]
    state.currentIdx = i
    state.remainingJids = groups.slice(i)

    emitBroadcastProgress(userId, {
      type: 'story:sending',
      current: success + failed + 1,
      total,
      sent: success,
      failed: failed,
      jid: gJid,
      historyId
    })

    try {
      await _postGroupStory(sock, gJid, state.statusOpts, preparedInside)
      success++
      state.sent = success
    } catch (err) {
      console.error(`[Story] gagal ke grup ${gJid}:`, err.message)
      failed++
      state.failed = failed
    }

    emitBroadcastProgress(userId, {
      type: 'story:progress',
      current: success + failed,
      total,
      sent: success,
      failed: failed,
      jid: gJid,
      historyId
    })

    if (historyId && (i % 2 === 0 || i === groups.length - 1)) {
      try {
        BroadcastHistory.update(userId, historyId, {
          sent: success,
          failed: failed,
          remainingJids: groups.slice(i + 1),
          updatedAt: new Date().toISOString()
        })
      } catch {}
    }

    if (i < groups.length - 1 && !state.stopped) {
      await new Promise(r => setTimeout(r, 1000))
    }
  }

  _activeBroadcasts.delete(userId)

  if (historyId && !state.stopped) {
    try {
      BroadcastHistory.update(userId, historyId, {
        status: success > 0 ? 'completed' : 'failed',
        sent: success,
        failed: failed,
        remainingJids: [],
        updatedAt: new Date().toISOString()
      })
    } catch (e) {
      console.error('[Story] gagal update riwayat akhir:', e.message)
    }
  }

  emitBroadcastProgress(userId, {
    type: 'story:done',
    current: total,
    total,
    sent: success,
    failed,
    historyId
  })

  console.log(`[Story] GroupStory selesai — user:${userId} berhasil:${success} gagal:${failed}`)
}

// ── AUTO BROADCAST LOOP ───────────────────────────────────────────────────────

const _autoBCs = new Map() // userId → state

export function startAutoBC(userId, config) {
  if (_activeBroadcasts.has(userId))
    return { ok: false, message: 'Broadcast biasa sedang berjalan, tunggu selesai dulu.' }
  if (_autoBCs.has(userId))
    return { ok: false, message: 'Auto BC sudah aktif.' }

  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected')
    return { ok: false, message: 'Bot tidak terhubung' }

  if (!config.jids?.length)
    return { ok: false, message: 'Tidak ada target yang dipilih' }

  // ── Plan enforcement ──────────────────────────────────────────────────────
  const user = Users.findById(userId)
  const fcAuto = checkFeature(user, 'auto_broadcast')
  if (!fcAuto.ok) return { ok: false, message: fcAuto.message }

  const mediaType = config.mediaType || 'text'
  if (mediaType !== 'text') {
    const fcMedia = checkFeature(user, 'media')
    if (!fcMedia.ok) return { ok: false, message: fcMedia.message }
  }

  // Terapkan watermark kalau perlu
  if (needsWatermark(user) && mediaType === 'text') {
    config = { ...config, message: applyWatermark(config.message?.trim() || '') }
  }
  // ─────────────────────────────────────────────────────────────────────────

  if (mediaType === 'text' && !config.message?.trim())
    return { ok: false, message: 'Pesan tidak boleh kosong' }
  if (mediaType !== 'text' && !config.mediaUrl)
    return { ok: false, message: 'URL media tidak boleh kosong' }

  let historyId = null
  try {
    const h = BroadcastHistory.add(userId, {
      type: config.type || 'group',
      mode: 'auto',
      status: 'running',
      total: config.jids.length,
      sent: 0,
      failed: 0,
      mediaType,
      mediaUrl: config.mediaUrl || null,
      mediaFilename: config.mediaFilename || null,
      messagePreview: (config.message || '').slice(0, 120),
      rawMessage: config.message || '',
      jids: [...config.jids],
      remainingJids: [...config.jids],
      cycleCount: 0,
    })
    historyId = h.id
  } catch (err) {
    console.error('[AutoBC] History record error:', err.message)
  }

  const state = {
    id:          historyId,
    stopped:     false,
    paused:      false,
    type:        config.type || 'group',
    jids:        config.jids,
    message:     config.message?.trim() || '',
    delayMin:    Math.max(1000, (config.delayMin || 10) * 1),
    delayMax:    Math.max(1000, (config.delayMax || 20) * 1),
    cycleDelay:  Math.max(0,    (config.cycleDelay || 0) * 1),
    opts:        { mediaType, mediaUrl: config.mediaUrl || null, mediaFilename: config.mediaFilename || null },
    cycleCount:  0,
    totalSent:   0,
    totalFailed: 0,
    currentIdx:  0,
    phase:       'idle',
  }

  _autoBCs.set(userId, state)
  _runAutoBCLoop(userId, state).catch(err => {
    console.error('[AutoBC] loop error:', err.message)
    _autoBCs.delete(userId)
  })
  return { ok: true, total: config.jids.length, historyId }
}

export function stopAutoBC(userId) {
  const state = _autoBCs.get(userId)
  if (!state) return { ok: false, message: 'Auto BC tidak sedang berjalan' }
  state.stopped = true
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'stopped', sent: state.totalSent, failed: state.totalFailed, cycleCount: state.cycleCount })
    } catch {}
  }
  return { ok: true }
}

export function pauseAutoBC(userId) {
  const state = _autoBCs.get(userId)
  if (!state) return { ok: false, message: 'Auto BC tidak sedang berjalan' }
  if (state.paused) return { ok: false, message: 'Auto BC sudah dijeda' }
  state.paused = true
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'paused', sent: state.totalSent, failed: state.totalFailed, cycleCount: state.cycleCount })
    } catch {}
  }
  emitAutoBCStatus(userId, { type: 'paused', reason: 'Dijeda oleh pengguna', historyId: state.id })
  return { ok: true }
}

export function resumeAutoBC(userId) {
  const state = _autoBCs.get(userId)
  if (!state) return { ok: false, message: 'Auto BC tidak sedang berjalan' }
  if (!state.paused) return { ok: false, message: 'Auto BC tidak sedang dijeda' }
  state.paused = false
  if (state.id) {
    try {
      BroadcastHistory.update(userId, state.id, { status: 'running', sent: state.totalSent, failed: state.totalFailed, cycleCount: state.cycleCount })
    } catch {}
  }
  emitAutoBCStatus(userId, { type: 'resumed', historyId: state.id })
  return { ok: true }
}

export function getAutoBCStatus(userId) {
  const state = _autoBCs.get(userId)
  if (!state) return { active: false }
  return {
    active:      true,
    type:        state.type,
    total:       state.jids.length,
    currentIdx:  state.currentIdx,
    cycleCount:  state.cycleCount,
    totalSent:   state.totalSent,
    totalFailed: state.totalFailed,
    phase:       state.phase,
    paused:      state.paused,
    historyId:   state.id,
    messagePreview: state.message?.slice(0, 100)
  }
}

async function _runAutoBCLoop(userId, state) {
  emitAutoBCStatus(userId, { type: 'started', total: state.jids.length, historyId: state.id })

  // Pre-fetch media buffer once so Baileys uses buffer directly
  if (state.opts?.mediaType && state.opts.mediaType !== 'text' && state.opts.mediaUrl && !state.opts.mediaBuffer) {
    try {
      state.opts.mediaBuffer = await fetchMediaBuffer(state.opts.mediaUrl)
      console.log(`[AutoBC] Pre-fetched media (${state.opts.mediaBuffer.length} bytes) for user ${userId}`)
    } catch (mErr) {
      console.error(`[AutoBC] Pre-fetch media failed:`, mErr.message)
      emitAutoBCStatus(userId, {
        type: 'stopped',
        reason: `Gagal memproses file media: ${mErr.message}`,
        totalSent: 0,
        totalFailed: 0,
        cycles: 0,
        historyId: state.id
      })
      if (state.id) {
        BroadcastHistory.update(userId, state.id, {
          status: 'aborted',
          sent: 0,
          failed: 0
        })
      }
      _autoBCs.delete(userId)
      return
    }
  }

  while (!state.stopped) {
    state.cycleCount++
    state.currentIdx = 0
    state.phase = 'sending'

    if (state.id) {
      BroadcastHistory.update(userId, state.id, {
        status: state.paused ? 'paused' : 'running',
        cycleCount: state.cycleCount,
        sent: state.totalSent,
        failed: state.totalFailed
      })
    }

    emitAutoBCStatus(userId, {
      type: 'cycle_start', cycle: state.cycleCount, total: state.jids.length,
      totalSent: state.totalSent, totalFailed: state.totalFailed, historyId: state.id
    })

    for (let i = 0; i < state.jids.length; i++) {
      if (state.stopped) break
      state.currentIdx = i

      const jid  = state.jids[i]
      let sess = getSession(userId)

      // Paused by user – wait until resumed or stopped
      while (state.paused && !state.stopped) {
        await new Promise(r => setTimeout(r, 600))
      }
      if (state.stopped) break

      // Bot disconnected – wait & retry current target
      if (!sess || sess.status !== 'connected') {
        emitAutoBCStatus(userId, { type: 'paused', reason: 'Bot terputus, menunggu reconnect…', historyId: state.id })
        await new Promise(r => setTimeout(r, 4000))
        sess = getSession(userId)
        if (!sess || sess.status !== 'connected') {
          i-- // retry same index
          continue
        }
      }

      // ── Cek kuota harian setiap pesan ──────────────────────────────────────
      const userQ = Users.findById(userId)
      const quota = getDailyQuota(userQ)
      if (!quota.ok) {
        emitAutoBCStatus(userId, {
          type: 'stopped', reason: 'Kuota pesan harian habis. Auto Broadcast dihentikan.',
          cycles: state.cycleCount, totalSent: state.totalSent, totalFailed: state.totalFailed,
          historyId: state.id
        })
        state.stopped = true
        break
      }
      // ────────────────────────────────────────────────────────────────────────

      emitAutoBCStatus(userId, {
        type: 'sending', jid, current: i + 1, total: state.jids.length,
        cycle: state.cycleCount, totalSent: state.totalSent, historyId: state.id
      })

      try {
        let groupMentions = []
        const sendOpts = {}
        if (state.opts?.hidetag && jid.endsWith('@g.us')) {
          try {
            const gMeta = await sess.sock.groupMetadata(jid)
            if (gMeta && Array.isArray(gMeta.participants) && gMeta.participants.length > 0) {
              groupMentions = gMeta.participants.map(p => p.id).filter(Boolean)
              sendOpts.quoted = {
                key: {
                  fromMe: false,
                  participant: '0@s.whatsapp.net',
                  remoteJid: 'status@broadcast'
                },
                message: {
                  conversation: 'Pengumuman'
                }
              }
            }
          } catch (mErr) {
            console.warn(`[AutoBC Hidetag] groupMetadata error for ${jid}:`, mErr.message)
          }
        }
        const content = _buildMessage(state.message, state.opts, groupMentions)
        await sess.sock.sendMessage(jid, content, sendOpts)
        state.totalSent++
        incrementDailyCount(userId, 1)
        if (state.opts?.hidetag) {
          incrementDailyHidetagCount(userId, 1)
        }
        emitAutoBCStatus(userId, {
          type: 'sent', jid, current: i + 1, total: state.jids.length,
          cycle: state.cycleCount, totalSent: state.totalSent, totalFailed: state.totalFailed,
          historyId: state.id
        })
      } catch (err) {
        state.totalFailed++
        emitAutoBCStatus(userId, {
          type: 'failed', jid, reason: err.message, current: i + 1, total: state.jids.length,
          cycle: state.cycleCount, totalSent: state.totalSent, totalFailed: state.totalFailed,
          historyId: state.id
        })
      }

      if (state.id) {
        BroadcastHistory.update(userId, state.id, {
          sent: state.totalSent,
          failed: state.totalFailed,
          cycleCount: state.cycleCount,
          status: state.paused ? 'paused' : 'running'
        })
      }

      // Random delay between sends
      if (i < state.jids.length - 1 && !state.stopped) {
        const min  = state.delayMin
        const max  = state.delayMax
        const wait = min === max ? min : Math.floor(Math.random() * (max - min + 1)) + min
        await new Promise(r => setTimeout(r, wait))
      }
    }

    if (state.stopped) break

    // Cycle done — optional gap before next round
    state.phase = 'waiting'
    emitAutoBCStatus(userId, {
      type: 'cycle_done', cycle: state.cycleCount, total: state.jids.length,
      totalSent: state.totalSent, totalFailed: state.totalFailed,
      cycleDelay: state.cycleDelay, historyId: state.id
    })

    if (state.cycleDelay > 0) {
      const steps = Math.ceil(state.cycleDelay / 1000)
      for (let s = 0; s < steps && !state.stopped; s++) {
        await new Promise(r => setTimeout(r, 1000))
        emitAutoBCStatus(userId, {
          type: 'waiting', remaining: state.cycleDelay - (s + 1) * 1000,
          totalSent: state.totalSent, totalFailed: state.totalFailed, historyId: state.id
        })
      }
    }
  }

  _autoBCs.delete(userId)
  if (state.id) {
    BroadcastHistory.update(userId, state.id, {
      status: 'stopped',
      sent: state.totalSent,
      failed: state.totalFailed,
      cycleCount: state.cycleCount
    })
  }
  emitAutoBCStatus(userId, {
    type: 'stopped', cycles: state.cycleCount,
    totalSent: state.totalSent, totalFailed: state.totalFailed, historyId: state.id
  })
  console.log(`[AutoBC] Stopped — sent:${state.totalSent} failed:${state.totalFailed} cycles:${state.cycleCount}`)
}

// ── BROADCAST SENDER ──────────────────────────────────────────────────────────

async function _runBroadcast(userId, state) {
  emitBroadcastProgress(userId, {
    type: 'start',
    total: state.total,
    sent: state.sent,
    failed: state.failed,
    status: 'running',
    historyId: state.id,
    broadcastType: state.type,
  })

  const targetJids = [...state.jids]

  // Pre-fetch media buffer once so Baileys sends buffer directly and bypasses external TLS/host failures
  const singleMediaTypes = ['image', 'video', 'ptv', 'audio', 'voice', 'document']
  if (singleMediaTypes.includes(state.opts.mediaType) && state.opts.mediaUrl && !state.opts.mediaBuffer) {
    try {
      state.opts.mediaBuffer = await fetchMediaBuffer(state.opts.mediaUrl)
      console.log(`[Broadcast] Pre-fetched media (${state.opts.mediaBuffer.length} bytes) for user ${userId}`)
    } catch (mErr) {
      console.error(`[Broadcast] Pre-fetch media failed for ${state.opts.mediaUrl}:`, mErr.message)
      state.status = 'aborted'
      emitBroadcastProgress(userId, {
        type: 'aborted',
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        reason: `Gagal memproses file media: ${mErr.message}`,
        historyId: state.id
      })
      if (state.id) {
        BroadcastHistory.update(userId, state.id, {
          status: 'aborted',
          sent: state.sent,
          failed: state.failed,
          remainingJids: targetJids,
        })
      }
      _activeBroadcasts.delete(userId)
      return
    }
  }

  // Pre-fetch album items once before sending
  if (state.opts.mediaType === 'album' && Array.isArray(state.opts.albumItems) && !state.opts._preparedAlbum) {
    try {
      const prepared = []
      for (const item of state.opts.albumItems) {
        const buf = await fetchMediaBuffer(item.url)
        prepared.push({ ...item, buffer: buf })
      }
      state.opts._preparedAlbum = prepared
      console.log(`[Broadcast] Pre-fetched ${prepared.length} album media items for user ${userId}`)
    } catch (aErr) {
      console.error(`[Broadcast] Pre-fetch album failed:`, aErr.message)
      state.status = 'aborted'
      emitBroadcastProgress(userId, {
        type: 'aborted',
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        reason: `Gagal memproses media album: ${aErr.message}`,
        historyId: state.id
      })
      if (state.id) {
        BroadcastHistory.update(userId, state.id, { status: 'aborted', sent: state.sent, failed: state.failed, remainingJids: targetJids })
      }
      _activeBroadcasts.delete(userId)
      return
    }
  }

  // Build quick lookup map for {{nama}} / {{grup}}
  const contactNameMap = new Map()
  try {
    for (const c of (ContactsDB.getByUserId(userId) || [])) {
      if (c.jid) contactNameMap.set(c.jid, c.name || c.phone || '')
    }
  } catch {}
  const groupNameMap = new Map()
  try {
    const activeBot = Users.getActiveBot(userId)
    const sessInit = getSession(userId)
    const cacheKey = activeBot?.sessionId || sessInit?.sessionId
    const cachedGroups = cacheKey ? _groupsCache.get(cacheKey)?.data : null
    if (Array.isArray(cachedGroups)) {
      for (const g of cachedGroups) {
        const gJid = g.jid || g.id
        const gName = g.name || g.subject || ''
        if (gJid) groupNameMap.set(gJid, gName)
      }
    }
  } catch {}
  let sentSinceLastRest = 0

  for (let i = 0; i < targetJids.length; i++) {
    state.currentIdx = i
    if (state.stopped) break

    // Handle Paused
    while (state.paused && !state.stopped) {
      await new Promise(r => setTimeout(r, 600))
    }
    if (state.stopped) break

    const jid  = targetJids[i]
    let sess = getSession(userId)

    // Handle bot disconnected
    if (!sess || sess.status !== 'connected') {
      emitBroadcastProgress(userId, {
        type: 'paused',
        reason: 'Bot terputus, menunggu reconnect…',
        current: i + 1,
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        historyId: state.id
      })
      if (state.id) {
        BroadcastHistory.update(userId, state.id, {
          status: 'interrupted',
          sent: state.sent,
          failed: state.failed,
          remainingJids: targetJids.slice(i),
        })
      }

      // Tunggu hingga konek lagi (maks 60 detik)
      let waited = 0
      while ((!sess || sess.status !== 'connected') && !state.stopped && waited < 60) {
        await new Promise(r => setTimeout(r, 2000))
        waited += 2
        sess = getSession(userId)
      }

      if (!sess || sess.status !== 'connected') {
        state.status = 'aborted'
        emitBroadcastProgress(userId, {
          type: 'aborted',
          current: i,
          total: state.total,
          sent: state.sent,
          failed: state.failed,
          reason: 'Bot terputus di tengah broadcast',
          historyId: state.id
        })
        if (state.id) {
          BroadcastHistory.update(userId, state.id, {
            status: 'aborted',
            sent: state.sent,
            failed: state.failed,
            remainingJids: targetJids.slice(i),
          })
        }
        _activeBroadcasts.delete(userId)
        return
      }
    }

    // ── Cek kuota harian di tengah broadcast ─────────────────────────────────
    const user  = Users.findById(userId)
    const quota = getDailyQuota(user)
    if (!quota.ok) {
      state.status = 'quota_exceeded'
      emitBroadcastProgress(userId, {
        type: 'aborted',
        current: i,
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        reason: 'Kuota pesan harian habis. Broadcast dihentikan.',
        historyId: state.id
      })
      if (state.id) {
        BroadcastHistory.update(userId, state.id, {
          status: 'stopped',
          sent: state.sent,
          failed: state.failed,
          remainingJids: targetJids.slice(i),
        })
      }
      break
    }
    // ─────────────────────────────────────────────────────────────────────────

    const currentProgressIdx = Math.min(state.total, (state.total - targetJids.length) + i + 1)

    emitBroadcastProgress(userId, {
      type: 'sending',
      current: currentProgressIdx,
      total: state.total,
      sent: state.sent,
      failed: state.failed,
      jid,
      historyId: state.id
    })

    try {
      let finalOpts = { ...state.opts }
      if (state.opts._watermark && state.opts.mediaType !== 'text') {
        finalOpts._caption = (state.opts._caption || '') + (WATERMARK_CAPTION)
      }

      const targetPhone = jid.replace(/@.*$/, '').replace(/:\d+$/, '')
      const targetName = jid.endsWith('@g.us')
        ? (groupNameMap.get(jid) || 'Grup')
        : (contactNameMap.get(jid) || targetPhone || 'Kak')
      const targetGroup = jid.endsWith('@g.us') ? (groupNameMap.get(jid) || '') : ''

      let messageText = state.message
      if (finalOpts.useSpintext) {
        const spinCtx = { nama: targetName, grup: targetGroup }
        messageText = resolveSpinText(messageText, spinCtx)
        if (finalOpts.mediaType === 'poll') {
          finalOpts._resolvedPollName = resolveSpinText(finalOpts.pollName || messageText, spinCtx)
        } else if (finalOpts.mediaType === 'event') {
          finalOpts._resolvedEventName = resolveSpinText(finalOpts.eventName || messageText, spinCtx)
          finalOpts._resolvedEventDesc = resolveSpinText(finalOpts.eventDesc || '', spinCtx)
        } else if (finalOpts.mediaType === 'album' && Array.isArray(finalOpts._preparedAlbum)) {
          finalOpts._preparedAlbum = finalOpts._preparedAlbum.map(it => ({
            ...it,
            caption: it.caption ? resolveSpinText(it.caption, spinCtx) : ''
          }))
        }
      }

      let groupMentions = []
      const sendOpts = {}

      // ── Handle Hidetag (Silent Mentions with FakeQuoted styling) ──
      if (state.opts.hidetag && jid.endsWith('@g.us')) {
        try {
          const gMeta = await sess.sock.groupMetadata(jid)
          if (gMeta && Array.isArray(gMeta.participants) && gMeta.participants.length > 0) {
            groupMentions = gMeta.participants.map(p => p.id).filter(Boolean)
            sendOpts.quoted = {
              key: {
                fromMe: false,
                participant: '0@s.whatsapp.net',
                remoteJid: 'status@broadcast'
              },
              message: {
                conversation: 'Pengumuman'
              }
            }
          }
        } catch (mErr) {
          console.warn(`[Broadcast Hidetag] groupMetadata error for ${jid}:`, mErr.message)
        }
      }

      // ── Anti-Banned Typing Simulation (Natural Human Rhythm) ──
      if (finalOpts.simulateTyping && !state.stopped) {
        try {
          await sess.sock.sendPresenceUpdate('composing', jid)
          const typingMs = 1100 + Math.floor(Math.random() * 1300)
          await new Promise(r => setTimeout(r, typingMs))
          await sess.sock.sendPresenceUpdate('paused', jid)
        } catch {}
      }

      const content = _buildMessage(messageText, finalOpts, groupMentions)
      await sess.sock.sendMessage(jid, content, sendOpts)
      state.sent++
      sentSinceLastRest++
      incrementDailyCount(userId, 1)
      if (state.opts.hidetag) {
        incrementDailyHidetagCount(userId, 1)
      }
      state.results.push({ jid, status: 'sent' })
      state.remainingJids = targetJids.slice(i + 1)
      emitBroadcastProgress(userId, {
        type: 'sent',
        current: currentProgressIdx,
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        jid,
        historyId: state.id
      })
    } catch (err) {
      state.failed++
      const reason = err.message || 'Unknown error'
      state.results.push({ jid, status: 'failed', reason })
      state.remainingJids = targetJids.slice(i + 1)
      emitBroadcastProgress(userId, {
        type: 'failed',
        current: currentProgressIdx,
        total: state.total,
        sent: state.sent,
        failed: state.failed,
        jid,
        reason,
        historyId: state.id
      })
      console.warn(`[Broadcast] Failed ${jid.slice(0, 20)}: ${reason}`)
    }

    // Update progress di database setiap selesai satu pesan
    if (state.id) {
      BroadcastHistory.update(userId, state.id, {
        sent: state.sent,
        failed: state.failed,
        remainingJids: state.remainingJids,
        status: state.paused ? 'paused' : 'running',
      })
    }

    if (i < targetJids.length - 1 && !state.stopped) {
      // Anti-Banned Shield: Batch Cooldown Rest setiap N pesan terkirim
      const batchSize = state.opts.batchSize || 15
      const batchRestSec = state.opts.batchRestSec || 40
      if (state.opts.batchRest && sentSinceLastRest >= batchSize) {
        sentSinceLastRest = 0
        const jitterSec = Math.max(15, batchRestSec + Math.floor(Math.random() * 15) - 5)
        emitBroadcastProgress(userId, {
          type: 'resting',
          current: currentProgressIdx,
          total: state.total,
          sent: state.sent,
          failed: state.failed,
          waitSec: jitterSec,
          reason: `Anti-Banned Shield: jeda istirahat ${jitterSec} detik setelah ${batchSize} pesan…`,
          historyId: state.id
        })
        for (let s = 0; s < jitterSec && !state.stopped; s++) {
          await new Promise(r => setTimeout(r, 1000))
        }
      } else {
        const min = state.delayMin
        const max = state.delayMax
        const wait = min === max ? min : Math.floor(Math.random() * (max - min + 1)) + min
        await new Promise(r => setTimeout(r, wait))
      }
    }
  }

  _activeBroadcasts.delete(userId)

  if (state.stopped) {
    state.status = 'stopped'
    emitBroadcastProgress(userId, {
      type: 'aborted',
      total: state.total,
      sent: state.sent,
      failed: state.failed,
      reason: 'Broadcast dihentikan oleh pengguna',
      historyId: state.id
    })
  } else {
    state.status = 'completed'
    emitBroadcastProgress(userId, {
      type: 'done',
      total: state.total,
      sent: state.sent,
      failed: state.failed,
      results: state.results,
      historyId: state.id
    })
  }

  // Update status akhir di riwayat
  if (state.id) {
    BroadcastHistory.update(userId, state.id, {
      status: state.status,
      sent: state.sent,
      failed: state.failed,
      remainingJids: state.remainingJids,
      results: state.results
    })
  }
  console.log(`[Broadcast] Final — sent:${state.sent} failed:${state.failed} / total:${state.total} status:${state.status}`)
}

const WATERMARK_CAPTION = '\n_Bot oleh danquere.cloud_'

/**
 * Hash string to 6-digit deterministic integer
 */
function hashTo6Digits(str) {
  let hash = 0
  const s = String(str || 'danquere-bot')
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash) + s.charCodeAt(i)
    hash |= 0
  }
  return (Math.abs(hash) % 900000) + 100000
}

/**
 * Format limit string nicely (e.g. 59780 -> 59.780)
 */
function formatNumberId(num) {
  if (num === null || num === undefined) return '0'
  if (typeof num === 'string') return num
  return num.toLocaleString('id-ID')
}

let _cachedPublicBotsData = null
let _cachedPublicBotsTime = 0
const PUBLIC_BOTS_CACHE_TTL = 10000 // 10 detik

/**
 * Public Bot Monitoring data (Accessible without login)
 */
export function getPublicBotsMonitoringData() {
  const now = Date.now()
  if (_cachedPublicBotsData && (now - _cachedPublicBotsTime < PUBLIC_BOTS_CACHE_TTL)) {
    return _cachedPublicBotsData
  }

  const users = Users.getAll()

  // Baca contacts dan broadcast_history SEKALI saja (O(1) file reads), bukan di dalam loop users
  const allContacts = ContactsDB._read()
  const contactCountMap = new Map()
  for (let i = 0; i < allContacts.length; i++) {
    const uid = allContacts[i].userId
    contactCountMap.set(uid, (contactCountMap.get(uid) || 0) + 1)
  }

  const allHistories = BroadcastHistory._read()
  const historyCountMap = new Map()
  for (let i = 0; i < allHistories.length; i++) {
    const uid = allHistories[i].userId
    historyCountMap.set(uid, (historyCountMap.get(uid) || 0) + 1)
  }

  const botList = []

  for (const user of users) {
    const userBots = Array.isArray(user.bots) ? user.bots : []
    const contactsCount = contactCountMap.get(user.id) || 0
    const historyCount = historyCountMap.get(user.id) || 0
    const dailyCount = user.daily_msgs?.count || 0
    const planKey = (user.plan || 'free').toLowerCase()

    let limitDisplay = '1.000'
    if (planKey === 'free') {
      limitDisplay = '100'
    } else if (planKey === 'basic' || planKey === 'plus') {
      limitDisplay = '1.000'
    } else if (planKey === 'pro' || user.role === 'admin' || user.isAdmin) {
      limitDisplay = 'Unlimited'
    }

    userBots.forEach((bot, idx) => {
      const entry = runtime.get(bot.sessionId)
      const isOnline = (entry && entry.status === 'connected') || bot.status === 'connected'
      const isConnecting = (entry && entry.status === 'connecting') || bot.status === 'connecting'

      let liveStatus = isOnline ? 'online' : (isConnecting ? 'connecting' : 'offline')

      const rawPhone = String(bot.phone || entry?.phone || '').replace(/\D/g, '')
      let maskedPhone = ''
      if (rawPhone.startsWith('62') && rawPhone.length >= 9) {
        maskedPhone = `+62 ${rawPhone.slice(2, 5)} **** ${rawPhone.slice(-4)}`
      } else if (rawPhone.length >= 8) {
        maskedPhone = `+${rawPhone.slice(0, 3)} **** ${rawPhone.slice(-4)}`
      } else if (rawPhone.length > 0) {
        maskedPhone = `+${rawPhone.slice(0, 3)}****`
      } else {
        maskedPhone = 'Nomor Tersembunyi'
      }

      const numId = hashTo6Digits(bot.sessionId || `${user.id}-${idx}`)
      const botNumberId = `Bot #${numId}`
      const botCustomName = bot.pushName || entry?.pushName || user.username || `Bot ${numId}`

      // Group count
      const groupCount = entry?.groupsCache?.length || bot.groupsCount || 0

      // Realistic limit display format if numeric
      let limitValue = limitDisplay
      if (planKey === 'pro' || user.role === 'admin' || user.isAdmin) {
        limitValue = 'Unlimited'
      } else if (planKey === 'basic') {
        const remaining = Math.max(0, 1000 - dailyCount)
        limitValue = formatNumberId(remaining)
      } else if (planKey === 'free') {
        const remaining = Math.max(0, 100 - dailyCount)
        limitValue = formatNumberId(remaining)
      }

      botList.push({
        id: bot.sessionId,
        botNumberId,
        username: user.username,
        name: botCustomName,
        pushName: botCustomName,
        avatar: user.avatar || null,
        phone: maskedPhone,
        status: liveStatus,
        statusDetail: bot.status || 'disconnected',
        plan: planKey === 'pro' ? 'Pro' : (planKey === 'basic' ? 'Plus' : (planKey === 'core' ? 'Core' : (planKey === 'free' ? 'Free' : planKey.toUpperCase()))),
        planKey,
        limit: limitValue,
        usersCount: formatNumberId(contactsCount),
        chatsCount: formatNumberId(Math.max(dailyCount, historyCount)),
        groupsCount: formatNumberId(groupCount),
        connectedAt: bot.connectedAt || null,
        autoFeatures: {
          autoRead: !!bot.settings?.autoRead,
          autoReadSw: !!bot.settings?.autoReadSw,
          autoTyping: !!bot.settings?.autoTyping,
          autoRecord: !!bot.settings?.autoRecord,
          alwaysOnline: !!bot.settings?.alwaysOnline,
          autoJoinGroup: !!bot.settings?.autoJoinGroup,
        }
      })
    })
  }

  // Sort: online first, then connecting, then offline
  botList.sort((a, b) => {
    const score = { online: 3, connecting: 2, offline: 1 }
    return (score[b.status] || 0) - (score[a.status] || 0)
  })

  const total = botList.length
  const online = botList.filter(b => b.status === 'online').length
  const offline = botList.filter(b => b.status === 'offline' || b.status === 'connecting').length

  const result = {
    total,
    online,
    offline,
    bots: botList
  }

  _cachedPublicBotsData = result
  _cachedPublicBotsTime = now
  return result
}



// ── ADMIN BROADCAST VIA CONNECTED USER BOTS ───────────────────────────────────

let adminBroadcastState = null

export function getAdminBroadcastStatus() {
  return adminBroadcastState
}

export function stopAdminBroadcast() {
  if (adminBroadcastState && adminBroadcastState.active) {
    adminBroadcastState.stopped = true
    adminBroadcastState.active = false
    adminBroadcastState.status = 'stopped'
    return { ok: true, message: 'Broadcast admin berhasil dihentikan' }
  }
  return { ok: false, message: 'Tidak ada broadcast admin yang sedang berjalan' }
}

export function getAdminConnectedBots() {
  const connected = []
  const users = Users.getAll()
  const userMap = new Map(users.map(u => [u.id, u]))

  for (const [sessionId, entry] of runtime.entries()) {
    if (entry && entry.status === 'connected' && entry.sock) {
      const user = userMap.get(entry.userId)
      const botRecord = user?.bots?.find(b => b.sessionId === sessionId)
      connected.push({
        sessionId,
        userId: entry.userId,
        username: user?.username || 'User',
        phone: entry.phone || botRecord?.phone || '',
        pushName: botRecord?.pushName || entry.sock?.user?.name || user?.username || 'WhatsApp Bot',
        status: 'connected',
        connectedAt: botRecord?.connected_at || null
      })
    }
  }
  return connected
}

export async function getAdminBotGroups(sessionId) {
  const entry = runtime.get(sessionId)
  if (!entry || entry.status !== 'connected' || !entry.sock) {
    return { ok: false, message: 'Bot tidak terhubung atau sedang offline' }
  }
  try {
    const participating = await entry.sock.groupFetchAllParticipating()
    const groups = Object.values(participating).map(g => ({
      jid: g.id,
      name: g.subject || 'Grup WhatsApp',
      size: g.participants?.length || 0,
      announce: Boolean(g.announce)
    })).sort((a, b) => a.name.localeCompare(b.name, 'id'))
    return { ok: true, groups, total: groups.length }
  } catch (err) {
    console.error('[AdminBroadcast] groupFetchAllParticipating error:', err.message)
    return { ok: false, message: 'Gagal mengambil daftar grup: ' + err.message }
  }
}

export async function startAdminBroadcast({
  botSessionIds = [],
  targetJids = [],
  messageText = '',
  mediaType = 'none', // 'none' | 'image' | 'audio' | 'voice'
  mediaBuffer = null,
  mediaUrl = null,
  mediaFilename = '',
  delayMs = 3000,
  ptt = false
}) {
  if (adminBroadcastState && adminBroadcastState.active) {
    return { ok: false, message: 'Masih ada broadcast admin yang sedang berjalan' }
  }

  // Dapatkan bot yang online
  const availableBots = []
  if (Array.isArray(botSessionIds) && botSessionIds.length > 0 && !botSessionIds.includes('all')) {
    for (const sid of botSessionIds) {
      const entry = runtime.get(sid)
      if (entry && entry.status === 'connected' && entry.sock) {
        availableBots.push({ sessionId: sid, sock: entry.sock, phone: entry.phone })
      }
    }
  } else {
    for (const [sid, entry] of runtime.entries()) {
      if (entry && entry.status === 'connected' && entry.sock) {
        availableBots.push({ sessionId: sid, sock: entry.sock, phone: entry.phone })
      }
    }
  }

  if (availableBots.length === 0) {
    return { ok: false, message: 'Tidak ada sesi bot user yang aktif/online saat ini' }
  }

  // Format JIDs
  const uniqueJids = Array.from(new Set(targetJids.map(j => {
    let clean = String(j || '').trim()
    if (!clean) return null
    if (clean.includes('@g.us') || clean.includes('@s.whatsapp.net')) return clean
    clean = clean.replace(/[^0-9]/g, '')
    if (clean.startsWith('0')) clean = '62' + clean.slice(1)
    if (clean.startsWith('8')) clean = '62' + clean
    if (clean.length < 8) return null
    return clean + '@s.whatsapp.net'
  }).filter(Boolean)))

  if (uniqueJids.length === 0) {
    return { ok: false, message: 'Daftar nomor atau grup target kosong atau format salah' }
  }

  const broadcastId = uuidv4()
  const historyItem = {
    id: broadcastId,
    type: 'admin_broadcast',
    botPhones: availableBots.map(b => b.phone || b.sessionId.slice(0, 8)),
    total: uniqueJids.length,
    sent: 0,
    failed: 0,
    mediaType,
    mediaUrl,
    messageText: messageText ? messageText.slice(0, 300) : '',
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null
  }

  adminBroadcastState = {
    id: broadcastId,
    active: true,
    total: uniqueJids.length,
    sent: 0,
    failed: 0,
    currentIdx: 0,
    currentJid: '',
    results: [],
    status: 'running',
    stopped: false,
    startedAt: new Date().toISOString(),
    mediaType,
    mediaUrl,
    historyItem
  }

  // Eksekusi asinkron di latar belakang
  ;(async () => {
    let botIndex = 0

    for (let i = 0; i < uniqueJids.length; i++) {
      if (adminBroadcastState.stopped) {
        adminBroadcastState.status = 'stopped'
        break
      }

      const jid = uniqueJids[i]
      adminBroadcastState.currentIdx = i + 1
      adminBroadcastState.currentJid = jid

      // Round robin rotasi bot
      const bot = availableBots[botIndex % availableBots.length]
      botIndex++

      try {
        let mediaSource = mediaBuffer
        if (!mediaSource && mediaUrl) {
          if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
            mediaSource = { url: mediaUrl }
          } else {
            const localFile = path.join(__dirname, '..', 'public', mediaUrl.replace(/^\//, ''))
            if (fs.existsSync(localFile)) {
              mediaSource = fs.readFileSync(localFile)
            } else {
              mediaSource = { url: mediaUrl }
            }
          }
        }

        let content = {}
        if (mediaType === 'image') {
          content = {
            image: mediaSource,
            caption: messageText || ''
          }
        } else if (mediaType === 'audio') {
          content = {
            audio: mediaSource,
            mimetype: 'audio/mpeg',
            ptt: Boolean(ptt)
          }
        } else if (mediaType === 'voice') {
          content = {
            audio: mediaSource,
            mimetype: 'audio/mp4',
            ptt: true
          }
        } else {
          content = { text: messageText || '' }
        }

        await bot.sock.sendMessage(jid, content)
        adminBroadcastState.sent++
        adminBroadcastState.results.push({ jid, status: 'sent', botPhone: bot.phone, time: new Date().toISOString() })
      } catch (sendErr) {
        console.error(`[AdminBroadcast] Error sending to ${jid} via ${bot.phone}:`, sendErr.message)
        adminBroadcastState.failed++
        adminBroadcastState.results.push({ jid, status: 'failed', error: sendErr.message, botPhone: bot.phone, time: new Date().toISOString() })
      }

      if (i < uniqueJids.length - 1 && !adminBroadcastState.stopped) {
        const jitter = Math.floor(Math.random() * 600)
        await new Promise(r => setTimeout(r, Math.max(1000, Number(delayMs) || 3000) + jitter))
      }
    }

    adminBroadcastState.active = false
    if (!adminBroadcastState.stopped) {
      adminBroadcastState.status = 'completed'
    }
    adminBroadcastState.finishedAt = new Date().toISOString()

    // Simpan ke admin_broadcast_history.json
    try {
      const dataDir = path.join(__dirname, '..', 'data')
      const histFile = path.join(dataDir, 'admin_broadcast_history.json')
      let list = []
      if (fs.existsSync(histFile)) {
        try { list = JSON.parse(fs.readFileSync(histFile, 'utf8')) } catch { list = [] }
      }
      historyItem.sent = adminBroadcastState.sent
      historyItem.failed = adminBroadcastState.failed
      historyItem.status = adminBroadcastState.status
      historyItem.finishedAt = adminBroadcastState.finishedAt
      list.unshift(historyItem)
      if (list.length > 100) list = list.slice(0, 100)
      fs.writeFileSync(histFile, JSON.stringify(list, null, 2))
    } catch (saveErr) {
      console.error('[AdminBroadcast] Failed to save history:', saveErr.message)
    }
  })().catch(err => {
    console.error('[AdminBroadcast:Fatal]', err)
    if (adminBroadcastState) {
      adminBroadcastState.active = false
      adminBroadcastState.status = 'error'
      adminBroadcastState.error = err.message
    }
  })

  return {
    ok: true,
    message: 'Broadcast admin berhasil dimulai di latar belakang',
    broadcastId,
    total: uniqueJids.length,
    botCount: availableBots.length
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// V3.0 FEATURES: WA NUMBER CHECKER & WHATSAPP CHANNEL (NEWSLETTER) MANAGER
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Cek nomor WhatsApp aktif secara massal (dengan batas kuota per plan & batching aman)
 */
export async function checkWhatsAppNumbers(userId, rawNumbers = []) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') {
    return { ok: false, message: 'Bot WhatsApp belum terhubung' }
  }

  const user = Users.findById(userId)
  const quota = getDailyWaCheckQuota(user)
  if (!quota.ok) return { ok: false, message: quota.message }

  const uniqueNums = []
  const seen = new Set()
  for (const raw of (Array.isArray(rawNumbers) ? rawNumbers : [])) {
    let clean = String(raw || '').replace(/\D/g, '')
    if (clean.startsWith('08')) clean = '62' + clean.slice(1)
    else if (clean.startsWith('8') && clean.length >= 9 && clean.length <= 13) clean = '62' + clean
    if (clean.length < 9 || clean.length > 16 || seen.has(clean)) continue
    seen.add(clean)
    uniqueNums.push(clean)
  }

  if (uniqueNums.length === 0) {
    return { ok: false, message: 'Tidak ada nomor valid untuk dicek' }
  }

  // Potong sesuai sisa kuota harian (dan batas maks 500 per request agar tidak timeout)
  let toCheck = uniqueNums.slice(0, 500)
  let truncatedByQuota = false
  if (quota.limit !== -1 && toCheck.length > quota.remaining) {
    toCheck = toCheck.slice(0, quota.remaining)
    truncatedByQuota = true
  }

  const active = []
  const inactive = []
  const BATCH_SIZE = 25

  try {
    for (let i = 0; i < toCheck.length; i += BATCH_SIZE) {
      const chunk = toCheck.slice(i, i + BATCH_SIZE)
      const results = await sess.sock.onWhatsApp(...chunk.map(n => `${n}@s.whatsapp.net`))
      const existsMap = new Map()
      if (Array.isArray(results)) {
        for (const r of results) {
          const num = (r.jid || '').replace(/@.*$/, '').replace(/:\d+$/, '')
          if (r.exists) existsMap.set(num, r.jid)
        }
      }
      for (const n of chunk) {
        if (existsMap.has(n)) {
          active.push({ phone: n, jid: existsMap.get(n) })
        } else {
          inactive.push(n)
        }
      }
      if (i + BATCH_SIZE < toCheck.length) {
        await new Promise(r => setTimeout(r, 350))
      }
    }

    incrementDailyWaCheckCount(userId, toCheck.length)
    const updatedQuota = getDailyWaCheckQuota(Users.findById(userId))

    return {
      ok: true,
      checkedCount: toCheck.length,
      truncatedByQuota,
      active,
      inactive,
      quota: updatedQuota
    }
  } catch (err) {
    return { ok: false, message: 'Gagal mengecek nomor WA: ' + err.message }
  }
}

/**
 * Ambil daftar seluruh Saluran / Channel WhatsApp yang diikuti oleh bot
 */
export async function getSubscribedChannels(userId) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') {
    return { ok: false, message: 'Bot WhatsApp belum terhubung' }
  }
  try {
    const raw = await sess.sock.newsletterFetchAllSubscribe()
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.data) ? raw.data : [])
    const channels = list.map(ch => {
      const meta = ch.thread_metadata || ch
      const viewer = ch.viewer_metadata || {}
      return {
        id: ch.id || meta.id || '',
        name: meta.name?.text || meta.name || 'Saluran WhatsApp',
        description: meta.description?.text || meta.description || '',
        subscribers: Number(meta.subscribers_count ?? meta.subscribers ?? 0),
        invite: meta.invite || '',
        role: viewer.role || 'SUBSCRIBER',
        muted: Boolean(viewer.mute === 'ON')
      }
    }).filter(c => c.id)

    return { ok: true, channels }
  } catch (err) {
    return { ok: false, message: 'Gagal memuat daftar saluran: ' + err.message }
  }
}

/**
 * Join / Follow satu atau beberapa Saluran WA via link invite (enforces plan quota)
 */
export async function joinChannelsByLinks(userId, linksText) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') {
    return { ok: false, message: 'Bot WhatsApp belum terhubung' }
  }

  const user = Users.findById(userId)
  const quota = getDailyChannelJoinQuota(user)
  if (!quota.ok) return { ok: false, message: quota.message }

  const rawText = Array.isArray(linksText) ? linksText.join('\n') : String(linksText || '')
  const codes = extractAllChannelCodes(rawText)
  if (!codes.length) {
    return { ok: false, message: 'Link saluran tidak valid. Contoh: https://whatsapp.com/channel/0029Vb...' }
  }

  let targets = codes.slice(0, 20)
  if (quota.limit !== -1 && targets.length > quota.remaining) {
    targets = targets.slice(0, quota.remaining)
  }

  const results = []
  let joinedCount = 0

  for (let i = 0; i < targets.length; i++) {
    const code = targets[i]
    try {
      const meta = await sess.sock.newsletterMetadata('invite', code)
      if (!meta || !meta.id) {
        results.push({ code, ok: false, message: 'Saluran tidak ditemukan' })
        continue
      }
      await sess.sock.newsletterFollow(meta.id)
      joinedCount++
      incrementDailyChannelJoinCount(userId, 1)
      results.push({
        code,
        ok: true,
        id: meta.id,
        name: meta.name || 'Saluran WhatsApp',
        subscribers: Number(meta.subscribers || 0)
      })
    } catch (err) {
      results.push({ code, ok: false, message: err.message || 'Gagal follow saluran' })
    }
    if (i < targets.length - 1) {
      await new Promise(r => setTimeout(r, 2500))
    }
  }

  const updatedQuota = getDailyChannelJoinQuota(Users.findById(userId))
  return { ok: true, joinedCount, total: targets.length, results, quota: updatedQuota }
}

/**
 * Kirim postingan (teks/foto/video/polling) ke Saluran WA milik sendiri (Pro+)
 */
export async function postToChannel(userId, channelJid, opts = {}) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') {
    return { ok: false, message: 'Bot WhatsApp belum terhubung' }
  }
  const user = Users.findById(userId)
  const fc = checkFeature(user, 'channel_full')
  if (!fc.ok) return { ok: false, message: fc.message }

  if (!channelJid || !channelJid.endsWith('@newsletter')) {
    return { ok: false, message: 'ID Saluran tidak valid (harus berakhiran @newsletter)' }
  }

  const mediaType = opts.mediaType || 'text'
  let text = String(opts.message || '').trim()
  if (text && checkFeature(user, 'spintext').ok) {
    text = resolveSpinText(text, { nama: 'Pengikut' })
  }

  try {
    let content
    if (mediaType === 'poll') {
      const pName = String(opts.pollName || text || '').trim()
      const pOpts = Array.isArray(opts.pollOptions)
        ? [...new Set(opts.pollOptions.map(s => String(s || '').trim()).filter(Boolean))]
        : []
      if (!pName || pOpts.length < 2) return { ok: false, message: 'Polling saluran butuh pertanyaan & minimal 2 pilihan' }
      content = { poll: { name: pName, values: pOpts, selectableCount: opts.pollMultiple ? 0 : 1 } }
    } else if (mediaType === 'image' || mediaType === 'video') {
      if (!opts.mediaUrl) return { ok: false, message: 'URL media wajib diisi' }
      const buf = await fetchMediaBuffer(opts.mediaUrl)
      content = mediaType === 'video'
        ? { video: buf, caption: text }
        : { image: buf, caption: text }
    } else {
      if (!text) return { ok: false, message: 'Isi postingan saluran tidak boleh kosong' }
      content = { text }
    }

    await sess.sock.sendMessage(channelJid, content)
    return { ok: true, message: 'Postingan berhasil dikirim ke Saluran WhatsApp!' }
  } catch (err) {
    return { ok: false, message: 'Gagal mengirim ke saluran (pastikan bot adalah Admin/Owner saluran): ' + err.message }
  }
}

/**
 * Ambil pesan terbaru dari saluran + kirim reaksi emoji (Pro+)
 */
export async function fetchChannelMessages(userId, channelJid, count = 10) {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') return { ok: false, message: 'Bot belum terhubung' }
  const user = Users.findById(userId)
  const fc = checkFeature(user, 'channel_full')
  if (!fc.ok) return { ok: false, message: fc.message }
  if (!channelJid || !channelJid.endsWith('@newsletter')) return { ok: false, message: 'ID Saluran tidak valid' }

  try {
    const raw = await sess.sock.newsletterFetchMessages(channelJid, Math.min(25, Math.max(1, Number(count) || 10)), 0, 0)
    const items = Array.isArray(raw) ? raw : (Array.isArray(raw?.messages) ? raw.messages : [])
    return { ok: true, messages: items }
  } catch (err) {
    return { ok: false, message: 'Gagal memuat postingan saluran: ' + err.message }
  }
}

export async function reactToChannelMessage(userId, channelJid, serverId, emoji = '❤️') {
  const sess = getSession(userId)
  if (!sess || sess.status !== 'connected') return { ok: false, message: 'Bot belum terhubung' }
  const user = Users.findById(userId)
  const fc = checkFeature(user, 'channel_full')
  if (!fc.ok) return { ok: false, message: fc.message }
  if (!channelJid || !serverId) return { ok: false, message: 'Channel JID dan Server ID pesan wajib diisi' }

  try {
    await sess.sock.newsletterReactMessage(channelJid, String(serverId), String(emoji || '❤️'))
    return { ok: true, message: `Berhasil kirim reaksi ${emoji} ke postingan saluran!` }
  } catch (err) {
    return { ok: false, message: 'Gagal react postingan saluran: ' + err.message }
  }
}
