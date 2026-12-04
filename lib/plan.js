/**
 * Plan Enforcement Helper
 * 
 * Menyediakan semua fungsi untuk memeriksa hak akses plan user:
 * - Cek fitur tersedia
 * - Cek batas pesan harian
 * - Watermark untuk Free
 * - Expiry check untuk Basic
 */

import { Config, Users } from '../database.js'

export const WATERMARK = '\n\n_⚡ Dikirim via danquere.cloud — Upgrade ke Basic (Rp 5.000) untuk hapus watermark_'

/**
 * Ambil plan config yang berlaku untuk user.
 * Jika plan user expired → kembalikan config "free".
 */
export function getUserPlanConfig(user) {
  if (!user) return { name: 'Free', maxBots: 1, features: [], _key: 'free', _expired: false }
  const planKey = user.plan || 'free'
  const plans   = Config.getPlans()

  // Cek expiry — termasuk free trial 3 hari
  if (user.plan_expires_at && new Date() > new Date(user.plan_expires_at)) {
    return { ...plans['free'], _key: planKey, _expired: true }
  }

  const cfg = plans[planKey] || plans['free']
  return { ...cfg, _key: planKey, _expired: false }
}

/**
 * Cek apakah user punya akses fitur tertentu.
 * @param {object} user
 * @param {string} feature  — contoh: 'media', 'auto_broadcast', 'schedule', 'blacklist', 'export', 'story'
 * @returns {{ ok: boolean, message?: string }}
 */
export function checkFeature(user, feature) {
  if (user?.role === 'admin' || user?.isAdmin === true) return { ok: true }
  const cfg = getUserPlanConfig(user)

  if (cfg._expired) {
    const msg = cfg._key === 'free'
      ? `Masa trial Free kamu sudah habis (1 hari). Upgrade ke Basic atau Pro untuk melanjutkan.`
      : `Plan ${cfg._key.charAt(0).toUpperCase() + cfg._key.slice(1)} kamu sudah habis masa aktifnya. Upgrade ulang untuk melanjutkan.`
    return { ok: false, message: msg }
  }

  const allowed = Array.isArray(cfg.features) ? cfg.features : []
  if (!allowed.includes(feature)) {
    const names = {
      media:             'Broadcast Media',
      broadcast_contact: 'Broadcast Kontak Pribadi',
      auto_broadcast:    'Auto Broadcast',
      schedule:          'Jadwal Broadcast',
      blacklist:         'Blacklist',
      export:            'Export CSV',
      story:             'Kirim WA Story',
      spintext:          'SpinText & Variabel Dinamis (mulai paket Basic)',
      poll_broadcast:    'Broadcast Polling Interaktif (mulai paket Basic)',
      ptv_broadcast:     'Broadcast Video Note Bulat / PTV (mulai paket Basic)',
      event_broadcast:   'Broadcast Kartu Event / Acara (mulai paket Lite)',
      album_broadcast:   'Broadcast Album Media (mulai paket Pro)',
      antibanned_basic:  'Anti-Banned Typing & Jitter (mulai paket Basic)',
      antibanned_shield: 'Anti-Banned Shield & Batch Cooldown (mulai paket Lite)',
      autoreply:         'Auto-Reply Keyword 24/7 (mulai paket Lite)',
      channel_join:      'Auto Join & Follow Saluran WA (mulai paket Lite)',
      channel_full:      'Posting & Auto-React Saluran WA (mulai paket Pro)'
    }
    return {
      ok:      false,
      message: `Fitur ${names[feature] || feature} tidak tersedia di plan ${cfg.name}. Upgrade plan untuk mengakses fitur ini.`
    }
  }
  return { ok: true }
}

/**
 * Cek jumlah bot yang boleh dibuat user.
 */
export function checkBotLimit(user) {
  const cfg = getUserPlanConfig(user)

  // Blok jika plan expired — tidak boleh konek bot apapun
  if (cfg._expired) {
    const label = cfg._key === 'free'
      ? 'Masa trial Free sudah habis'
      : `Plan ${cfg._key.charAt(0).toUpperCase() + cfg._key.slice(1)} sudah expired`
    return { ok: false, message: `${label}. Upgrade atau perpanjang plan untuk menghubungkan bot.` }
  }

  const maxBots = cfg.maxBots || 1
  const current = (user.bots || []).filter(b => ['connected','connecting','stopped'].includes(b.status)).length

  if (current >= maxBots) {
    return {
      ok:      false,
      message: `Slot bot sudah penuh (${current}/${maxBots} bot). Upgrade plan untuk menambah kapasitas.`
    }
  }
  return { ok: true }
}

