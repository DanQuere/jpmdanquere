/**
 * Mailer — kirim email OTP & notifikasi plan via Brevo SMTP
 */
import nodemailer from 'nodemailer'
import { Config } from '../database.js'

let _transport = null
let _transportPort = null

function getTransport() {
  const cfg = Config.getSmtp()
  const port = Number(cfg.port) || 2525
  if (_transport && _transportPort === port) return _transport

  _transport = nodemailer.createTransport({
    host: cfg.host || 'smtp-relay.brevo.com',
    port: port,
    secure: port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  })
  _transportPort = port
  return _transport
}

/**
 * Kirim OTP verifikasi registrasi
 */
export async function sendRegisterOtp(to, username, otp) {
  const cfg = Config.getSmtp()
  return getTransport().sendMail({
    from: cfg.from,
    to,
    subject: `${otp} — Kode Verifikasi DANQUERE`,
    html: buildOtpEmail({
      title:   'Verifikasi Akun Baru',
      greeting: `Hai <strong>${username}</strong>,`,
      body:    'Gunakan kode berikut untuk menyelesaikan pendaftaran akun DANQUERE kamu.',
      otp,
      note:    'Kode berlaku selama <strong>10 menit</strong>. Jangan bagikan kode ini ke siapapun.',
      footer:  'Jika kamu tidak mendaftar di DANQUERE, abaikan email ini.'
    })
  })
}

/**
 * Kirim OTP reset password
 */
export async function sendResetOtp(to, username, otp) {
  const cfg = Config.getSmtp()
  return getTransport().sendMail({
    from: cfg.from,
    to,
    subject: `${otp} — Reset Password DANQUERE`,
    html: buildOtpEmail({
      title:   'Reset Password',
      greeting: `Hai <strong>${username}</strong>,`,
      body:    'Gunakan kode berikut untuk mereset password akun DANQUERE kamu.',
      otp,
      note:    'Kode berlaku selama <strong>10 menit</strong>. Jangan bagikan kode ini ke siapapun.',
      footer:  'Jika kamu tidak meminta reset password, abaikan email ini dan akun kamu tetap aman.'
    })
  })
}

/**
 * Kirim reminder plan akan expire (3 hari sebelumnya)
 */
export async function sendPlanReminderEmail(to, username, planName, expiresAt) {
  // Mode hemat kuota: Dinonaktifkan sementara agar kuota harian Brevo Free fokus untuk OTP Register & Reset Password
  return { skipped: true }
}

/**
 * Kirim notifikasi plan sudah expired / di-downgrade ke Free
 */
export async function sendPlanExpiredEmail(to, username, planName) {
  // Mode hemat kuota: Dinonaktifkan sementara agar kuota harian Brevo Free fokus untuk OTP Register & Reset Password
  return { skipped: true }
}

/**
 * Kirim email penawaran / marketing retensi ke user expired atau broadcast
 */
export async function sendMarketingEmail(to, username, { subject, title, body, promoBadge, ctaUrl, ctaLabel, footer }) {
  // Mode hemat kuota: Dinonaktifkan sementara agar kuota harian Brevo Free fokus untuk OTP Register & Reset Password
  return { skipped: true }
}

// ── Template ─────────────────────────────────────────────────────────────────

