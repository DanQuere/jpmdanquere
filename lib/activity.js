/**
 * Activity Tracker Helper
 * 
 * Mencatat riwayat aktivitas dan keamanan akun user:
 * - Login berhasil / gagal
 * - Perubahan profil & password
 * - IP Address, User Agent, Browser, Perangkat
 * - Timestamp & status aktivitas
 * - Membatasi maksimal 15 riwayat terakhir per user di data/activity.json
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_DIR = path.join(__dirname, '..', 'data')
const ACTIVITY_FILE = path.join(DATA_DIR, 'activity.json')
const MAX_ACTIVITIES_PER_USER = 15

/**
 * Baca database activity.json secara aman
 */
function _read() {
  try {
    if (!fs.existsSync(ACTIVITY_FILE)) {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
      fs.writeFileSync(ACTIVITY_FILE, '{}', 'utf8')
      return {}
    }
    const raw = fs.readFileSync(ACTIVITY_FILE, 'utf8')
    return JSON.parse(raw || '{}')
  } catch (err) {
    console.error('[Activity] Error reading activity.json:', err.message)
    return {}
  }
}

/**
 * Tulis database activity.json secara aman
 */
function _write(data) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(ACTIVITY_FILE, JSON.stringify(data, null, 2), 'utf8')
  } catch (err) {
    console.error('[Activity] Error writing activity.json:', err.message)
  }
}

/**
 * Bersihkan format IP address
 */
export function cleanIp(ip) {
  if (!ip) return '127.0.0.1'
  let cleaned = String(ip).trim().replace(/^::ffff:/, '')
  if (cleaned === '::1' || cleaned === 'localhost') return '127.0.0.1'
  return cleaned
}

/**
 * Ambil IP client dari Express Request
 */
export function getClientIp(req) {
  if (!req) return '127.0.0.1'
  const forwarded = req.headers?.['x-forwarded-for']
  if (forwarded) {
    const firstIp = forwarded.split(',')[0].trim()
    if (firstIp) return cleanIp(firstIp)
  }
  const realIp = req.headers?.['x-real-ip']
  if (realIp) return cleanIp(realIp)
  return cleanIp(req.socket?.remoteAddress || req.ip || '127.0.0.1')
}

/**
 * Parse string User-Agent menjadi informasi Browser, OS, dan Tipe Perangkat
 */
export function parseUserAgent(ua) {
  if (!ua || typeof ua !== 'string') {
    return {
      browser: 'Browser Web',
      os: 'Sistem Tidak Dikenal',
      device: 'Desktop',
      display: 'Browser Web'
    }
  }

  let browser = 'Browser Web'
  let os = 'OS Tidak Dikenal'
  let device = 'Desktop'

  // Device
  if (/iPad|Tablet|PlayBook/i.test(ua)) {
    device = 'Tablet'
  } else if (/Mobile|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    device = 'Mobile'
  }

  // OS
  if (/Windows NT 10.0/i.test(ua)) os = 'Windows 10/11'
  else if (/Windows NT 6.3/i.test(ua)) os = 'Windows 8.1'
  else if (/Windows NT 6.2/i.test(ua)) os = 'Windows 8'
  else if (/Windows NT 6.1/i.test(ua)) os = 'Windows 7'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/iPhone/i.test(ua)) os = 'iOS (iPhone)'
  else if (/iPad/i.test(ua)) os = 'iPadOS'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Linux/i.test(ua)) os = 'Linux'
  else if (/CrOS/i.test(ua)) os = 'Chrome OS'

  // Browser
  if (/Edg(?:e|A|IOS)?\/([0-9]+)/i.test(ua)) {
    browser = 'Microsoft Edge'
  } else if (/OPR\/([0-9]+)|Opera/i.test(ua)) {
    browser = 'Opera'
  } else if (/SamsungBrowser\/([0-9]+)/i.test(ua)) {
    browser = 'Samsung Internet'
  } else if (/Chrome\/([0-9]+)/i.test(ua)) {
    browser = 'Google Chrome'
  } else if (/Firefox\/([0-9]+)/i.test(ua)) {
    browser = 'Mozilla Firefox'
  } else if (/Safari\/([0-9]+)/i.test(ua) && !/Chrome/i.test(ua)) {
    browser = 'Safari'
  }

  const display = `${browser} (${os})`
  return { browser, os, device, display }
}

/**
 * Simpan catatan aktivitas pengguna.
 * Maksimal 15 aktivitas disimpan per pengguna.
 */
export function recordActivity(userId, {
  action = 'Aktivitas Akun',
  ip = '127.0.0.1',
  userAgent = '',
  browser = '',
  device = '',
  status = 'success',
  sessionId = '',
  details = ''
} = {}) {
  if (!userId) return null

  const parsed = parseUserAgent(userAgent)
  const isSuccess = status === 'success' || status === 'Sukses' || status === true

  const entry = {
    id: 'act_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    action: String(action || 'Aktivitas Akun').trim(),
    ip: cleanIp(ip),
    userAgent: userAgent || '',
    browser: browser || parsed.display,
    device: device || parsed.device,
    os: parsed.os,
    status: isSuccess ? 'success' : 'failed',
    statusLabel: isSuccess ? 'Sukses' : 'Gagal',
    sessionId: sessionId || '',
    details: details || '',
    timestamp: new Date().toISOString()
  }

  const all = _read()
  const userActivities = Array.isArray(all[userId]) ? all[userId] : []

  // Tambahkan ke paling depan (terbaru) dan batasi maksimal 15 entri
  all[userId] = [entry, ...userActivities].slice(0, MAX_ACTIVITIES_PER_USER)
  _write(all)

  return entry
}

/**
 * Helper untuk mencatat aktivitas langsung dari objek Request Express
 */
export function logUserActivity(req, userId, action, status = 'success', details = '') {
  const resolvedUserId = userId || req?.session?.userId
  if (!resolvedUserId) return null

  const ip = getClientIp(req)
  const userAgent = req?.headers ? (req.headers['user-agent'] || '') : ''
  const sessionId = req?.sessionID || req?.session?.id || ''

  return recordActivity(resolvedUserId, {
    action,
    ip,
    userAgent,
    status,
    sessionId,
    details
  })
}

/**
 * Ambil riwayat aktivitas pengguna (maksimal 15)
 */
export function getUserActivities(userId, limit = MAX_ACTIVITIES_PER_USER) {
  if (!userId) return []
  const all = _read()
  const list = Array.isArray(all[userId]) ? all[userId] : []
  return list.slice(0, limit)
}

/**
 * Ambil semua data aktivitas (untuk admin/utility)
 */
export function getAllActivities() {
  return _read()
}

/**
 * Bersihkan riwayat aktivitas pengguna
 */
export function clearUserActivities(userId) {
  if (!userId) return false
  const all = _read()
  if (all[userId]) {
    delete all[userId]
    _write(all)
    return true
  }
  return false
}

export default {
  cleanIp,
  getClientIp,
  parseUserAgent,
  recordActivity,
  logUserActivity,
  getUserActivities,
  getAllActivities,
  clearUserActivities
}