/**
 * Ambil sisa kuota pesan harian user.
 * @returns {{ ok: boolean, remaining: number, limit: number, message?: string }}
 */
export function getDailyQuota(user) {
  const cfg   = getUserPlanConfig(user)
  const limit = cfg.maxMsgsPerDay

  // Unlimited
  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1 }

  const today = _today()
  const dm    = user.daily_msgs || {}
  const count = (dm.date === today) ? (dm.count || 0) : 0
  const remaining = limit - count

  if (remaining <= 0) {
    return {
      ok:        false,
      remaining: 0,
      limit,
      message: `Kuota pesan harian plan ${cfg.name} sudah habis (${limit.toLocaleString('id-ID')} pesan/hari). Reset besok pukul 00:00.`
    }
  }
  return { ok: true, remaining, limit }
}

/**
 * Tambahkan jumlah pesan terkirim ke counter harian user.
 */
export function incrementDailyCount(userId, count = 1) {
  const user  = Users.findById(userId)
  if (!user) return

  const today = _today()
  const dm    = user.daily_msgs || {}
  const prev  = (dm.date === today) ? (dm.count || 0) : 0

  Users.update(userId, {
    daily_msgs: { date: today, count: prev + count }
  })
}

/**
 * Cek batas kuota pencarian grup harian user.
 * Free: 5x pencarian/hari
 * Basic: 50x pencarian/hari
 * Pro / Admin: Tanpa batas (-1)
 */
export function getDailySearchQuota(user) {
  const plan = user.plan || 'free'
  const isAdm = user.role === 'admin' || user.isAdmin === true

  let limit = 2
  if (isAdm || ['pro', 'business', 'premium'].includes(plan)) limit = -1
  else if (plan === 'lite') limit = 50
  else if (plan === 'basic') limit = 25

  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1, used: 0 }

  const today = _today()
  const ds = user.daily_searches || {}
  const count = (ds.date === today) ? (ds.count || 0) : 0
  const remaining = Math.max(0, limit - count)

  if (remaining <= 0) {
    return {
      ok: false,
      remaining: 0,
      limit,
      used: count,
      message: `Batas pencarian grup harian untuk paket ${plan.toUpperCase()} sudah habis (${limit}x pencarian per hari). Reset otomatis besok pukul 00:00 atau upgrade paket untuk pencarian lebih banyak.`
    }
  }

  return { ok: true, remaining, limit, used: count }
}

/**
 * Tambahkan hitungan pencarian grup harian user.
 */
export function incrementDailySearchCount(userId) {
  const user = Users.findById(userId)
  if (!user) return

  const today = _today()
  const ds = user.daily_searches || {}
  const prev = (ds.date === today) ? (ds.count || 0) : 0

  Users.update(userId, {
    daily_searches: { date: today, count: prev + 1 }
  })
}

/**
 * Cek batas kuota hidetag harian user.
 * Free: 0 (tidak tersedia)
 * Basic: 5x/hari
 * Lite: 20x/hari
 * Pro / Business / Premium / Admin: Tanpa batas (-1)
 */
export function getDailyHidetagQuota(user) {
  const plan = user?.plan || 'free'
  const isAdm = user?.role === 'admin' || user?.isAdmin === true

  let limit = 0
  if (isAdm || ['pro', 'business', 'premium'].includes(plan)) limit = -1
  else if (plan === 'lite') limit = 20
  else if (plan === 'basic') limit = 5

  if (limit === 0) {
    return {
      ok: false,
      remaining: 0,
      limit: 0,
      used: 0,
      message: 'Fitur Hidetag tidak tersedia di paket Free. Upgrade ke paket Basic (5x/hari) atau Pro (unlimited) untuk menggunakan fitur ini.'
    }
  }

  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1, used: 0 }

  const today = _today()
  const dh = user.daily_hidetag || {}
  const count = (dh.date === today) ? (dh.count || 0) : 0
  const remaining = Math.max(0, limit - count)

  if (remaining <= 0) {
    return {
      ok: false,
      remaining: 0,
      limit,
      used: count,
      message: `Batas penggunaan Hidetag harian untuk paket ${plan.toUpperCase()} sudah habis (${limit}x per hari). Reset otomatis besok pukul 00:00 atau upgrade paket untuk Hidetag tanpa batas.`
    }
  }

  return { ok: true, remaining, limit, used: count }
}