function buildMarketingEmail({ title, greeting, body, promoBadge, ctaUrl, ctaLabel, footer }) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0b0c16;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b0c16;padding:40px 16px">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#131524;border-radius:18px;border:1px solid #232742;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,0.5)">

        <!-- Header -->
        <tr><td style="background:linear-gradient(135deg,#1d2b56 0%,#0f172a 100%);padding:32px 32px 28px;text-align:center;border-bottom:1px solid #1e293b">
          <div style="font-size:24px;font-weight:900;color:#fff;letter-spacing:-.5px">
            DAN<span style="color:#38bdf8">QUERE</span>
          </div>
          <div style="display:inline-block;margin-top:10px;padding:4px 14px;border-radius:20px;background:rgba(56,189,248,0.15);border:1px solid rgba(56,189,248,0.3);font-size:11px;font-weight:700;color:#38bdf8;text-transform:uppercase;letter-spacing:.05em">
            ${promoBadge || 'OFFICIAL PROMOTION'}
          </div>
          <div style="font-size:18px;font-weight:700;color:#f1f5f9;margin-top:12px;line-height:1.4">${title}</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:32px">
          <p style="margin:0 0 14px;font-size:15px;color:#e2e8f0;font-weight:600">${greeting}</p>
          <div style="margin:0 0 24px;font-size:14px;color:#94a3b8;line-height:1.75">${body}</div>

          <!-- Feature Highlight Box -->
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#1a1d33;border:1px solid #282d4f;border-radius:12px;margin-bottom:28px">
            <tr><td style="padding:16px 20px">
              <div style="font-size:13px;font-weight:700;color:#38bdf8;margin-bottom:10px">Keunggulan Fitur DanQuere yang Menunggumu:</div>
              <div style="font-size:12.5px;color:#cbd5e1;line-height:1.8">
                • <strong>Broadcast Tanpa Batas:</strong> Kirim ke ribuan kontak & grup dalam hitungan detik.<br/>
                • <strong>Sistem Anti-Banned:</strong> Pengaturan delay dinamis & simulasi ketikan manusia.<br/>
                • <strong>Multi-Device Cloud:</strong> Bot berjalan 24/7 di server tanpa perlu HP terus online.<br/>
                • <strong>Harga Terjangkau:</strong> Upgrade paket Basic mulai dari Rp 5.000 saja!
              </div>
            </td></tr>
          </table>

          <!-- CTA Button -->
          <table cellpadding="0" cellspacing="0" style="margin:0 auto 28px">
            <tr><td style="background:linear-gradient(135deg,#0284c7,#2563eb);border-radius:12px;padding:14px 34px;text-align:center;box-shadow:0 6px 20px rgba(37,99,235,0.4)">
              <a href="${ctaUrl}" style="color:#ffffff;font-size:15px;font-weight:800;text-decoration:none;letter-spacing:-.01em;display:inline-block">${ctaLabel}</a>
            </td></tr>
          </table>

          <hr style="border:none;border-top:1px solid #232742;margin:0 0 20px">
          <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.6;text-align:center">${footer}</p>
        </td></tr>

        <!-- Footer -->
        <tr><td style="background:#0a0a14;padding:18px 32px;text-align:center;border-top:1px solid #191c30">
          <p style="margin:0;font-size:11.5px;color:#475569">© 2026 DANQUERE · WhatsApp Automation Platform Profesional</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function buildInfoEmail({ title, greeting, body, ctaUrl, ctaLabel, footer }) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f0f1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f0f1a;padding:40px 16px">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#16162a;border-radius:16px;border:1px solid #2a2a4a;overflow:hidden">

        <!-- Header -->
        <tr><td style="background:linear-gradient(135deg,#1e3a5f,#1a2a5e);padding:28px 32px;text-align:center">
          <div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:-.5px">
            DAN<span style="color:#60a5fa">QUERE</span>
          </div>
          <div style="font-size:13px;color:#93c5fd;margin-top:4px">${title}</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:32px">
          <p style="margin:0 0 6px;font-size:14px;color:#cbd5e1">${greeting}</p>
          <p style="margin:0 0 28px;font-size:14px;color:#94a3b8;line-height:1.7">${body}</p>

          <table cellpadding="0" cellspacing="0" style="margin:0 auto 28px">
            <tr><td style="background:#2563eb;border-radius:10px;padding:12px 28px;text-align:center">
              <a href="${ctaUrl}" style="color:#fff;font-size:14px;font-weight:700;text-decoration:none;letter-spacing:-.01em">${ctaLabel}</a>
            </td></tr>
          </table>

          <hr style="border:none;border-top:1px solid #2a2a4a;margin:0 0 20px">
          <p style="margin:0;font-size:11px;color:#475569;line-height:1.6">${footer}</p>
        </td></tr>

        <!-- Footer -->
        <tr><td style="background:#0f0f1a;padding:16px 32px;text-align:center;border-top:1px solid #1e1e36">
          <p style="margin:0;font-size:11px;color:#374151">© 2026 DANQUERE · Platform Broadcast WhatsApp</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function buildOtpEmail({ title, greeting, body, otp, note, footer }) {
  const digits = String(otp).split('')
  const boxes  = digits.map(d =>
    `<td style="padding:4px"><div style="width:44px;height:56px;background:#1a1a2e;border:1.5px solid #2a2a4a;border-radius:10px;font-size:28px;font-weight:800;color:#60a5fa;font-family:monospace;text-align:center;line-height:56px">${d}</div></td>`
  ).join('')

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f0f1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f0f1a;padding:40px 16px">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#16162a;border-radius:16px;border:1px solid #2a2a4a;overflow:hidden">

        <!-- Header -->
        <tr><td style="background:linear-gradient(135deg,#1e3a5f,#1a2a5e);padding:28px 32px;text-align:center">
          <div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:-.5px">
            DAN<span style="color:#60a5fa">QUERE</span>
          </div>
          <div style="font-size:13px;color:#93c5fd;margin-top:4px">${title}</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:32px">
          <p style="margin:0 0 6px;font-size:14px;color:#cbd5e1">${greeting}</p>
          <p style="margin:0 0 24px;font-size:14px;color:#94a3b8;line-height:1.6">${body}</p>

          <!-- OTP boxes -->
          <table cellpadding="0" cellspacing="0" style="margin:0 auto 24px">
            <tr>${boxes}</tr>
          </table>

          <p style="margin:0 0 24px;font-size:12px;color:#64748b;background:#1e1e36;border:1px solid #2a2a4a;border-radius:8px;padding:10px 14px;line-height:1.6">
            ${note}
          </p>

          <hr style="border:none;border-top:1px solid #2a2a4a;margin:0 0 20px">

          <p style="margin:0;font-size:11px;color:#475569;line-height:1.6">${footer}</p>
        </td></tr>

        <!-- Footer -->
        <tr><td style="background:#0f0f1a;padding:16px 32px;text-align:center;border-top:1px solid #1e1e36">
          <p style="margin:0;font-size:11px;color:#374151">© 2026 DANQUERE · Platform Broadcast WhatsApp</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}
