/**
 * Marketing & Automated Email Retention Service
 * - Handles 3-day retention routine for expired/inactive users
 * - Handles broadcast marketing emails (capped to Brevo's 300/day free limit)
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { v4 as uuidv4 } from 'uuid'
import { Users, Config } from '../database.js'
import { sendMarketingEmail } from './mailer.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)
const DATA_DIR   = path.join(__dirname, '..', 'data')
const MARKETING_HISTORY_FILE = path.join(DATA_DIR, 'marketing_history.json')
const MARKETING_STATE_FILE   = path.join(DATA_DIR, 'marketing_state.json')

function _readHistory() {
  try {
    if (!fs.existsSync(MARKETING_HISTORY_FILE)) return []
    return JSON.parse(fs.readFileSync(MARKETING_HISTORY_FILE, 'utf8'))
  } catch {
    return []
  }
}

function _writeHistory(data) {
  try {
    fs.writeFileSync(MARKETING_HISTORY_FILE, JSON.stringify(data.slice(-100), null, 2))
  } catch (e) {
    console.error('[Marketing] Error saving history:', e.message)
  }
}

function _readState() {
  try {
    if (!fs.existsSync(MARKETING_STATE_FILE)) return { date: '', count: 0, lastRoutineRun: null }
    return JSON.parse(fs.readFileSync(MARKETING_STATE_FILE, 'utf8'))
  } catch {
    return { date: '', count: 0, lastRoutineRun: null }
  }
}

function _writeState(data) {
  try {
    fs.writeFileSync(MARKETING_STATE_FILE, JSON.stringify(data, null, 2))
  } catch (e) {
    console.error('[Marketing] Error saving state:', e.message)
  }
}

function getTodayString() {
  return new Date().toISOString().slice(0, 10)
}

function getDailyCount() {
  const state = _readState()
  const today = getTodayString()
  if (state.date !== today) {
    return 0
  }
  return state.count || 0
}

function incrementDailyCount(by = 1) {
  const state = _readState()
  const today = getTodayString()
  if (state.date !== today) {
    state.date = today
    state.count = by
  } else {
    state.count = (state.count || 0) + by
  }
  _writeState(state)
  return state.count
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export const MarketingService = {
  DAILY_LIMIT: 250, // Keep headroom under Brevo 300 free limit
  INTERVAL_DAYS: 3,  // Kirim reminder tiap 3 hari

  getStats() {
    const users = Users.getAll()
    const now = Date.now()
    const threeDaysMs = this.INTERVAL_DAYS * 24 * 60 * 60 * 1000

    let expiredCount = 0
    let freeCount = 0
    let eligibleCount = 0

    for (const u of users) {
      const isFree = (u.plan || 'free') === 'free'
      if (isFree) freeCount++

      const expDate = u.plan_expires_at ? new Date(u.plan_expires_at).getTime() : 0
      const isExpired = expDate > 0 && expDate < now
      const isInactive = isFree && (isExpired || (u.bots || []).length === 0)

      if (isInactive) {
        expiredCount++
        const lastSent = u.last_marketing_email_at ? new Date(u.last_marketing_email_at).getTime() : 0
        if (!u.unsubscribed_marketing && (now - lastSent >= threeDaysMs)) {
          eligibleCount++
        }
      }
    }

    const state = _readState()
    const history = _readHistory()

    return {
      totalUsers: users.length,
      expiredUsers: expiredCount,
      freeUsers: freeCount,
      eligibleNow: eligibleCount,
      sentToday: getDailyCount(),
      dailyLimit: this.DAILY_LIMIT,
      intervalDays: this.INTERVAL_DAYS,
      lastRoutineRun: state.lastRoutineRun,
      recentHistory: history.slice(0, 15).reverse()
    }
  },

  getEligibleUsers(target = 'expired') {
    const users = Users.getAll()
    const now = Date.now()
    const threeDaysMs = this.INTERVAL_DAYS * 24 * 60 * 60 * 1000

    return users.filter(u => {
      if (!u.email || u.unsubscribed_marketing) return false

      if (target === 'all') return true

      if (target === 'free') {
        return (u.plan || 'free') === 'free'
      }

      // target === 'expired' (Default: user expired atau tidak aktif)
      const isFree = (u.plan || 'free') === 'free'
      const expDate = u.plan_expires_at ? new Date(u.plan_expires_at).getTime() : 0
      const isExpired = expDate > 0 && expDate < now
      const isInactive = isFree && (isExpired || (u.bots || []).length === 0)
      return isInactive
    })
  },

  /**
   * Jalankan pengiriman otomatis rutin per 3 hari untuk user expired
   */
  async runRetentionRoutine(force = false) {
    const now = Date.now()
    const threeDaysMs = this.INTERVAL_DAYS * 24 * 60 * 60 * 1000
    const todayCount = getDailyCount()

    if (todayCount >= this.DAILY_LIMIT) {
      console.log(`[Marketing:Routine] Kuota harian Brevo (${this.DAILY_LIMIT}/hari) telah tercapai hari ini.`)
      return { skipped: true, reason: 'daily_limit_reached', count: 0 }
    }

    const eligible = this.getEligibleUsers('expired').filter(u => {
      const lastSent = u.last_marketing_email_at ? new Date(u.last_marketing_email_at).getTime() : 0
      return force || (now - lastSent >= threeDaysMs)
    })

    const maxToSend = Math.min(eligible.length, this.DAILY_LIMIT - todayCount)
    if (maxToSend <= 0) {
      return { ok: true, sent: 0, message: 'Tidak ada user expired yang memenuhi jadwal per 3 hari saat ini.' }
    }

    console.log(`[Marketing:Routine] Menjalankan rutin email retensi untuk ${maxToSend} user expired...`)
    let successCount = 0
    let failCount = 0

    for (let i = 0; i < maxToSend; i++) {
      const u = eligible[i]
      try {
        await sendMarketingEmail(u.email, u.username, {
          subject: `Promo Eksklusif: Aktifkan Kembali Bot WhatsApp DanQuere Kamu & Tingkatkan Penjualan`,
          title: `Kembalikan Performa Bot WhatsApp Bisnis Anda`,
          body: `Halo <strong>${u.username}</strong>, kami melihat bot WhatsApp Anda saat ini dalam status tidak aktif karena masa aktif paket telah berakhir.<br/><br/>Jangan biarkan pesan pelanggan terlewat begitu saja. Dapatkan kembali akses broadcast ribuan kontak, delay anti-banned, dan respon otomatis 24/7 tanpa perlu menyalakan HP terus-menerus!`,
          promoBadge: `PENAWARAN RETENSI SPESIAL`,
          ctaUrl: `https://danquere.cloud/pricing`,
          ctaLabel: `Perpanjang & Aktifkan Bot Sekarang →`,
          footer: `Email promosi otomatis dikirim per 3 hari untuk mengingatkan status bot Anda di DanQuere. Hubungi bantuan kami jika memerlukan konsultasi.`
        })

        Users.update(u.id, {
          last_marketing_email_at: new Date().toISOString(),
          marketing_emails_count: (u.marketing_emails_count || 0) + 1
        })
        incrementDailyCount(1)
        successCount++
        await sleep(250) // Delay to prevent SMTP rate limit
      } catch (err) {
        failCount++
        console.error(`[Marketing:Routine] Gagal kirim ke ${u.email}:`, err.message)
      }
    }

    const state = _readState()
    state.lastRoutineRun = new Date().toISOString()
    _writeState(state)

    const history = _readHistory()
    history.push({
      id: uuidv4(),
      type: 'routine',
      target: 'expired',
      subject: 'Otomatis: Promo Retensi User Expired (Per 3 Hari)',
      sentCount: successCount,
      failCount,
      timestamp: new Date().toISOString()
    })
    _writeHistory(history)

    console.log(`[Marketing:Routine] Selesai: ${successCount} terkirim, ${failCount} gagal.`)
    return { ok: true, sent: successCount, failed: failCount }
  },

  /**
   * Kirim broadcast marketing manual dari Admin Panel
   */
  async sendBroadcast({ target = 'expired', subject, title, body, promoBadge, ctaUrl, ctaLabel, testEmail }) {
    // Mode Test Email
    if (testEmail) {
      await sendMarketingEmail(testEmail, 'Admin Preview', {
        subject: `[TEST] ` + (subject || 'Promo Eksklusif DanQuere'),
        title: title || 'Penawaran Spesial Pelanggan',
        body: (body || 'Ini adalah contoh preview pesan broadcast marketing DanQuere.').replace(/{username}/g, 'Admin'),
        promoBadge: promoBadge || 'PREVIEW TEST',
        ctaUrl: ctaUrl || 'https://danquere.cloud/pricing',
        ctaLabel: ctaLabel || 'Perpanjang & Aktifkan Sekarang →'
      })
      return { ok: true, isTest: true, email: testEmail }
    }

    const todayCount = getDailyCount()
    const availableQuota = Math.max(0, this.DAILY_LIMIT - todayCount)

    if (availableQuota <= 0) {
      throw new Error(`Kuota harian Brevo (${this.DAILY_LIMIT}/hari) telah tercapai. Coba lagi besok.`)
    }

    const targetUsers = this.getEligibleUsers(target)
    const toSend = targetUsers.slice(0, availableQuota)

    if (toSend.length === 0) {
      return { ok: true, sent: 0, message: 'Tidak ada user target yang ditemukan.' }
    }

    let successCount = 0
    let failCount = 0

    for (const u of toSend) {
      try {
        const personalizedBody = (body || '').replace(/{username}/g, u.username)
        const personalizedSubject = (subject || '').replace(/{username}/g, u.username)

        await sendMarketingEmail(u.email, u.username, {
          subject: personalizedSubject || 'Promo Eksklusif DanQuere',
          title: title || 'Pemberitahuan Khusus Pelanggan',
          body: personalizedBody,
          promoBadge: promoBadge || 'BROADCAST RESMI',
          ctaUrl: ctaUrl || 'https://danquere.cloud/pricing',
          ctaLabel: ctaLabel || 'Kunjungi Sekarang →'
        })

        Users.update(u.id, {
          last_marketing_email_at: new Date().toISOString(),
          marketing_emails_count: (u.marketing_emails_count || 0) + 1
        })
        incrementDailyCount(1)
        successCount++
        await sleep(250)
      } catch (err) {
        failCount++
        console.error(`[Marketing:Broadcast] Gagal kirim ke ${u.email}:`, err.message)
      }
    }

    const history = _readHistory()
    history.push({
      id: uuidv4(),
      type: 'manual_broadcast',
      target,
      subject,
      sentCount: successCount,
      failCount,
      timestamp: new Date().toISOString()
    })
    _writeHistory(history)

    return {
      ok: true,
      sent: successCount,
      failed: failCount,
      remainingQuota: Math.max(0, this.DAILY_LIMIT - getDailyCount())
    }
  }
}
