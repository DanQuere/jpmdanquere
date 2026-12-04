/**
 * Payment Sync & Auto-Reconciliation Worker
 * Menyelaraskan status pembayaran di Danquere dengan gateway (Paydisini & DQPay) secara otomatis
 */
import { PaymentsDB, Users, Config, ReferralsDB } from '../database.js'
import { checkPaymentStatus } from './payment.js'

/**
 * Aktivasi plan user berdasarkan transaksi pembayaran (Idempotent & Thread-Safe)
 * Menjamin tidak akan menambah hari berulang kali bila dipanggil berkali-kali.
 */
export function activatePlanForPayment(depositId, opts = {}) {
  const payment = PaymentsDB.findByDepositId(depositId)
  if (!payment) {
    console.warn(`[PaymentActivation] Transaksi ${depositId} tidak ditemukan`)
    return { ok: false, msg: 'Transaksi tidak ditemukan' }
  }

  // Idempotency check: jika status sudah success dan sudah ada paidAt, jangan dobel aktivasi!
  if (payment.status === 'success' && payment.paidAt && !opts.force) {
    return { ok: true, alreadyActivated: true, payment }
  }

  const userId = payment.userId
  if (!userId) {
    console.warn(`[PaymentActivation] Transaksi ${depositId} tidak memiliki userId`)
    return { ok: false, msg: 'User ID tidak valid' }
  }

  const user = Users.findById(userId)
  if (!user) {
    console.warn(`[PaymentActivation] User ${userId} untuk deposit ${depositId} tidak ditemukan`)
    return { ok: false, msg: 'User tidak ditemukan' }
  }

  const planKey = payment.planKey || 'basic'
  const planCfg = Config.getPlan(planKey)
  const durationDays = planCfg?.durationDays || 30

  // Hitung tanggal kedaluwarsa baru:
  // Jika user saat ini memiliki plan aktif dengan expiry di masa depan, perpanjang dari tanggal itu.
  // Jika free atau sudah expired, perpanjang dari sekarang.
  const now = Date.now()
  const baseTime = (user.plan_expires_at && new Date(user.plan_expires_at).getTime() > now)
    ? new Date(user.plan_expires_at).getTime()
    : now
  const plan_expires_at = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString()

  // Update user
  Users.update(user.id, {
    plan: planKey,
    plan_expires_at,
    plan_reminder_sent: false
  })

  // Update payment status
  const paidAt = payment.paidAt || new Date().toISOString()
  const updatedPayment = PaymentsDB.updateByDepositId(depositId, {
    status: 'success',
    paidAt
  })

  console.log(`[PaymentActivation] Sukses! User ${user.username} (${user.id}) diupgrade ke ${planKey.toUpperCase()} hingga ${plan_expires_at} (Deposit: ${depositId})`)

  try {
    ReferralsDB.processRefereeUpgrade(user.id, planKey)
  } catch (refErr) {
    console.error('[Referral] Error in payment activation upgrade:', refErr.message)
  }

  return {
    ok: true,
    upgraded: true,
    user: Users.findById(userId),
    payment: updatedPayment,
    planKey,
    plan_expires_at
  }
}

/**
 * Sinkronisasi satu pembayaran dengan gateway
 */
export async function syncSinglePayment(depositId) {
  const payment = PaymentsDB.findByDepositId(depositId)
  if (!payment) return { ok: false, msg: 'Transaksi tidak ditemukan' }

  // Sudah sukses, tidak perlu dicek ulang kecuali force
  if (payment.status === 'success' && payment.paidAt) {
    return { ok: true, status: 'success', paid: true, payment }
  }

  const gateway = payment.gateway || (depositId.startsWith('DQ') ? 'paydisini' : 'dqpay')
  const res = await checkPaymentStatus(depositId, gateway)
  if (!res.ok) {
    return { ok: false, msg: res.msg || 'Gagal query gateway', payment }
  }

  if (res.paid) {
    const actResult = activatePlanForPayment(depositId)
    return { ok: true, status: 'success', paid: true, activated: true, ...actResult }
  } else if (res.status === 'Failed' || res.status === 'Canceled') {
    const st = res.status.toLowerCase()
    PaymentsDB.updateByDepositId(depositId, { status: st })
    return { ok: true, status: st, paid: false }
  } else if (res.status === 'Expired') {
    PaymentsDB.updateByDepositId(depositId, { status: 'expired' })
    return { ok: true, status: 'expired', paid: false }
  }

  return { ok: true, status: payment.status, paid: false, rawStatus: res.rawStatus }
}

/**
 * Sinkronkan semua transaksi pending dan transaksi expired dalam 48 jam terakhir
 */
export async function syncAllPendingPayments() {
  if (Config.getPayment().qrisEnabled === false) {
    return { totalChecked: 0, successCount: 0, failedCount: 0, expiredCount: 0, disabled: true }
  }

  const all = PaymentsDB.getAll()
  const now = Date.now()
  const cutoff48h = now - 48 * 60 * 60 * 1000

  // Ambil transaksi yang perlu dicek:
  // 1. Status 'pending'
  // 2. Status 'expired' yang dibuat dalam 48 jam terakhir dan belum ada paidAt
  const toCheck = all.filter(p => {
    const st = (p.status || '').toLowerCase()
    const createdMs = p.createdAt ? new Date(p.createdAt).getTime() : 0
    if (st === 'pending') return true
    if (st === 'expired' && !p.paidAt && createdMs >= cutoff48h) return true
    return false
  })

  let successCount = 0
  let failedCount = 0
  let expiredCount = 0

  for (const p of toCheck) {
    try {
      const res = await syncSinglePayment(p.depositId)
      if (res.paid && res.activated) {
        successCount++
      } else if (res.status === 'failed' || res.status === 'canceled') {
        failedCount++
      } else if (res.status === 'expired') {
        expiredCount++
      }
      // Jeda 250ms agar tidak membebani API gateway
      await new Promise(r => setTimeout(r, 250))
    } catch (err) {
      console.error(`[PaymentSync] Error syncing ${p.depositId}:`, err.message)
    }
  }

  return {
    totalChecked: toCheck.length,
    successCount,
    failedCount,
    expiredCount
  }
}

/**
 * Jalankan background sync worker
 */
let _syncInterval = null
export function startPaymentSyncWorker(intervalMs = 30000) {
  if (_syncInterval) return
  console.log(`[PaymentSync] Worker aktif (berjalan setiap ${Math.round(intervalMs / 1000)} detik) ✓`)

  // Jalankan pertama kali 5 detik setelah server start
  setTimeout(() => {
    syncAllPendingPayments().catch(e => console.error('[PaymentSync:Init] Error:', e.message))
  }, 5000)

  _syncInterval = setInterval(async () => {
    try {
      const res = await syncAllPendingPayments()
      if (res.successCount > 0) {
        console.log(`[PaymentSync:Worker] Berhasil menyinkronkan ${res.successCount} transaksi terbayar!`)
      }
    } catch (e) {
      console.error('[PaymentSync:Worker] Error:', e.message)
    }
  }, intervalMs)
}
