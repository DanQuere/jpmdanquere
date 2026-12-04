process.env.TZ = 'Asia/Jakarta'

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Process:unhandledRejection]', reason?.message || reason)
})

import express from 'express'
import { createServer } from 'http'
import { Server as SocketIO } from 'socket.io'
import session from 'express-session'
import FileStore from 'session-file-store'
import path from 'path'
import { fileURLToPath } from 'url'
import { initDatabase, Scheduled, Users, PaymentsDB } from './database.js'
import { sendPlanReminderEmail, sendPlanExpiredEmail } from './lib/mailer.js'
import { MarketingService } from './lib/marketing.js'
import { resumeAllSessions, broadcastToGroups, broadcastToContacts, forceDisconnectAllBots, cleanDeadAndOrphanedSessions } from './bot/manager.js'
import { startPaymentSyncWorker } from './lib/paymentSync.js'
import { setIO } from './socket.js'
import router from './routes/index.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)

const app              = express()
const httpServer       = createServer(app)
const SessionFileStore = FileStore(session)

// Init DB
initDatabase()

// View engine
app.set('view engine', 'ejs')
app.set('views', path.join(__dirname, 'views'))

// Static
app.use(express.static(path.join(__dirname, 'public')))

// Body parsing
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// Session middleware (dibuat terpisah agar bisa dipakai socket.io juga)
const sessionMiddleware = session({
  store: new SessionFileStore({
    path:    './sessions_store',
    ttl:     7 * 24 * 60 * 60,
    retries: 0,
    logFn:   () => {}
  }),
  secret:            process.env.SESSION_SECRET || 'danquere-secret',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    maxAge:   7 * 24 * 60 * 60 * 1000,
    httpOnly: true
  }
})

app.use(sessionMiddleware)

// Routes
app.use('/', router)

// 404
app.use((req, res) => {
  res.status(404).render('404', { title: '404 — Halaman Tidak Ditemukan' })
})

// ── Socket.io ──────────────────────────────────────────────────────────────
const io = new SocketIO(httpServer, {
  cors: { origin: '*' }
})

// Beri socket.io akses ke session Express
io.engine.use(sessionMiddleware)

io.on('connection', (socket) => {
  const userId = socket.request.session?.userId
  if (!userId) {
    socket.disconnect(true)
    return
  }
  // Setiap user masuk room privat mereka sendiri
  socket.join(`user:${userId}`)
})

setIO(io)

// Resume sesi setelah IO siap
resumeAllSessions().catch(() => {})

// ── Scheduled Broadcast Cron ────────────────────────────────────────────────
setInterval(async () => {
  try {
    const now  = new Date()
    const pending = Scheduled.getAll().filter(s => s.status === 'pending' && new Date(s.scheduledAt) <= now)
    for (const s of pending) {
      Scheduled.markDone(s.id)
      try {
        if (s.type === 'group') {
          broadcastToGroups(s.userId, s.jids, s.message, s.delay * 1000, {
            mediaType: s.mediaType || 'text', mediaUrl: s.mediaUrl || null, mediaFilename: s.mediaFilename || null
          })
        } else {
          broadcastToContacts(s.userId, s.jids, s.message, 3000, 6000, {
            mediaType: s.mediaType || 'text', mediaUrl: s.mediaUrl || null, mediaFilename: s.mediaFilename || null
          })
        }
        console.log(`[Scheduler] Executed scheduled broadcast ${s.id} for user ${s.userId}`)
      } catch (err) {
        console.error(`[Scheduler] Failed to run schedule ${s.id}:`, err.message)
      }
    }
  } catch (err) {
    console.error('[Scheduler] Error:', err.message)
  }
}, 30000) // check every 30s

