/**
 * OTP Store — persisten ke data/otp_store.json dengan TTL 10 menit & cooldown resend 60 detik
 * Menyimpan pending registrasi & pending reset password agar aman terhadap restart PM2
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OTP_FILE = path.join(__dirname, '..', 'data', 'otp_store.json')

const OTP_TTL_MS = 10 * 60 * 1000 // 10 menit
const RESEND_COOLDOWN_MS = 60 * 1000 // 60 detik
const MAX_ATTEMPTS = 5

function _readStore() {
  try {
    if (!fs.existsSync(OTP_FILE)) return {}
    const raw = JSON.parse(fs.readFileSync(OTP_FILE, 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function _writeStore(data) {
  const dir = path.dirname(OTP_FILE)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const now = Date.now()
  const cleaned = {}
  for (const [k, v] of Object.entries(data)) {
    if (v && v.expiresAt > now) cleaned[k] = v
  }
  fs.writeFileSync(OTP_FILE, JSON.stringify(cleaned, null, 2))
}

// Cleanup expired setiap 5 menit
setInterval(() => {
  const data = _readStore()
  _writeStore(data)
}, 5 * 60 * 1000)

/** Generate 4-digit OTP */
export function generateOtp() {
  return String(Math.floor(1000 + Math.random() * 9000))
}

/**
 * Simpan pending registrasi
 * @param {string} email
 * @param {{ username, email, passwordHash }} userData
 * @returns {string} otp
 */
export function savePendingRegister(email, userData) {
  const otp = generateOtp()
  const now = Date.now()
  const data = _readStore()
  data[`reg:${email.toLowerCase()}`] = {
    type: 'register',
    data: userData,
    otp,
    attempts: 0,
    lastSentAt: now,
    expiresAt: now + OTP_TTL_MS
  }
  _writeStore(data)
  return otp
}

/**
 * Simpan pending reset password
 * @param {string} email
 * @param {string} userId
 * @returns {string} otp
 */
export function savePendingReset(email, userId) {
  const otp = generateOtp()
  const now = Date.now()
  const data = _readStore()
  data[`reset:${email.toLowerCase()}`] = {
    type: 'reset',
    data: { userId },
    otp,
    attempts: 0,
    lastSentAt: now,
    expiresAt: now + OTP_TTL_MS
  }
  _writeStore(data)
  return otp
}

/**
 * Verifikasi OTP registrasi
 * @returns {{ ok: true, data } | { ok: false, error: string }}
 */
export function verifyRegisterOtp(email, inputOtp) {
  return _verify(`reg:${email.toLowerCase()}`, inputOtp)
}

/**
 * Verifikasi OTP reset password
 * @returns {{ ok: true, data } | { ok: false, error: string }}
 */
export function verifyResetOtp(email, inputOtp) {
  return _verify(`reset:${email.toLowerCase()}`, inputOtp)
}

/**
 * Hapus entry (setelah berhasil diproses)
 */
export function consumeOtp(type, email) {
  const data = _readStore()
  delete data[`${type}:${email.toLowerCase()}`]
  _writeStore(data)
}

/**
 * Ambil metadata OTP aktif (untuk timer expiry & cooldown resend)
 */
export function getOtpMeta(type, email) {
  if (!email) return { exists: false, expiresAt: 0, lastSentAt: 0, cooldownLeftSec: 0 }
  const data = _readStore()
  const entry = data[`${type}:${email.toLowerCase()}`]
  const now = Date.now()
  if (!entry || entry.expiresAt <= now) {
    return { exists: false, expiresAt: 0, lastSentAt: 0, cooldownLeftSec: 0 }
  }
  const elapsed = now - (entry.lastSentAt || 0)
  const cooldownLeftSec = elapsed < RESEND_COOLDOWN_MS
    ? Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000)
    : 0
  return {
    exists: true,
    expiresAt: entry.expiresAt,
    lastSentAt: entry.lastSentAt || 0,
    cooldownLeftSec
  }
}

/**
 * Kirim ulang OTP — regenerasi kode dengan batas cooldown 60 detik
 * @returns {{ ok: true, otp, data, expiresAt, lastSentAt } | { ok: false, reason: 'not_found' | 'cooldown', waitSec?: number }}
 */
export function resendOtp(type, email) {
  const key = `${type}:${email.toLowerCase()}`
  const data = _readStore()
  const entry = data[key]
  const now = Date.now()

  if (!entry || entry.expiresAt <= now) {
    return { ok: false, reason: 'not_found' }
  }

  const elapsed = now - (entry.lastSentAt || 0)
  if (elapsed < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000)
    return { ok: false, reason: 'cooldown', waitSec }
  }

  const otp = generateOtp()
  entry.otp = otp
  entry.attempts = 0
  entry.lastSentAt = now
  entry.expiresAt = now + OTP_TTL_MS
  data[key] = entry
  _writeStore(data)

  return {
    ok: true,
    otp,
    data: entry.data,
    expiresAt: entry.expiresAt,
    lastSentAt: entry.lastSentAt
  }
}

/**
 * Cek apakah pending registrasi/reset ada
 */
export function hasPending(type, email) {
  return getOtpMeta(type, email).exists
}

// ── Internal ────────────────────────────────────────────────────────────────

function _verify(key, inputOtp) {
  const data = _readStore()
  const entry = data[key]
  const now = Date.now()

  if (!entry) return { ok: false, error: 'Kode OTP tidak ditemukan atau sudah kadaluarsa. Minta kode baru.' }
  if (entry.expiresAt < now) {
    delete data[key]
    _writeStore(data)
    return { ok: false, error: 'Kode OTP sudah kadaluarsa. Minta kode baru.' }
  }
  if (entry.attempts >= MAX_ATTEMPTS) {
    return { ok: false, error: 'Terlalu banyak percobaan. Silakan kirim ulang kode OTP baru.' }
  }

  entry.attempts++
  data[key] = entry
  _writeStore(data)

  if (entry.otp !== String(inputOtp).trim()) {
    return { ok: false, error: `Kode OTP salah. Sisa percobaan: ${MAX_ATTEMPTS - entry.attempts}` }
  }

  return { ok: true, data: entry.data }
}