/**
 * Tambahkan hitungan hidetag harian user.
 */
export function incrementDailyHidetagCount(userId, count = 1) {
  const user = Users.findById(userId)
  if (!user) return

  const today = _today()
  const dh = user.daily_hidetag || {}
  const prev = (dh.date === today) ? (dh.count || 0) : 0

  Users.update(userId, {
    daily_hidetag: { date: today, count: prev + count }
  })
}

/**
 * Cek batas kuota pengiriman story harian user.
 * Free: 3x/hari
 * Basic: 15x/hari
 * Lite: 50x/hari
 * Pro / Business / Premium / Admin: Tanpa batas (-1)
 */
export function getDailyStoryQuota(user) {
  const plan = user?.plan || 'free'
  const isAdm = user?.role === 'admin' || user?.isAdmin === true

  let limit = 3
  if (isAdm || ['pro', 'business', 'premium'].includes(plan)) limit = -1
  else if (plan === 'lite') limit = 50
  else if (plan === 'basic') limit = 15
  else if (plan === 'free') limit = 3

  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1, used: 0 }

  const today = _today()
  const ds = user.daily_story || {}
  const count = (ds.date === today) ? (ds.count || 0) : 0
  const remaining = Math.max(0, limit - count)

  if (remaining <= 0) {
    return {
      ok: false,
      remaining: 0,
      limit,
      used: count,
      message: `Batas pengiriman WA Story harian untuk paket ${plan.toUpperCase()} sudah habis (${limit}x story per hari). Reset otomatis besok pukul 00:00 atau upgrade paket untuk batas lebih banyak.`
    }
  }

  return { ok: true, remaining, limit, used: count }
}

/**
 * Tambahkan hitungan story harian user.
 */
export function incrementDailyStoryCount(userId, count = 1) {
  const user = Users.findById(userId)
  if (!user) return

  const today = _today()
  const ds = user.daily_story || {}
  const prev = (ds.date === today) ? (ds.count || 0) : 0

  Users.update(userId, {
    daily_story: { date: today, count: prev + count }
  })
}


/**
 * Apakah pesan user harus diberi watermark?
 */
export function needsWatermark(user) {
  const cfg = getUserPlanConfig(user)
  return cfg.watermark === true
}

/**
 * Terapkan watermark ke teks pesan jika plan Free.
 * Untuk media, watermark ditambahkan ke caption.
 */
export function applyWatermark(message) {
  if (!message) return WATERMARK.trimStart()
  return message + WATERMARK
}

/**
 * Ambil jumlah hari history yang diperbolehkan plan user.
 */
export function getHistoryDays(user) {
  const cfg = getUserPlanConfig(user)
  return cfg.historyDays || 7
}

/**
 * Kuota Cek Nomor WA Aktif harian (WA Checker)
 * Free: 10/hari · Basic: 100/hari · Lite: 300/hari · Pro+: Unlimited (-1)
 */
export function getDailyWaCheckQuota(user) {
  const isAdm = user?.role === 'admin' || user?.isAdmin === true
  const cfg = getUserPlanConfig(user)
  if (!isAdm && cfg._expired) {
    return { ok: false, remaining: 0, limit: 0, used: 0, message: 'Masa aktif plan sudah habis. Perpanjang plan untuk menggunakan WA Checker.' }
  }
  const plan = cfg._key || 'free'
  let limit = 10
  if (isAdm || ['pro', 'business', 'premium'].includes(plan)) limit = -1
  else if (plan === 'lite') limit = 300
  else if (plan === 'basic') limit = 100

  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1, used: 0 }

  const today = _today()
  const dc = user?.daily_wacheck || {}
  const count = (dc.date === today) ? (dc.count || 0) : 0
  const remaining = Math.max(0, limit - count)
  if (remaining <= 0) {
    return {
      ok: false, remaining: 0, limit, used: count,
      message: `Kuota cek nomor WA harian plan ${cfg.name} sudah habis (${limit} nomor/hari). Reset besok 00:00 WIB atau upgrade ke Pro untuk unlimited.`
    }
  }
  return { ok: true, remaining, limit, used: count }
}

