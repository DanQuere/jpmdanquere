import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { Users, Config, ReferralsDB } from '../database.js'
import { requireGuest } from '../middleware/auth.js'
import { sendRegisterOtp, sendResetOtp } from '../lib/mailer.js'
import {
  savePendingRegister,
  savePendingReset,
  verifyRegisterOtp,
  verifyResetOtp,
  consumeOtp,
  hasPending,
  getOtpMeta,
  resendOtp
} from '../lib/otp-store.js'
import { createChallenge, verifyClickChallenge, verifyCaptchaProof } from '../lib/captcha.js'
import { logUserActivity, getClientIp } from '../lib/activity.js'

const router = Router()

// ── Captcha Verification API ──────────────────────────────────────────────────
const handleCaptchaChallenge = (req, res) => {
  const ip = getClientIp(req)
  const challenge = createChallenge(ip)
  res.setHeader('Content-Type', 'application/json')
  return res.json({ ok: true, ...challenge })
}

const handleCaptchaVerify = (req, res) => {
  const { token } = req.body
  const ip = getClientIp(req)
  const result = verifyClickChallenge(token, ip)
  res.setHeader('Content-Type', 'application/json')
  return res.json(result)
}

router.get('/captcha/challenge', handleCaptchaChallenge)
router.get('/auth/captcha/challenge', handleCaptchaChallenge)
router.post('/captcha/verify', handleCaptchaVerify)
router.post('/auth/captcha/verify', handleCaptchaVerify)


// ── Referral Landing & Check API ─────────────────────────────────────────────
router.get('/ref/:code', (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase()
  if (code) {
    req.session.referralCode = code
    return res.redirect(`/register?ref=${encodeURIComponent(code)}`)
  }
  return res.redirect('/register')
})

router.get('/link/:code', (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase()
  if (code) {
    req.session.referralCode = code
    return res.redirect(`/register?ref=${encodeURIComponent(code)}`)
  }
  return res.redirect('/register')
})

router.get('/auth/check-referral', (req, res) => {
  const code = (req.query.code || '').trim().toUpperCase()
  if (!code) return res.json({ ok: false, msg: 'Kode referral kosong' })
  if (!/^[A-Z0-9]{4,15}$/.test(code)) {
    return res.json({ ok: false, msg: 'Format kode referral tidak valid' })
  }
  const user = Users.findByReferralCode(code)
  if (!user) return res.json({ ok: false, msg: 'Kode referral tidak ditemukan' })
  return res.json({ ok: true, username: user.username, msg: `Kode referral valid dari @${user.username}` })
})

// ── Register ─────────────────────────────────────────────────────────────────

router.get('/register', requireGuest, (req, res) => {
  const refCode = (req.query.ref || req.session?.referralCode || '').trim().toUpperCase()
  let referrerUsername = null
  if (refCode) {
    const referrer = Users.findByReferralCode(refCode)
    if (referrer) {
      referrerUsername = referrer.username
    }
  }
  res.render('register', { error: null, title: 'Register', refCode, referrerUsername, formValues: {} })
})

