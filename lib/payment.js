/**
 * Payment Service — Multi-Gateway (Paydisini & DQPay)
 */
import axios from 'axios'
import crypto from 'crypto'
import { Config } from '../database.js'

function getPaymentConfig() {
  const cfg = Config.getPayment()
  const activeGateway = cfg.activeGateway || 'paydisini'
  return {
    activeGateway,
    waNumber: cfg.waNumber || '6282389924037',
    paydisini: {
      apiId: cfg.paydisini?.apiId || '3998',
      apiKey: cfg.paydisini?.apiKey || 'b30dc938b39a8cbca69139d8dde2edca',
      service: cfg.paydisini?.service || '11',
      validTime: Number(cfg.paydisini?.validTime) || 1800,
      typeFee: Number(cfg.paydisini?.typeFee) || 1
    },
    dqpay: {
      apiUrl: cfg.dqpay?.apiUrl || cfg.apiUrl || 'https://dqpay.danquere.cloud',
      apiKey: cfg.dqpay?.apiKey || cfg.apiKey || '',
      secretKey: cfg.dqpay?.secretKey || cfg.secretKey || ''
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. PAYDISINI INTEGRATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Buat transaksi QRIS baru via Paydisini
 */
export async function createPaydisiniPayment(amount, description = 'Upgrade Plan') {
  const cfg = getPaymentConfig().paydisini
  const unique_code = 'DQ' + Date.now().toString().slice(-6) + Math.floor(Math.random() * 1000).toString().padStart(3, '0')
  const service = String(cfg.service || '11')
  const amountStr = String(Math.round(amount))
  const valid_time = String(cfg.validTime || 1800)
  const note = (description || 'Upgrade Plan Danquere').slice(0, 50)
  const type_fee = String(cfg.typeFee || 1)

  // Signature formula: md5(key + unique_code + service + amount + valid_time + 'NewTransaction')
  const signature = crypto
    .createHash('md5')
    .update(cfg.apiKey + unique_code + service + amountStr + valid_time + 'NewTransaction')
    .digest('hex')

  const postData = new URLSearchParams({
    key: cfg.apiKey,
    request: 'new',
    unique_code,
    service,
    amount: amountStr,
    valid_time,
    note,
    type_fee,
    signature
  })

  try {
    const res = await fetch('https://api.paydisini.co.id/v1/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: postData.toString()
    })

    const data = await res.json()
    if (!data || !data.success || !data.data) {
      console.error('[Payment:Paydisini] Error response:', data)
      return { ok: false, msg: data?.msg || 'Gagal membuat QRIS Paydisini' }
    }

    const item = data.data
    return {
      ok: true,
      gateway: 'paydisini',
      depositId: item.unique_code || unique_code,
      payId: item.pay_id,
      qrisBase64: null,
      qrisUrl: item.qrcode_url || null,
      qrContent: item.qr_content || null,
      checkoutUrl: item.checkout_url || null,
      total: Number(item.amount || amount),
      fee: Number(item.fee || 0),
      amount: Number(item.balance || amount),
      expiredAt: item.expired ? new Date(item.expired.replace(' ', 'T') + '+07:00').toISOString() : new Date(Date.now() + Number(valid_time) * 1000).toISOString()
    }
  } catch (err) {
    console.error('[Payment:Paydisini] Network error:', err.message)
    return { ok: false, msg: 'Gagal terhubung ke gateway Paydisini: ' + err.message }
  }
}

/**
 * Cek status transaksi via Paydisini
 */
export async function checkPaydisiniPaymentStatus(uniqueCode) {
  const cfg = getPaymentConfig().paydisini
  const signature = crypto
    .createHash('md5')
    .update(cfg.apiKey + uniqueCode + 'StatusTransaction')
    .digest('hex')

  const postData = new URLSearchParams({
    key: cfg.apiKey,
    request: 'status',
    unique_code: uniqueCode,
    signature
  })

  try {
    const res = await fetch('https://api.paydisini.co.id/v1/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: postData.toString()
    })

    const data = await res.json()
    if (!data || !data.success || !data.data) {
      return { ok: false, msg: data?.msg || 'Gagal mengecek status Paydisini' }
    }

    const item = data.data
    const rawStatus = (item.status || '').trim()
    const paid = rawStatus.toLowerCase() === 'success'

    let normalizedStatus = 'Pending'
    if (paid) normalizedStatus = 'Success'
    else if (rawStatus.toLowerCase() === 'canceled' || rawStatus.toLowerCase() === 'failed') normalizedStatus = 'Failed'
    else if (rawStatus.toLowerCase() === 'expired') normalizedStatus = 'Expired'

    return {
      ok: true,
      gateway: 'paydisini',
      status: normalizedStatus,
      rawStatus,
      paid
    }
  } catch (err) {
    console.error('[Payment:Paydisini] Status error:', err.message)
    return { ok: false, msg: 'Gagal mengecek status Paydisini: ' + err.message }
  }
}

/**
 * Validasi signature Callback Paydisini
 */
export function verifyPaydisiniCallback(key, uniqueCode, signature) {
  const cfg = getPaymentConfig().paydisini
  if (key !== cfg.apiKey) return false
  const expected = crypto
    .createHash('md5')
    .update(cfg.apiKey + uniqueCode + 'CallbackStatus')
    .digest('hex')
  return signature === expected
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. DQPAY INTEGRATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Buat QRIS deposit via DQPay
 */
export async function createDQPayPayment(amount, description = 'Upgrade Plan') {
  const cfg = getPaymentConfig().dqpay
  const orderId = 'ORD-' + Date.now()

  try {
    const { data, status } = await axios.post(
      `${cfg.apiUrl}/api/payment/create-qris`,
      {
        amount: Number(amount),
        description,
        orderId
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': cfg.apiKey
        },
        timeout: 15000,
        validateStatus: () => true
      }
    )

    if (status !== 200 || !data || !data.success) {
      console.error(`[Payment:DQPay] API HTTP ${status}:`, JSON.stringify(data))
      return { ok: false, msg: data?.message || data?.msg || 'Gagal membuat pembayaran QRIS DQPay' }
    }

    return {
      ok: true,
      gateway: 'dqpay',
      depositId: data.transactionId || orderId,
      qrisBase64: data.qrImageBase64 || null,
      qrisUrl: null,
      paymentUrl: null,
      total: Number(data.amount || amount),
      fee: 0,
      amount: Number(data.amount || amount),
      expiredAt: data.expiredAt || null
    }
  } catch (e) {
    console.error('[Payment:DQPay] Network error:', e.message)
    return { ok: false, msg: 'Gagal membuat koneksi ke gateway DQPay: ' + e.message }
  }
}

/**
 * Cek status deposit via DQPay
 */
export async function checkDQPayPaymentStatus(depositId) {
  const cfg = getPaymentConfig().dqpay

  try {
    const { data, status } = await axios.get(
      `${cfg.apiUrl}/api/payment/status/${encodeURIComponent(depositId)}`,
      {
        headers: {
          'X-Api-Key': cfg.apiKey
        },
        timeout: 15000,
        validateStatus: () => true
      }
    )

    if (status !== 200 || !data || !data.success) {
      console.error(`[Payment:DQPay] Status check HTTP ${status}:`, JSON.stringify(data))
      return { ok: false, msg: data?.message || data?.msg || 'Gagal mengecek status pembayaran DQPay' }
    }

    const item = data.data || data
    const rawStatus = (item.status || '').toUpperCase()
    const paid = rawStatus === 'PAID' || rawStatus === 'SUCCESS'

    let normalizedStatus = 'Pending'
    if (paid) normalizedStatus = 'Success'
    else if (rawStatus === 'FAILED') normalizedStatus = 'Failed'
    else if (rawStatus === 'EXPIRED') normalizedStatus = 'Expired'

    return {
      ok: true,
      gateway: 'dqpay',
      status: normalizedStatus,
      rawStatus,
      paid
    }
  } catch (e) {
    console.error('[Payment:DQPay] Network error checking status:', e.message)
    return { ok: false, msg: 'Gagal mengecek status DQPay: ' + e.message }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. UNIFIED EXPORTS (AUTO DISPATCH BERDASARKAN ACTIVE GATEWAY)
// ─────────────────────────────────────────────────────────────────────────────

export async function createQrisPayment(amount, description = 'Upgrade Plan') {
  const { activeGateway } = getPaymentConfig()
  if (activeGateway === 'paydisini') {
    return await createPaydisiniPayment(amount, description)
  }
  return await createDQPayPayment(amount, description)
}

export async function checkPaymentStatus(depositId, gatewayHint) {
  const { activeGateway } = getPaymentConfig()
  const gateway = gatewayHint || (depositId.startsWith('DQ') ? 'paydisini' : activeGateway)

  if (gateway === 'paydisini') {
    return await checkPaydisiniPaymentStatus(depositId)
  }
  return await checkDQPayPaymentStatus(depositId)
}