// ── Plan Expiry & Reminder Cron ─────────────────────────────────────────────
// Cek setiap jam:
//   1. Kirim reminder email 3 hari sebelum plan expire (1x, tandai reminder_sent_at)
//   2. Downgrade ke Free bila plan sudah lewat masa aktif
setInterval(async () => {
  try {
    const now    = new Date()
    const in3d   = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
    const users  = Users.getAll()

    for (const u of users) {
      if (u.plan === 'free' || !u.plan_expires_at) continue
      const exp = new Date(u.plan_expires_at)

      // ── Reminder: kirim 1x saat sisa ≤ 3 hari ──
      if (!u.plan_reminder_sent && exp > now && exp <= in3d) {
        try {
          await sendPlanReminderEmail(u.email, u.username, u.plan, u.plan_expires_at)
          Users.update(u.id, { plan_reminder_sent: true })
          console.log(`[PlanReminder] Reminder dikirim ke ${u.email} (plan ${u.plan}, exp ${u.plan_expires_at})`)
        } catch (e) {
          console.error(`[PlanReminder] Gagal kirim ke ${u.email}:`, e.message)
        }
      }

      // ── Downgrade bila sudah expired ──
      if (exp <= now) {
        const oldPlan = u.plan
        Users.update(u.id, { plan: 'free', plan_expires_at: null, plan_reminder_sent: false })
        console.log(`[PlanExpiry] User ${u.username} (${u.id}) downgraded ${oldPlan} → Free`)
        // Stop & hapus semua sesi bot user yang expired
        try { await forceDisconnectAllBots(u.id) } catch (e) {
          console.error(`[PlanExpiry] Gagal stop bot user ${u.id}:`, e.message)
        }
        try {
          await sendPlanExpiredEmail(u.email, u.username, oldPlan)
        } catch (e) {
          console.error(`[PlanExpiry] Gagal kirim expired email ke ${u.email}:`, e.message)
        }
      }
    }

    // ── Auto-expire pending payments yang sudah lewat batas waktu ──
    try {
      PaymentsDB.autoExpire()
    } catch (e) {
      console.error('[Payments:AutoExpire] Error:', e.message)
    }
  } catch (err) {
    console.error('[PlanExpiry] Error:', err.message)
  }
}, 5 * 60 * 1000) // tiap 5 menit

// ── Marketing: Otomatis kirim email retensi (Dinonaktifkan sementara: Mode Hemat Kuota Brevo Free) ──
/*
setTimeout(() => {
  MarketingService.runRetentionRoutine().catch(e => console.error('[Marketing:Routine] Error:', e.message))
}, 20000)

setInterval(() => {
  MarketingService.runRetentionRoutine().catch(e => console.error('[Marketing:Routine] Error:', e.message))
}, 3 * 60 * 60 * 1000)
*/

// ── Auto-clear sesi putus > 7 hari & folder orphaned ──────────────────────
// Dijalankan 30 detik setelah startup, lalu berkala setiap 12 jam
setTimeout(() => {
  cleanDeadAndOrphanedSessions({ maxInactiveDays: 7 })
    .then(r => console.log(`[AutoClear] Sesi kadaluarsa & orphaned dibersihkan: ${r.totalDeleted} folder (${r.orphanedDeleted} orphaned, ${r.inactiveDeleted} inactive >7 hari)`))
    .catch(e => console.error('[AutoClear:Routine] Error:', e.message))
}, 30000)

setInterval(() => {
  cleanDeadAndOrphanedSessions({ maxInactiveDays: 7 })
    .then(r => console.log(`[AutoClear] Sesi kadaluarsa & orphaned dibersihkan (rutin): ${r.totalDeleted} folder`))
    .catch(e => console.error('[AutoClear:Routine] Error:', e.message))
}, 12 * 60 * 60 * 1000)

// ── Auto Payment Sync Worker (Paydisini & DQPay) ──────────────────────────
startPaymentSyncWorker(30000)

const PORT = process.env.PORT || 5000
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[Server] Running on http://0.0.0.0:${PORT}`)
})