router.post('/register', requireGuest, async (req, res) => {
  const { username, email, phone, password, confirm, agree_tos, captcha_proof, referral_code } = req.body
  const refCodeInput = (referral_code || req.session?.referralCode || '').trim().toUpperCase()
  const renderErr = e => res.render('register', { error: e, title: 'Register', refCode: refCodeInput, referrerUsername: null, formValues: { username: (username || '').trim(), email: (email || '').trim(), phone: (phone || '').trim() } })

  if (!username || !email || !phone || !password || !confirm) return renderErr('Semua field wajib diisi')
  if (!agree_tos)                                    return renderErr('Anda wajib menyetujui Syarat & Ketentuan untuk membuat akun')
  if (password !== confirm)                          return renderErr('Password tidak cocok')
  if (password.length < 6)                          return renderErr('Password minimal 6 karakter')

  let cleanPhone = String(phone).replace(/[^0-9]/g, '')
  if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.slice(1)
  if (cleanPhone.startsWith('8')) cleanPhone = '62' + cleanPhone
  if (cleanPhone.length < 9 || cleanPhone.length > 16) {
    return renderErr('Nomor WhatsApp / HP tidak valid (contoh: 08123456789 atau 628123456789)')
  }

  // Enforce Anti-Bypass Captcha
  const captchaCheck = verifyCaptchaProof(captcha_proof, getClientIp(req))
  if (!captchaCheck.ok) return renderErr(captchaCheck.message)

  const appCfg = Config.getApp()
  if (!appCfg.registrationOpen) return renderErr('Pendaftaran akun saat ini ditutup oleh administrator.')
  if (appCfg.maintenanceMode)   return renderErr('Aplikasi sedang dalam maintenance.')

  const exists = Users.findByEmailOrUsername(email.trim(), username.trim()) || Users.findByPhone(cleanPhone)
  if (exists) return renderErr('Email, username, atau nomor telepon sudah terdaftar')

  // Validasi Referral Code (jika diisi)
  let referrerUser = null
  let isPotentialFraud = false
  let fraudReason = null
  const clientIp = getClientIp(req)

  if (refCodeInput) {
    referrerUser = Users.findByReferralCode(refCodeInput)
    if (!referrerUser) {
      return renderErr('Kode referral tidak valid atau tidak ditemukan. Kosongkan jika tidak memiliki kode.')
    }

    // Anti Self-Referral: Cek username, email, dan no HP
    if (
      referrerUser.username.toLowerCase() === username.trim().toLowerCase() ||
      referrerUser.email.toLowerCase() === email.trim().toLowerCase() ||
      (referrerUser.phone && referrerUser.phone === cleanPhone)
    ) {
      return renderErr('Anda tidak dapat menggunakan kode referral Anda sendiri!')
    }

    // Deteksi kesamaan IP (Anti-Fraud check)
    const refIp = referrerUser.last_ip || referrerUser.registered_ip
    if (refIp && refIp === clientIp && clientIp !== '127.0.0.1') {
      isPotentialFraud = true
      fraudReason = `Alamat IP pendaftar sama dengan pengundang (${clientIp})`
    }
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const otp = savePendingRegister(email.trim().toLowerCase(), {
    username:        username.trim(),
    email:           email.trim().toLowerCase(),
    phone:           cleanPhone,
    passwordHash,
    referralCode:    referrerUser ? refCodeInput : null,
    referrerId:      referrerUser ? referrerUser.id : null,
    registeredIp:    clientIp,
    isPotentialFraud,
    fraudReason
  })

  try {
    await sendRegisterOtp(email.trim(), username.trim(), otp)
  } catch (err) {
    console.error('[Mailer] Register OTP error:', err.message)
    return renderErr('Gagal mengirim email OTP. Periksa email dan coba lagi.')
  }

  res.redirect(`/verify-otp?email=${encodeURIComponent(email.trim())}&type=register`)
})

// ── Verify OTP (register & reset) ────────────────────────────────────────────

router.get('/verify-otp', requireGuest, (req, res) => {
  const { email, type } = req.query
  if (!email || !['register', 'reset'].includes(type)) return res.redirect('/login')

  const storeType = type === 'register' ? 'reg' : 'reset'
  const meta      = getOtpMeta(storeType, String(email).trim().toLowerCase())
  const flash     = req.session?.otpFlash || null
  if (req.session?.otpFlash) delete req.session.otpFlash

  let error   = flash?.error || null
  const success = flash?.success || null
  if (!meta.exists && !error) {
    error = 'Sesi OTP tidak ditemukan atau sudah kadaluarsa. Kembali dan ulangi proses dari awal.'
  }

  res.render('verify-otp', {
    title: 'Verifikasi OTP',
    email: String(email).trim(),
    type,
    error,
    success,
    otpExists: meta.exists,
    expiresAt: meta.expiresAt,
    cooldownLeftSec: meta.cooldownLeftSec
  })
})

router.post('/verify-otp', requireGuest, async (req, res) => {
  const { email, type, otp } = req.body
  if (!email || !otp || !['register', 'reset'].includes(type)) return res.redirect('/login')

  const cleanEmail = String(email).trim().toLowerCase()
  const redirectBackWithErr = (msg) => {
    req.session.otpFlash = { error: msg }
    return res.redirect(`/verify-otp?email=${encodeURIComponent(cleanEmail)}&type=${encodeURIComponent(type)}`)
  }

  if (type === 'register') {
    const result = verifyRegisterOtp(cleanEmail, otp)
    if (!result.ok) return redirectBackWithErr(result.error)

    consumeOtp('reg', cleanEmail)
    const {
      username,
      email: userEmail,
      phone: userPhone,
      passwordHash,
      referralCode,
      referrerId,
      registeredIp,
      isPotentialFraud,
      fraudReason
    } = result.data

    const clientIp = registeredIp || getClientIp(req)

    const user = Users.create({
      username,
      email: userEmail,
      phone: userPhone || '',
      password: passwordHash,
      referred_by: referrerId || null,
      registered_ip: clientIp
    })

    // Jika mendaftar dengan kode referral valid
    if (referralCode && referrerId) {
      const referrer = Users.findById(referrerId)
      if (referrer) {
        try {
          ReferralsDB.create({
            code: referralCode,
            referrerId: referrer.id,
            referrerUsername: referrer.username,
            refereeId: user.id,
            refereeUsername: user.username,
            refereeEmail: user.email,
            refereePhone: user.phone,
            referrerIp: referrer.last_ip || referrer.registered_ip || '',
            refereeIp: clientIp,
            isPotentialFraud: Boolean(isPotentialFraud),
            fraudReason: fraudReason || null
          })
          logUserActivity(req, referrer.id, `Teman baru terdaftar via referral (${user.username}) — Menunggu Upgrade`, 'success')
          console.log(`[Referral] New referral recorded: ${user.username} registered with code ${referralCode} from ${referrer.username}`)
        } catch (refErr) {
          console.error('[Referral] Error creating referral record:', refErr.message)
        }
      }
    }

    // Set free trial expiry
    const freeCfg  = Config.getPlan('free')
    const freeDays = freeCfg?.durationDays || 0
    if (freeDays > 0) {
      Users.update(user.id, {
        plan_expires_at: new Date(Date.now() + freeDays * 24 * 60 * 60 * 1000).toISOString()
      })
    }

    req.session.userId   = user.id
    req.session.username = user.username
    if (req.session.referralCode) delete req.session.referralCode
    logUserActivity(req, user.id, 'Registrasi Akun Berhasil', 'success')
    return res.redirect('/home')
  }

  if (type === 'reset') {
    const result = verifyResetOtp(cleanEmail, otp)
    if (!result.ok) return redirectBackWithErr(result.error)

    consumeOtp('reset', cleanEmail)
    req.session.resetUserId = result.data.userId
    return res.redirect('/reset-password')
  }
})

// ── Resend OTP ────────────────────────────────────────────────────────────────

router.post('/resend-otp', requireGuest, async (req, res) => {
  const { email, type } = req.body
  if (!email || !['register', 'reset'].includes(type)) return res.redirect('/login')

  const cleanEmail = String(email).trim().toLowerCase()
  const backUrl    = `/verify-otp?email=${encodeURIComponent(cleanEmail)}&type=${encodeURIComponent(type)}`
  const storeType  = type === 'register' ? 'reg' : 'reset'
  const resObj     = resendOtp(storeType, cleanEmail)

  if (!resObj.ok) {
    if (resObj.reason === 'cooldown') {
      req.session.otpFlash = { error: `Mohon tunggu ${resObj.waitSec} detik sebelum mengirim ulang kode OTP.` }
    } else {
      req.session.otpFlash = { error: 'Sesi OTP tidak ditemukan. Kembali dan ulangi proses dari awal.' }
    }
    return res.redirect(backUrl)
  }

  try {
    if (type === 'register') {
      await sendRegisterOtp(cleanEmail, resObj.data.username, resObj.otp)
    } else {
      const user = Users.findById(resObj.data.userId)
      await sendResetOtp(cleanEmail, user?.username || 'Pengguna', resObj.otp)
    }
    req.session.otpFlash = { success: 'Kode OTP baru sudah dikirim ke email kamu.' }
  } catch (err) {
    console.error('[Mailer] Resend OTP error:', err.message)
    req.session.otpFlash = { error: 'Gagal mengirim ulang email. Coba lagi beberapa saat.' }
  }
  return res.redirect(backUrl)
})

// ── Forgot Password ───────────────────────────────────────────────────────────

router.get('/forgot-password', requireGuest, (req, res) => {
  res.render('forgot-password', { error: null, email: '', title: 'Lupa Password' })
})

router.post('/forgot-password', requireGuest, async (req, res) => {
  const { email, captcha_proof } = req.body
  const cleanEmail = (email || '').trim().toLowerCase()
  const renderErr  = e => res.render('forgot-password', { error: e, email: (email || '').trim(), title: 'Lupa Password' })

  if (!cleanEmail) return renderErr('Email wajib diisi')

  // Enforce Anti-Bypass Captcha
  const captchaCheck = verifyCaptchaProof(captcha_proof, getClientIp(req))
  if (!captchaCheck.ok) return renderErr(captchaCheck.message)

  const user = Users.findByEmail(cleanEmail)
  if (!user) {
    return renderErr('Email tersebut tidak terdaftar. Periksa kembali penulisan email akun Anda.')
  }

  const existingMeta = getOtpMeta('reset', cleanEmail)
  if (existingMeta.exists && existingMeta.cooldownLeftSec > 0) {
    req.session.otpFlash = { success: 'Kode OTP sudah dikirim sebelumnya. Silakan cek kotak masuk atau folder spam.' }
    return res.redirect(`/verify-otp?email=${encodeURIComponent(cleanEmail)}&type=reset`)
  }

  const otp = savePendingReset(cleanEmail, user.id)

  try {
    await sendResetOtp(cleanEmail, user.username, otp)
  } catch (err) {
    console.error('[Mailer] Reset OTP error:', err.message)
    consumeOtp('reset', cleanEmail)
    return renderErr('Gagal mengirim email OTP. Periksa email dan coba lagi.')
  }

  req.session.otpFlash = { success: 'Kode OTP telah dikirim ke email kamu. Cek kotak masuk atau folder spam.' }
  res.redirect(`/verify-otp?email=${encodeURIComponent(cleanEmail)}&type=reset`)
})

// ── Reset Password ────────────────────────────────────────────────────────────

router.get('/reset-password', requireGuest, (req, res) => {
  if (!req.session.resetUserId) return res.redirect('/forgot-password')
  res.render('reset-password', { error: null, title: 'Reset Password' })
})

router.post('/reset-password', requireGuest, async (req, res) => {
  const { password, confirm } = req.body
  const renderErr = e => res.render('reset-password', { error: e, title: 'Reset Password' })

  if (!req.session.resetUserId) return res.redirect('/forgot-password')
  if (!password || !confirm)    return renderErr('Semua field wajib diisi')
  if (password !== confirm)     return renderErr('Password tidak cocok')
  if (password.length < 6)      return renderErr('Password minimal 6 karakter')

  const hashed = await bcrypt.hash(password, 10)
  Users.update(req.session.resetUserId, { password: hashed })

  delete req.session.resetUserId
  res.redirect('/login?reset=1')
})

// ── Login ─────────────────────────────────────────────────────────────────────

router.get('/login', (req, res) => {
  if (req.session && req.session.isAdmin) return res.redirect('/admin/dashboard')
  if (req.session && req.session.userId && !req.query.admin_required) return res.redirect('/home')

  let error = null
  let success = req.query.reset === '1' ? 'Password berhasil direset. Silakan masuk.' : null
  if (req.query.admin_required === '1') {
    error = 'Akses Admin Diperlukan. Silakan masuk dengan akun Administrator.'
  }
  res.render('login', { error, success, title: 'Login' })
})

router.post('/login', async (req, res) => {
  const { identifier, password, captcha_proof } = req.body
  const clientIp = getClientIp(req)

  if (!identifier || !password)
    return res.render('login', { error: 'Semua field wajib diisi', success: null, title: 'Login' })

  // Enforce Anti-Bypass Captcha
  const captchaCheck = verifyCaptchaProof(captcha_proof, clientIp)
  if (!captchaCheck.ok) {
    return res.render('login', { error: captchaCheck.message, success: null, title: 'Login' })
  }

  const id = identifier.trim()

  // Check admin credentials
  const adminCfg  = Config.getAdmin()
  const isAdminId = id === adminCfg.username || id === adminCfg.email
  if (isAdminId && adminCfg.passwordHash) {
    const match = await bcrypt.compare(password, adminCfg.passwordHash)
    if (match) {
      req.session.isAdmin      = true
      req.session.adminUsername = adminCfg.username
      const user = Users.findByEmail(adminCfg.email) || Users.findByUsername(adminCfg.username)
      if (user) {
        req.session.userId = user.id
        logUserActivity(req, user.id, 'Login Admin Berhasil', 'success')
      }

      const returnTo = req.session.returnTo || '/admin/dashboard'
      delete req.session.returnTo
      return res.redirect(returnTo)
    }
  }

  // Regular user
  const appCfg = Config.getApp()
  if (appCfg.maintenanceMode)
    return res.render('login', { error: 'Aplikasi sedang dalam maintenance. Silakan coba lagi nanti.', success: null, title: 'Login' })

  const user = Users.findByEmail(id) || Users.findByUsername(id) || Users.findByPhone(id)
  if (!user)
    return res.render('login', { error: 'Email, username, nomor WhatsApp, atau password salah', success: null, title: 'Login' })

  const match = await bcrypt.compare(password, user.password)
  if (!match) {
    logUserActivity(req, user.id, 'Login Gagal (Password salah)', 'failed')
    return res.render('login', { error: 'Email/username atau password salah', success: null, title: 'Login' })
  }

  req.session.userId   = user.id
  req.session.username = user.username
  logUserActivity(req, user.id, 'Login Berhasil', 'success')
  Users.update(user.id, { last_ip: clientIp })

  if (user.role === 'admin' || user.isAdmin === true) {
    req.session.isAdmin      = true
    req.session.adminUsername = user.username
  } else {
    delete req.session.isAdmin
    delete req.session.adminUsername
  }

  const returnTo = req.session.returnTo || '/home'
  delete req.session.returnTo
  res.redirect(returnTo)
})

// ── Logout ────────────────────────────────────────────────────────────────────

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'))
})

export default router