export function incrementDailyWaCheckCount(userId, count = 1) {
  const user = Users.findById(userId)
  if (!user) return
  const today = _today()
  const dc = user.daily_wacheck || {}
  const prev = (dc.date === today) ? (dc.count || 0) : 0
  Users.update(userId, { daily_wacheck: { date: today, count: prev + count } })
}

/**
 * Batas jumlah aturan Auto-Reply Keyword
 * Free/Basic: 0 · Lite: 5 · Pro: 25 · Business/Premium/Admin: Unlimited (-1)
 */
export function getAutoReplyLimit(user) {
  const isAdm = user?.role === 'admin' || user?.isAdmin === true
  if (isAdm) return -1
  const cfg = getUserPlanConfig(user)
  if (cfg._expired) return 0
  const plan = cfg._key || 'free'
  if (['business', 'premium'].includes(plan)) return -1
  if (plan === 'pro') return 25
  if (plan === 'lite') return 5
  return 0
}

/**
 * Kuota Follow / Auto Join Saluran WA harian
 * Free/Basic: 0 · Lite: 5/hari · Pro/Business/Premium/Admin: Unlimited (-1)
 */
export function getDailyChannelJoinQuota(user) {
  const isAdm = user?.role === 'admin' || user?.isAdmin === true
  if (isAdm) return { ok: true, remaining: Infinity, limit: -1, used: 0 }
  const cfg = getUserPlanConfig(user)
  if (cfg._expired) {
    return { ok: false, remaining: 0, limit: 0, used: 0, message: 'Masa aktif plan sudah habis. Perpanjang plan untuk menggunakan fitur Saluran WA.' }
  }
  const plan = cfg._key || 'free'
  let limit = 0
  if (['pro', 'business', 'premium'].includes(plan)) limit = -1
  else if (plan === 'lite') limit = 5

  if (limit === 0) {
    return {
      ok: false, remaining: 0, limit: 0, used: 0,
      message: 'Fitur Auto Join & Follow Saluran WA tersedia mulai paket Lite (5/hari) dan Pro (unlimited).'
    }
  }
  if (limit === -1) return { ok: true, remaining: Infinity, limit: -1, used: 0 }

  const today = _today()
  const dc = user?.daily_channel_join || {}
  const count = (dc.date === today) ? (dc.count || 0) : 0
  const remaining = Math.max(0, limit - count)
  if (remaining <= 0) {
    return {
      ok: false, remaining: 0, limit, used: count,
      message: `Kuota join saluran WA harian plan ${cfg.name} sudah habis (${limit}/hari). Upgrade ke Pro untuk unlimited.`
    }
  }
  return { ok: true, remaining, limit, used: count }
}

export function incrementDailyChannelJoinCount(userId, count = 1) {
  const user = Users.findById(userId)
  if (!user) return
  const today = _today()
  const dc = user.daily_channel_join || {}
  const prev = (dc.date === today) ? (dc.count || 0) : 0
  Users.update(userId, { daily_channel_join: { date: today, count: prev + count } })
}

/**
 * Ringkasan hak akses fitur v3.0 untuk UI frontend
 */
export function getUserCapabilities(user) {
  const cfg = getUserPlanConfig(user)
  const isAdm = user?.role === 'admin' || user?.isAdmin === true
  const has = (f) => isAdm || (!cfg._expired && Array.isArray(cfg.features) && cfg.features.includes(f))
  return {
    planKey: cfg._key || 'free',
    planName: cfg.name || 'Free',
    expired: Boolean(cfg._expired && !isAdm),
    broadcastContact: has('broadcast_contact'),
    media: has('media'),
    spintext: has('spintext'),
    poll: has('poll_broadcast'),
    ptv: has('ptv_broadcast'),
    event: has('event_broadcast'),
    album: has('album_broadcast'),
    antiBannedBasic: has('antibanned_basic'),
    antiBannedShield: has('antibanned_shield'),
    autoReply: has('autoreply'),
    autoReplyLimit: getAutoReplyLimit(user),
    channelJoin: has('channel_join'),
    channelFull: has('channel_full'),
    waCheckQuota: getDailyWaCheckQuota(user),
    channelJoinQuota: getDailyChannelJoinQuota(user)
  }
}

// ── Internal ──────────────────────────────────────────────────────────────────

function _today() {
  // Gunakan zona waktu WIB (Asia/Jakarta, UTC+7)
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) // "YYYY-MM-DD"
}
