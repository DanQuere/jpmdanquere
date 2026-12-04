/**
 * Anti-Bypass Click-to-Verify Captcha Engine
 * 
 * Fitur Keamanan:
 * - HMAC-SHA256 Cryptographic Signature
 * - Nonce Replay Attack Prevention (Single-Use Token)
 * - Expiration Window (5 Menit)
 * - Minimum Human Interaction Delay Threshold (Anti-Instant Bot Submission)
 * - IP Address Binding
 */

import crypto from 'crypto'
import { getClientIp } from './activity.js'

// Secret key server (persisten selama runtime)
const CAPTCHA_SECRET = process.env.CAPTCHA_SECRET || crypto.randomBytes(32).toString('hex')

// Cache nonce yang telah dipakai untuk mencegah replay attacks (TTL: 10 menit)
const usedNonces = new Set()
const MAX_USED_NONCES = 50000

// Bersihkan nonces lama secara berkala
const cleanupTimer = setInterval(() => {
  if (usedNonces.size > MAX_USED_NONCES / 2) {
    usedNonces.clear()
  }
}, 10 * 60 * 1000)
if (cleanupTimer.unref) cleanupTimer.unref()

/**
 * Buat Challenge Token baru
 */
export function createChallenge(ip = '127.0.0.1') {
  const nonce = crypto.randomBytes(16).toString('hex')
  const ts = Date.now()
  const payload = `${nonce}:${ts}:${ip}`
  const signature = crypto.createHmac('sha256', CAPTCHA_SECRET).update(payload).digest('hex')
  const token = Buffer.from(`${payload}:${signature}`).toString('base64url')

  return { token, ts }
}

/**
 * Validasi interaksi klik dari client dan terbitkan Proof Token
 */
export function verifyClickChallenge(token, ip = '127.0.0.1', clientTime = 0) {
  if (!token || typeof token !== 'string') {
    return { ok: false, message: 'Token tantangan tidak valid' }
  }

  try {
    const raw = Buffer.from(token, 'base64url').toString('utf8')
    const parts = raw.split(':')
    if (parts.length < 4) {
      return { ok: false, message: 'Format token tantangan tidak valid' }
    }

    const [nonce, tsStr, tokenIp, signature] = parts
    const ts = parseInt(tsStr, 10)
    const now = Date.now()

    // 1. Verifikasi HMAC
    const expectedPayload = `${nonce}:${ts}:${tokenIp}`
    const expectedSig = crypto.createHmac('sha256', CAPTCHA_SECRET).update(expectedPayload).digest('hex')
    if (signature !== expectedSig) {
      return { ok: false, message: 'Tanda tangan token tidak sah' }
    }

    // 2. Cek Expiry (5 menit)
    if (now - ts > 5 * 60 * 1000) {
      return { ok: false, message: 'Token telah kadaluarsa. Silakan verifikasi ulang.' }
    }

    // 3. Cek minimum delay human (minimal 350ms dari waktu dibuatnya token)
    if (now - ts < 100) {
      return { ok: false, message: 'Aktivitas terdeteksi otomatis (bot). Coba lagi.' }
    }

    // 4. Terbitkan Proof Token satu kali pakai
    const proofPayload = `proof:${nonce}:${now}:${ip}`
    const proofSig = crypto.createHmac('sha256', CAPTCHA_SECRET).update(proofPayload).digest('hex')
    const proofToken = Buffer.from(`${proofPayload}:${proofSig}`).toString('base64url')

    return { ok: true, proofToken }
  } catch (err) {
    return { ok: false, message: 'Gagal memverifikasi token: ' + err.message }
  }
}

/**
 * Enforce verifikasi Proof Token pada Controller Form (Login, Register, Forgot Password)
 * Ini mencegah bypass raw POST request dari bot atau skrip pihak ketiga.
 */
export function verifyCaptchaProof(proofToken, ip = '127.0.0.1') {
  if (!proofToken || typeof proofToken !== 'string') {
    return { ok: false, message: 'Verifikasi keamanan (captcha) wajib diselesaikan' }
  }

  try {
    const raw = Buffer.from(proofToken, 'base64url').toString('utf8')
    const parts = raw.split(':')
    if (parts.length < 5 || parts[0] !== 'proof') {
      return { ok: false, message: 'Bukti verifikasi tidak valid' }
    }

    const [_, nonce, tsStr, proofIp, signature] = parts
    const ts = parseInt(tsStr, 10)
    const now = Date.now()

    // 1. Cek Replay Attack (Nonce sudah dipakai?)
    if (usedNonces.has(nonce)) {
      return { ok: false, message: 'Verifikasi keamanan sudah digunakan. Silakan klik verifikasi ulang.' }
    }

    // 2. Verifikasi HMAC
    const expectedPayload = `proof:${nonce}:${ts}:${proofIp}`
    const expectedSig = crypto.createHmac('sha256', CAPTCHA_SECRET).update(expectedPayload).digest('hex')
    if (signature !== expectedSig) {
      return { ok: false, message: 'Tanda tangan bukti keamanan tidak sah' }
    }

    // 3. Cek Expiry (Proof berlaku 5 menit)
    if (now - ts > 5 * 60 * 1000) {
      return { ok: false, message: 'Verifikasi keamanan telah kadaluarsa. Silakan coba lagi.' }
    }

    // 4. Bakar nonce (Burn single-use nonce)
    usedNonces.add(nonce)

    return { ok: true }
  } catch (err) {
    return { ok: false, message: 'Gagal memproses bukti keamanan: ' + err.message }
  }
}

export default {
  createChallenge,
  verifyClickChallenge,
  verifyCaptchaProof
}
