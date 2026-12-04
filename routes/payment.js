/**
 * Payment Routes — QRIS plan purchase & callbacks (Paydisini & DQPay)
 */
import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { Users, Config, PaymentsDB } from '../database.js'
import { createQrisPayment, verifyPaydisiniCallback } from '../lib/payment.js'
import { activatePlanForPayment, syncSinglePayment } from '../lib/paymentSync.js'

const router = Router()

// Simpan pending payments di memori untuk fast lookup
// Map: depositId → { userId, planKey, planCfg, gateway, createdAt }
const pendingPayments = new Map()

// Cleanup expired pending payments tiap 30 menit
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000 // 1 jam
  for (const [id, p] of pendingPayments) {
    if (p.createdAt < cutoff) pendingPayments.delete(id)
  }
}, 30 * 60 * 1000)

/**
 * Public Callback / Webhook handler for Paydisini IPN
 * POST /api/payment/callback OR POST /api/payment/paydisini/callback
 */
async function handlePaydisiniCallback(req, res) {
  const rawData = { ...(req.query || {}), ...(typeof req.body === 'object' && req.body !== null ? req.body : {}) }
  const { key, pay_id, unique_code, status, signature } = rawData

  console.log(`[Payment:Callback] Received Paydisini IPN: unique_code=${unique_code}, status=${status}, pay_id=${pay_id}`)

  if (!key || !unique_code || !signature) {
    return res.status(400).json({ success: false, msg: 'Parameter tidak lengkap' })
  }

  const isValid = verifyPaydisiniCallback(key, unique_code, signature)
  if (!isValid) {
    console.warn(`[Payment:Callback] Invalid signature from IPN for unique_code ${unique_code}`)
    return res.status(403).json({ success: false, msg: 'Invalid signature' })
  }

  const statusLower = String(status || '').toLowerCase()

  if (statusLower === 'success' || statusLower === 'paid') {
    const act = activatePlanForPayment(unique_code)
    pendingPayments.delete(unique_code)
    console.log(`[Payment:Callback] IPN activation result for ${unique_code}:`, act.ok ? 'SUCCESS' : act.msg)
  } else if (statusLower === 'canceled' || statusLower === 'failed' || statusLower === 'expired') {
    PaymentsDB.updateByDepositId(unique_code, { status: statusLower })
    pendingPayments.delete(unique_code)
  }

  return res.json({ success: true, msg: 'Callback processed' })
}

router.post('/callback', handlePaydisiniCallback)
router.post('/paydisini/callback', handlePaydisiniCallback)

// ─────────────────────────────────────────────────────────────────────────────
// Authenticated user routes below
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/payment/history
 * Ambil riwayat pembayaran user saat ini
 */
router.get('/history', requireAuth, (req, res) => {
  const payments = PaymentsDB.getByUserId(req.session.userId, 50)
  res.json({ ok: true, payments })
})

/**
 * GET /api/payment/detail/:id
 * Ambil detail satu transaksi pembayaran
 */
router.get('/detail/:id', requireAuth, (req, res) => {
  const payment = PaymentsDB.findById(req.params.id) || PaymentsDB.findByDepositId(req.params.id)
  if (!payment) return res.json({ ok: false, msg: 'Transaksi tidak ditemukan' })
  if (payment.userId !== req.session.userId && !req.session.isAdmin) {
    return res.json({ ok: false, msg: 'Akses ditolak' })
  }
  res.json({ ok: true, payment })
})

/**
 * POST /api/payment/create
 * Body: { planKey: 'basic' | 'lite' | 'pro' | 'business' | 'premium' }
 */
router.post('/create', requireAuth, async (req, res) => {
  const payCfg = Config.getPayment()
  if (payCfg.qrisEnabled === false) {
    return res.json({
      ok: false,
      msg: 'Pembayaran QRIS otomatis sedang dinonaktifkan. Silakan lakukan pemesanan melalui WhatsApp Admin.'
    })
  }

  const { planKey } = req.body
  const validPlans = ['basic', 'lite', 'pro', 'business', 'premium']
  if (!validPlans.includes(planKey))
    return res.json({ ok: false, msg: 'Plan tidak valid' })

  const planCfg = Config.getPlan(planKey)
  if (!planCfg) return res.json({ ok: false, msg: 'Konfigurasi plan tidak ditemukan' })

  const amount = planCfg.price
  if (!amount || amount <= 0)
    return res.json({ ok: false, msg: 'Harga plan tidak valid' })

  const user = Users.findById(req.session.userId)
  const result = await createQrisPayment(amount, `Upgrade Plan ${planCfg.name}`)
  if (!result.ok) return res.json({ ok: false, msg: result.msg })

  // Simpan record ke database Payments
  const newPayment = PaymentsDB.create({
    depositId: result.depositId,
    userId: req.session.userId,
    username: user?.username || 'user',
    userEmail: user?.email || '',
    planKey,
    planName: planCfg.name,
    amount: result.amount || amount,
    fee: result.fee || 0,
    total: result.total || (amount + (result.fee || 0)),
    gateway: result.gateway || 'paydisini',
    status: 'pending',
    qrisUrl: result.qrisUrl || result.qrisBase64 || null,
    qrContent: result.qrContent || null,
    checkoutUrl: result.checkoutUrl || null,
    expiredAt: result.expiredAt || new Date(Date.now() + 30 * 60 * 1000).toISOString()
  })

  // Simpan pending payment di memori
  pendingPayments.set(result.depositId, {
    paymentId: newPayment.id,
    userId: req.session.userId,
    planKey,
    planCfg,
    gateway: result.gateway,
    depositId: result.depositId,
    createdAt: Date.now()
  })

  res.json({
    ok: true,
    paymentId: newPayment.id,
    invoiceNumber: newPayment.invoiceNumber,
    gateway: result.gateway,
    depositId: result.depositId,
    qrisBase64: result.qrisBase64,
    qrisUrl: result.qrisUrl,
    qrContent: result.qrContent,
    checkoutUrl: result.checkoutUrl,
    total: result.total,
    fee: result.fee,
    amount: result.amount,
    expiredAt: result.expiredAt,
    planName: planCfg.name
  })
})

/**
 * GET /api/payment/check?deposit_id=xxx
 */
router.get('/check', requireAuth, async (req, res) => {
  const { deposit_id } = req.query
  if (!deposit_id) return res.json({ ok: false, msg: 'deposit_id wajib' })

  const existingPayment = PaymentsDB.findByDepositId(deposit_id)
  if (!existingPayment) return res.json({ ok: false, msg: 'Transaksi tidak ditemukan' })

  // Validasi pemilik payment atau admin
  if (existingPayment.userId !== req.session.userId && !req.session.isAdmin) {
    return res.json({ ok: false, msg: 'Akses ditolak' })
  }

  // Idempotency: Jika status transaksi sudah sukses dan ada paidAt, langsung kembalikan status aktif
  // tanpa menambah hari berulang-ulang!
  if (existingPayment.status === 'success' && existingPayment.paidAt) {
    return res.json({ ok: true, paid: true, status: 'Success', activated: true, alreadyActivated: true })
  }

  // Sinkronkan langsung dengan gateway
  const syncRes = await syncSinglePayment(deposit_id)
  if (!syncRes.ok) return res.json({ ok: false, msg: syncRes.msg })

  return res.json({
    ok: true,
    paid: Boolean(syncRes.paid),
    status: syncRes.status || 'Pending',
    activated: Boolean(syncRes.activated)
  })
})

export default router
