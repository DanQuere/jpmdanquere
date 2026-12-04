/**
 * OTP Store — in-memory dengan TTL 10 menit
 * Menyimpan pending registrasi & pending reset password
 */

const OTP_TTL_MS = 10 * 60 * 1000   // 10 menit
const MAX_ATTEMPTS = 5

// Map key → { type, data, otp, attempts, expiresAt }
const store = new Map()

// Cleanup expired setiap 5 menit
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of store) {
    if (v.expiresAt < now) store.delete(k)
  }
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
  store.set(`reg:${email.toLowerCase()}`, {
    type:      'register',
    data:      userData,
    otp,
    attempts:  0,
    expiresAt: Date.now() + OTP_TTL_MS
  })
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
  store.set(`reset:${email.toLowerCase()}`, {
    type:      'reset',
    data:      { userId },
    otp,
    attempts:  0,
    expiresAt: Date.now() + OTP_TTL_MS
  })
  return otp
}

/**
 * Verifikasi OTP registrasi
 * @returns {{ ok: true, data } | { ok: false, error: string }}
 */
export function verifyRegisterOtp(email, inputOtp) {
  const entry = store.get(`reg:${email.toLowerCase()}`)
  return _verify(entry, inputOtp, `reg:${email.toLowerCase()}`)
}

/**
 * Verifikasi OTP reset password
 * @returns {{ ok: true, data } | { ok: false, error: string }}
 */
export function verifyResetOtp(email, inputOtp) {
  const entry = store.get(`reset:${email.toLowerCase()}`)
  return _verify(entry, inputOtp, `reset:${email.toLowerCase()}`)
}

/**
 * Hapus entry (setelah berhasil diproses)
 */
export function consumeOtp(type, email) {
  store.delete(`${type}:${email.toLowerCase()}`)
}

/**
 * Kirim ulang OTP — regenerasi kode tanpa hapus data pending
 * @returns {{ otp, data } | null}
 */
export function resendOtp(type, email) {
  const key   = `${type}:${email.toLowerCase()}`
  const entry = store.get(key)
  if (!entry) return null

  const otp      = generateOtp()
  entry.otp      = otp
  entry.attempts = 0
  entry.expiresAt = Date.now() + OTP_TTL_MS
  return { otp, data: entry.data }
}

/**
 * Cek apakah pending registrasi/reset ada (untuk resend)
 */
export function hasPending(type, email) {
  const entry = store.get(`${type}:${email.toLowerCase()}`)
  return entry && entry.expiresAt > Date.now()
}

// ── Internal ────────────────────────────────────────────────────────────────

function _verify(entry, inputOtp, key) {
  if (!entry)                        return { ok: false, error: 'Kode OTP tidak ditemukan atau sudah kadaluarsa. Minta kode baru.' }
  if (entry.expiresAt < Date.now())  { store.delete(key); return { ok: false, error: 'Kode OTP sudah kadaluarsa. Minta kode baru.' } }
  if (entry.attempts >= MAX_ATTEMPTS) return { ok: false, error: 'Terlalu banyak percobaan. Minta kode baru.' }

  entry.attempts++
  if (entry.otp !== String(inputOtp).trim()) {
    return { ok: false, error: `Kode OTP salah. Sisa percobaan: ${MAX_ATTEMPTS - entry.attempts}` }
  }

  return { ok: true, data: entry.data }
}
