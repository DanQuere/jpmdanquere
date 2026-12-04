import { Router } from 'express'
import bcrypt from 'bcryptjs'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { Users, ContactsDB, Templates, BroadcastHistory, Blacklist, Scheduled, AutoReplyDB } from '../database.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

import { requireAuth } from '../middleware/auth.js'
import { connectUser, disconnectUser, stopBot, startBot, restartBot, getStatus, getSession, clearSession, getGroups, getGroupDetail, getGroupMembers, broadcastToGroups, broadcastToContacts, isBroadcasting, pauseBroadcast, resumeBroadcast, stopBroadcast, getBroadcastStatus, continueBroadcastSession, startAutoBC, stopAutoBC, pauseAutoBC, resumeAutoBC, getAutoBCStatus, postStory, getAllBotsStatus, stopBotById, startBotById, restartBotById, disconnectBotById, updateBotSettingsById, extractInviteCode, clearGroupsCache, getPublicBotsMonitoringData, checkWhatsAppNumbers, getSubscribedChannels, joinChannelsByLinks, postToChannel, fetchChannelMessages, reactToChannelMessage } from '../bot/manager.js'
import { uploadToTop4top, uploadToVyDrive } from '../lib/top4top.js'
import { checkFeature, getDailyQuota, checkBotLimit, getHistoryDays, getUserPlanConfig, getDailySearchQuota, incrementDailySearchCount, getDailyHidetagQuota, getDailyStoryQuota, getAutoReplyLimit, getUserCapabilities } from '../lib/plan.js'
import { logUserActivity, clearUserActivities } from '../lib/activity.js'

const router = Router()

// ── Public Routes (Dapat diakses publik tanpa login) ─────────────────────────
router.get('/public/bots', (req, res) => {
  try {
    const data = getPublicBotsMonitoringData()
    res.json({ ok: true, ...data })
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message, total: 0, online: 0, offline: 0, bots: [] })
  }
})

router.use(requireAuth)

// ── Media Upload via VyDrive (https://vydrive.zone.id) ───────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
})

router.post('/upload/media', upload.single('file'), async (req, res) => {
  if (!req.file) return res.json({ ok: false, message: 'File tidak ditemukan' })
  try {
    const ext = path.extname(req.file.originalname) || ''
    const safeFilename = `media_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`

    // 1. Upload ke VyDrive (direct permanent stream URL)
    const vydriveResult = await uploadToVyDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'permanent')
    if (!vydriveResult.ok || !vydriveResult.url) {
      console.warn('[Upload] VyDrive error, detail:', vydriveResult.error)
      return res.json({ ok: false, message: 'Gagal upload ke VyDrive: ' + (vydriveResult.error || 'Unknown error') })
    }

    // 2. Salinan lokal sebagai cadangan
    const uploadsDir = path.join(__dirname, '..', 'public', 'uploads', 'media')
    await fs.promises.mkdir(uploadsDir, { recursive: true }).catch(() => {})
    const filePath = path.join(uploadsDir, safeFilename)
    await fs.promises.writeFile(filePath, req.file.buffer).catch(() => {})
    const localUrl = `/uploads/media/${safeFilename}`

    res.json({
      ok: true,
      url: vydriveResult.url,
      directUrl: vydriveResult.directUrl || vydriveResult.url,
      downloadUrl: vydriveResult.downloadUrl,
      localUrl,
      filename: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size
    })
  } catch (err) {
    console.error('[Upload] Error saving media:', err)
    res.json({ ok: false, message: 'Gagal mengunggah file: ' + err.message })
  }
})

// ---- Bot ----

router.get('/bot/status', (req, res) => {
  const status = getStatus(req.session.userId)
  const sess   = getSession(req.session.userId)
  const bot    = Users.getActiveBot(req.session.userId)
              || Users.getStoppedBot(req.session.userId)
  res.json({
    status,
    method:      sess?.method || bot?.method || 'pairing',
    pairingCode: sess?.pairingCode || null,
    qr:          sess?.qr || null,
    phone:       bot?.phone || null,
    sessionId:   bot?.sessionId || null
  })
})

router.post('/bot/connect', async (req, res) => {
  const { phone, method } = req.body
  const connMethod = (method === 'qr') ? 'qr' : 'pairing'

  let clean = ''
  if (connMethod === 'pairing') {
    if (!phone) return res.json({ ok: false, message: 'Nomor telepon wajib diisi untuk pairing code' })

    clean = phone.replace(/\D/g, '')
    if (clean.startsWith('0')) {
      clean = '62' + clean.slice(1)
    } else if (!clean.startsWith('62') && clean.startsWith('8')) {
      clean = '62' + clean
    }
    if (clean.length < 11 || !clean.startsWith('62')) {
      return res.json({ ok: false, message: 'Nomor tidak valid. Contoh: 08123456789 atau 628123456789' })
    }
  } else {
    // QR Code method - optional phone
    if (phone) {
      clean = phone.replace(/\D/g, '')
      if (clean.startsWith('0')) clean = '62' + clean.slice(1)
      else if (!clean.startsWith('62') && clean.startsWith('8')) clean = '62' + clean
    }
  }

  // Cek batas bot sesuai plan
  const user = Users.findById(req.session.userId)
  const botLimit = checkBotLimit(user)
  if (!botLimit.ok) return res.json({ ok: false, message: botLimit.message })

  const result = await connectUser(req.session.userId, clean, connMethod)
  res.json(result)
})

router.post('/bot/disconnect', async (req, res) => {
  await disconnectUser(req.session.userId)
  res.json({ ok: true })
})

router.post('/bot/stop', async (req, res) => {
  const result = await stopBot(req.session.userId)
  res.json(result)
})

router.post('/bot/start', async (req, res) => {
  const user = Users.findById(req.session.userId)
  const cfg  = getUserPlanConfig(user)
  if (cfg._expired) return res.json({ ok: false, message: 'Plan expired. Upgrade atau perpanjang plan untuk menjalankan bot.' })
  const result = await startBot(req.session.userId)
  res.json(result)
})

router.post('/bot/restart', async (req, res) => {
  const user = Users.findById(req.session.userId)
  const cfg  = getUserPlanConfig(user)
  if (cfg._expired) return res.json({ ok: false, message: 'Plan expired. Upgrade atau perpanjang plan untuk menjalankan bot.' })
  const result = await restartBot(req.session.userId)
  res.json(result)
})

router.post('/bot/session/clear', async (req, res) => {
  const result = await clearSession(req.session.userId)
  res.json(result)
})

// ── Per-bot routes (multi-bot untuk Pro plan) ──────────────────────────────────

/** Ambil daftar semua bot user */
router.get('/bots', (req, res) => {
  const bots = getAllBotsStatus(req.session.userId)
  res.json({ ok: true, bots })
})

router.post('/bots/:sessionId/stop', async (req, res) => {
  const result = await stopBotById(req.session.userId, req.params.sessionId)
  res.json(result)
})

router.post('/bots/:sessionId/start', async (req, res) => {
  const user = Users.findById(req.session.userId)
  const cfg  = getUserPlanConfig(user)
  if (cfg._expired) return res.json({ ok: false, message: 'Plan expired. Upgrade atau perpanjang plan untuk menjalankan bot.' })
  const result = await startBotById(req.session.userId, req.params.sessionId)
  res.json(result)
})

router.post('/bots/:sessionId/restart', async (req, res) => {
  const user = Users.findById(req.session.userId)
  const cfg  = getUserPlanConfig(user)
  if (cfg._expired) return res.json({ ok: false, message: 'Plan expired. Upgrade atau perpanjang plan untuk menjalankan bot.' })
  const result = await restartBotById(req.session.userId, req.params.sessionId)
  res.json(result)
})

router.post('/bots/:sessionId/disconnect', async (req, res) => {
  const result = await disconnectBotById(req.session.userId, req.params.sessionId)
  res.json(result)
})

router.post('/bots/:sessionId/settings', async (req, res) => {
  const settings = req.body || {}
  const result = await updateBotSettingsById(req.session.userId, req.params.sessionId, settings)
  res.json(result)
})

// ── Groups ────────────────────────────────────────────────────────────────────

router.get('/groups', async (req, res) => {
  const refresh = req.query.refresh === '1'
  const result  = await getGroups(req.session.userId, refresh)
  res.json(result)
})

router.get('/groups/broadcast/status', (req, res) => {
  res.json({ broadcasting: isBroadcasting(req.session.userId) })
})

router.get('/groups/:jid/detail', async (req, res) => {
  const jid    = decodeURIComponent(req.params.jid)
  const result = await getGroupDetail(req.session.userId, jid)
  res.json(result)
})

router.post('/groups/broadcast', async (req, res) => {
  const {
    jids, message, delay, delayMax, mediaType, mediaUrl, mediaFilename, hidetag,
    pollName, pollOptions, pollMultiple,
    eventName, eventDesc, eventStartTime, eventEndTime, eventLocation,
    albumItems, useSpintext, antiBannedMode, simulateTyping, batchRest, batchSize, batchRestSec, warmUp
  } = req.body
  const delayMinMs = parseInt(delay, 10) * 1000 || 3000
  const delayMaxMs = parseInt(delayMax, 10) * 1000 || delayMinMs
  const result = await broadcastToGroups(req.session.userId, jids, message, delayMinMs, {
    mediaType: mediaType || 'text',
    mediaUrl:  mediaUrl  || null,
    mediaFilename: mediaFilename || 'file',
    delayMin: delayMinMs,
    delayMax: delayMaxMs,
    broadcastType: 'group',
    hidetag: Boolean(hidetag),
    pollName, pollOptions, pollMultiple: Boolean(pollMultiple),
    eventName, eventDesc, eventStartTime, eventEndTime, eventLocation,
    albumItems,
    useSpintext: Boolean(useSpintext),
    antiBannedMode: antiBannedMode || 'none',
    simulateTyping: Boolean(simulateTyping),
    batchRest: Boolean(batchRest),
    batchSize: parseInt(batchSize, 10) || 15,
    batchRestSec: parseInt(batchRestSec, 10) || 40,
    warmUp: Boolean(warmUp)
  })
  res.json(result)
})

router.get('/user/quotas', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  const planCfg = getUserPlanConfig(user)
  const hidetagQuota = getDailyHidetagQuota(user)
  const storyQuota = getDailyStoryQuota(user)
  const msgQuota = getDailyQuota(user)
  const capabilities = getUserCapabilities(user)
  res.json({
    ok: true,
    plan: planCfg._key || 'free',
    planName: planCfg.name || 'Free',
    hidetag: hidetagQuota,
    story: storyQuota,
    messages: msgQuota,
    capabilities
  })
})

// ── Contacts ──────────────────────────────────────────────────────────────────

router.get('/contacts', (req, res) => {
  res.json({ ok: true, contacts: ContactsDB.getByUserId(req.session.userId) })
})

router.post('/contacts/import', async (req, res) => {
  const { groupJid } = req.body
  if (!groupJid) return res.json({ ok: false, message: 'groupJid wajib diisi' })
  const result = await getGroupMembers(req.session.userId, groupJid)
  if (!result.ok) return res.json(result)
  const mapped = result.members.map(m => ({
    jid:             m.jid,
    phone:           m.phone,              // null for @lid
    name:            m.phone || '?',       // fallback untuk @lid
    admin:           m.admin,
    isLid:           m.isLid || false,
    sourceGroup:     groupJid,
    sourceGroupName: result.groupName,
  }))
  const { added, skipped } = ContactsDB.upsertMany(req.session.userId, mapped)
  const lidCount = mapped.filter(m => m.isLid).length
  res.json({ ok: true, added, skipped, total: mapped.length, lidCount, groupName: result.groupName })
})

router.post('/contacts/add-manual', (req, res) => {
  const { numbers, sourceName } = req.body
  if (!Array.isArray(numbers) || numbers.length === 0) {
    return res.status(400).json({ ok: false, message: 'Daftar nomor tidak boleh kosong' })
  }
  const cleanList = []
  const seen = new Set()
  for (let num of numbers) {
    let clean = String(num || '').replace(/\D/g, '')
    if (clean.length === 13 && (clean.startsWith('16') || clean.startsWith('17') || clean.startsWith('18'))) continue
    if (clean.startsWith('08')) clean = '62' + clean.slice(1)
    else if (clean.startsWith('8') && clean.length >= 9 && clean.length <= 13) clean = '62' + clean
    if (clean.length < 9 || clean.length > 16) continue
    if (/^(\d)+$/.test(clean)) continue
    if (seen.has(clean)) continue
    seen.add(clean)
    cleanList.push({
      jid: clean + '@s.whatsapp.net',
      phone: clean,
      name: '+' + clean,
      admin: null,
      isLid: false,
      sourceGroup: null,
      sourceGroupName: sourceName || 'Input / File Upload'
    })
  }

  if (cleanList.length === 0) {
    return res.status(400).json({ ok: false, message: 'Tidak ada nomor telepon valid yang ditemukan' })
  }

  const { added, skipped } = ContactsDB.upsertMany(req.session.userId, cleanList)
  res.json({ ok: true, added, skipped, total: cleanList.length })
})

router.delete('/contacts/clear', (req, res) => {
  ContactsDB.clearByUserId(req.session.userId)
  res.json({ ok: true })
})

router.delete('/contacts/:jid', (req, res) => {
  ContactsDB.remove(req.session.userId, decodeURIComponent(req.params.jid))
  res.json({ ok: true })
})

router.get('/contacts/broadcast/status', (req, res) => {
  res.json({ broadcasting: isBroadcasting(req.session.userId) })
})

router.post('/contacts/broadcast', async (req, res) => {
  const {
    jids, message, delay, delayMax, mediaType, mediaUrl, mediaFilename,
    pollName, pollOptions, pollMultiple,
    eventName, eventDesc, eventStartTime, eventEndTime, eventLocation,
    albumItems, useSpintext, antiBannedMode, simulateTyping, batchRest, batchSize, batchRestSec, warmUp
  } = req.body
  if (!Array.isArray(jids) || jids.length === 0) {
    return res.status(400).json({ ok: false, message: 'Pilih atau masukkan minimal 1 nomor target' })
  }
  const sanitizedJids = jids.map(j => {
    let clean = String(j || '').trim()
    if (!clean) return null
    if (clean.includes('@s.whatsapp.net') || clean.includes('@g.us') || clean.includes('@lid')) return clean
    clean = clean.replace(/\D/g, '')
    if (clean.startsWith('08')) clean = '62' + clean.slice(1)
    else if (clean.startsWith('8') && clean.length >= 9 && clean.length <= 13) clean = '62' + clean
    if (clean.length < 8) return null
    return clean + '@s.whatsapp.net'
  }).filter(Boolean)

  if (sanitizedJids.length === 0) {
    return res.status(400).json({ ok: false, message: 'Tidak ada nomor target valid untuk dikirim' })
  }

  const delayMinMs = parseInt(delay, 10) * 1000 || 3000
  const delayMaxMs = parseInt(delayMax, 10) * 1000 || delayMinMs
  const result = await broadcastToContacts(req.session.userId, sanitizedJids, message, delayMinMs, {
    mediaType: mediaType || 'text',
    mediaUrl:  mediaUrl  || null,
    mediaFilename: mediaFilename || 'file',
    delayMin: delayMinMs,
    delayMax: delayMaxMs,
    broadcastType: 'contact',
    pollName, pollOptions, pollMultiple: Boolean(pollMultiple),
    eventName, eventDesc, eventStartTime, eventEndTime, eventLocation,
    albumItems,
    useSpintext: Boolean(useSpintext),
    antiBannedMode: antiBannedMode || 'none',
    simulateTyping: Boolean(simulateTyping),
    batchRest: Boolean(batchRest),
    batchSize: parseInt(batchSize, 10) || 15,
    batchRestSec: parseInt(batchRestSec, 10) || 40,
    warmUp: Boolean(warmUp)
  })
  res.json(result)
})

// ── WA Number Checker (Bulk Filter Nomor Aktif) ──────────────────────────────
router.post('/contacts/check-wa', async (req, res) => {
  const { numbers } = req.body
  const result = await checkWhatsAppNumbers(req.session.userId, numbers)
  res.json(result)
})

// ── Templates ─────────────────────────────────────────────────────────────────

router.get('/templates', (req, res) => {
  res.json({ ok: true, templates: Templates.getByUserId(req.session.userId) })
})

router.post('/templates', (req, res) => {
  const { name, message, mediaType, mediaUrl, mediaFilename } = req.body
  if (!name?.trim()) return res.json({ ok: false, message: 'Nama template wajib diisi' })
  const t = Templates.create(req.session.userId, {
    name: name.trim(),
    message: message || '',
    mediaType: mediaType || 'text',
    mediaUrl:  mediaUrl  || null,
    mediaFilename: mediaFilename || null,
  })
  res.json({ ok: true, template: t })
})

router.delete('/templates/:id', (req, res) => {
  Templates.remove(req.session.userId, req.params.id)
  res.json({ ok: true })
})

// ── WA Story / Status ─────────────────────────────────────────────────────────

router.post('/story/post', async (req, res) => {
  const { mediaType, mediaUrl, caption, bgColor, targetGroupJids } = req.body
  const result = await postStory(req.session.userId, {
    mediaType:       mediaType  || 'text',
    mediaUrl:        mediaUrl   || null,
    caption:         caption    || '',
    bgColor:         bgColor    || '#000000',
    targetGroupJids: Array.isArray(targetGroupJids) ? targetGroupJids : [],
  })
  res.json(result)
})

// ── Auto Broadcast ────────────────────────────────────────────────────────────

router.get('/autobc/status', (req, res) => {
  res.json(getAutoBCStatus(req.session.userId))
})

router.post('/autobc/start', (req, res) => {
  // Plan check dilakukan di dalam startAutoBC (bot/manager.js)
  const { jids, message, delayMin, delayMax, cycleDelay, type, mediaType, mediaUrl, mediaFilename } = req.body
  const result = startAutoBC(req.session.userId, {
    jids, message,
    delayMin:   parseInt(delayMin,   10) || 10000,
    delayMax:   parseInt(delayMax,   10) || 20000,
    cycleDelay: parseInt(cycleDelay, 10) || 0,
    type:       type || 'group',
    mediaType:  mediaType || 'text',
    mediaUrl:   mediaUrl  || null,
    mediaFilename: mediaFilename || null,
  })
  res.json(result)
})

router.post('/autobc/stop', (req, res) => {
  res.json(stopAutoBC(req.session.userId))
})

router.post('/autobc/pause', (req, res) => {
  res.json(pauseAutoBC(req.session.userId))
})

router.post('/autobc/resume', (req, res) => {
  res.json(resumeAutoBC(req.session.userId))
})

// ── Broadcast Status & Controls ───────────────────────────────────────────────

router.get('/broadcast/status', (req, res) => {
  res.json(getBroadcastStatus(req.session.userId))
})

router.post('/broadcast/pause', (req, res) => {
  res.json(pauseBroadcast(req.session.userId))
})

router.post('/broadcast/resume', (req, res) => {
  res.json(resumeBroadcast(req.session.userId))
})

router.post('/broadcast/stop', (req, res) => {
  res.json(stopBroadcast(req.session.userId))
})

router.post('/broadcast/continue/:id', async (req, res) => {
  const result = await continueBroadcastSession(req.session.userId, req.params.id)
  res.json(result)
})

router.post('/broadcast/continue', async (req, res) => {
  const { id } = req.body
  if (!id) return res.json({ ok: false, message: 'ID riwayat broadcast wajib disertakan' })
  const result = await continueBroadcastSession(req.session.userId, id)
  res.json(result)
})

// ── Broadcast History ─────────────────────────────────────────────────────────

router.get('/broadcast/history', (req, res) => {
  const userHist    = Users.findById(req.session.userId)
  const historyDays = getHistoryDays(userHist)
  const cutoff      = new Date(Date.now() - historyDays * 24 * 60 * 60 * 1000)
  const limit       = parseInt(req.query.limit, 10) || 100
  let history       = BroadcastHistory.getByUserId(req.session.userId, limit)
    .filter(h => new Date(h.createdAt) >= cutoff)

  const active = getBroadcastStatus(req.session.userId)
  if (active && active.active && active.historyId) {
    const idx = history.findIndex(h => h.id === active.historyId)
    if (idx !== -1) {
      history[idx] = {
        ...history[idx],
        status: active.status || (active.paused ? 'paused' : 'running'),
        sent: active.sent ?? history[idx].sent,
        failed: active.failed ?? history[idx].failed,
        total: active.total ?? history[idx].total,
      }
    }
  }

  res.json({ ok: true, history, historyDays, activeBroadcast: active })
})

router.delete('/broadcast/history/:id', (req, res) => {
  BroadcastHistory.remove(req.session.userId, req.params.id)
  res.json({ ok: true })
})

router.delete('/broadcast/history', (req, res) => {
  BroadcastHistory.clearByUserId(req.session.userId)
  res.json({ ok: true })
})

// ── Blacklist ─────────────────────────────────────────────────────────────────

router.get('/blacklist', (req, res) => {
  res.json({ ok: true, blacklist: Blacklist.getByUserId(req.session.userId) })
})

router.post('/blacklist', (req, res) => {
  // Cek fitur blacklist sesuai plan
  const userBl = Users.findById(req.session.userId)
  const fcBl   = checkFeature(userBl, 'blacklist')
  if (!fcBl.ok) return res.json({ ok: false, message: fcBl.message })

  const { jid, name, type } = req.body
  if (!jid) return res.json({ ok: false, message: 'JID wajib diisi' })
  const added = Blacklist.add(req.session.userId, { jid, name, type })
  res.json({ ok: true, added })
})

router.delete('/blacklist', (req, res) => {
  const { jid } = req.body
  if (!jid) return res.json({ ok: false, message: 'JID wajib diisi' })
  const removed = Blacklist.remove(req.session.userId, jid)
  res.json({ ok: true, removed })
})

// ── Scheduled Broadcast ───────────────────────────────────────────────────────

router.get('/schedule', (req, res) => {
  const list = Scheduled.getByUserId(req.session.userId)
    .filter(s => s.status === 'pending')
    .sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt))
  res.json({ ok: true, schedules: list })
})

router.post('/schedule', (req, res) => {
  // Cek fitur schedule sesuai plan
  const userSched = Users.findById(req.session.userId)
  const fcSched   = checkFeature(userSched, 'schedule')
  if (!fcSched.ok) return res.json({ ok: false, message: fcSched.message })

  const { jids, message, scheduledAt, type, mediaType, mediaUrl, mediaFilename, delay } = req.body
  if (!jids?.length) return res.json({ ok: false, message: 'Pilih minimal 1 target' })
  if (!message?.trim() && !mediaUrl) return res.json({ ok: false, message: 'Pesan atau media wajib diisi' })
  if (!scheduledAt) return res.json({ ok: false, message: 'Waktu jadwal wajib diisi' })
  const at = new Date(scheduledAt)
  if (isNaN(at.getTime()) || at <= new Date()) return res.json({ ok: false, message: 'Waktu harus di masa mendatang' })

  const s = Scheduled.create(req.session.userId, {
    jids, message: message || '', scheduledAt: at.toISOString(),
    type: type || 'group', delay: parseInt(delay, 10) || 3,
    mediaType: mediaType || 'text', mediaUrl: mediaUrl || null, mediaFilename: mediaFilename || null,
  })
  res.json({ ok: true, schedule: s })
})

router.delete('/schedule/:id', (req, res) => {
  Scheduled.remove(req.session.userId, req.params.id)
  res.json({ ok: true })
})

// ---- Profile ----

router.post('/profile/avatar/upload', upload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) return res.json({ ok: false, message: 'File gambar tidak ditemukan' })
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg']
    if (!allowed.includes(req.file.mimetype)) {
      return res.json({ ok: false, message: 'Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF' })
    }

    const result = await uploadToVyDrive(req.file.buffer, req.file.originalname, req.file.mimetype)
    if (!result.ok || !result.url) {
      return res.json({ ok: false, message: result.error || 'Gagal mengupload gambar ke VyDrive' })
    }

    Users.update(req.session.userId, { avatar: result.url })
    res.json({ ok: true, avatar: result.url, message: 'Foto profil berhasil diperbarui' })
  } catch (err) {
    res.json({ ok: false, message: err.message || 'Terjadi kesalahan saat mengunggah foto profil' })
  }
})

router.post('/profile/avatar/url', (req, res) => {
  try {
    const { avatarUrl } = req.body
    if (!avatarUrl || typeof avatarUrl !== 'string') {
      return res.json({ ok: false, message: 'URL gambar tidak valid' })
    }
    const cleanUrl = avatarUrl.trim()
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      return res.json({ ok: false, message: 'URL gambar harus diawali dengan http:// atau https://' })
    }

    Users.update(req.session.userId, { avatar: cleanUrl })
    res.json({ ok: true, avatar: cleanUrl, message: 'Foto profil berhasil diperbarui' })
  } catch (err) {
    res.json({ ok: false, message: err.message || 'Terjadi kesalahan saat memperbarui URL foto' })
  }
})

router.delete('/profile/avatar', (req, res) => {
  try {
    Users.update(req.session.userId, { avatar: null })
    res.json({ ok: true, message: 'Foto profil berhasil dihapus' })
  } catch (err) {
    res.json({ ok: false, message: err.message || 'Terjadi kesalahan saat menghapus foto' })
  }
})

router.post('/profile/update', (req, res) => {
  const { username, email, phone, avatar } = req.body
  if (!username || !email) return res.json({ ok: false, message: 'Semua field wajib diisi' })

  const exists = Users.findByEmailOrUsernameExcept(email, username, req.session.userId)
  if (exists) return res.json({ ok: false, message: 'Email atau username sudah digunakan' })

  let cleanPhone = ''
  if (phone) {
    cleanPhone = String(phone).replace(/[^0-9]/g, '')
    if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.slice(1)
    if (cleanPhone.startsWith('8')) cleanPhone = '62' + cleanPhone
  }

  const updatePayload = {
    username: username.trim(),
    email: email.trim().toLowerCase(),
    phone: cleanPhone
  }
  if (avatar !== undefined) updatePayload.avatar = avatar || null

  Users.update(req.session.userId, updatePayload)
  req.session.username = username.trim()
  logUserActivity(req, req.session.userId, 'Update Data Profil', 'success')
  res.json({ ok: true })
})

router.post('/profile/password', async (req, res) => {
  const { current, newpass, confirm } = req.body
  if (!current || !newpass || !confirm)
    return res.json({ ok: false, message: 'Semua field wajib diisi' })
  if (newpass !== confirm)
    return res.json({ ok: false, message: 'Password baru tidak cocok' })
  if (newpass.length < 6)
    return res.json({ ok: false, message: 'Password minimal 6 karakter' })

  const user  = Users.findById(req.session.userId)
  const match = await bcrypt.compare(current, user.password)
  if (!match) {
    logUserActivity(req, req.session.userId, 'Ganti Password Gagal (Password lama salah)', 'failed')
    return res.json({ ok: false, message: 'Password saat ini salah' })
  }

  const hashed = await bcrypt.hash(newpass, 10)
  Users.update(req.session.userId, { password: hashed })
  logUserActivity(req, req.session.userId, 'Ganti Password Berhasil', 'success')
  res.json({ ok: true })
})

router.delete('/profile/activities', (req, res) => {
  clearUserActivities(req.session.userId)
  logUserActivity(req, req.session.userId, 'Hapus Riwayat Aktivitas', 'success')
  res.json({ ok: true, message: 'Riwayat aktivitas berhasil dibersihkan' })
})

router.get('/profile/export', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.status(404).json({ ok: false, message: 'User tidak ditemukan' })

  const safeUser = { ...user }
  delete safeUser.password
  delete safeUser.passwordHash

  const contacts = ContactsDB.getByUserId(req.session.userId) || []
  const broadcasts = BroadcastHistory.getByUserId(req.session.userId) || []

  const backupData = {
    exportedAt: new Date().toISOString(),
    platform: 'DANQUERE',
    user: safeUser,
    bots: user.bots || [],
    contactsCount: contacts.length,
    broadcastsCount: broadcasts.length,
    contacts,
    broadcasts
  }

  const filename = `danquere-backup-${user.username}-${new Date().toISOString().slice(0, 10)}.json`
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(JSON.stringify(backupData, null, 2))
})

router.post('/profile/sessions/revoke-others', (req, res) => {
  logUserActivity(req, req.session.userId, 'Keluar Dari Perangkat Lain', 'success', 'Sesi login perangkat lain telah dihentikan')
  res.json({ ok: true, message: 'Sesi perangkat lain berhasil dihentikan' })
})

// ── Group Finder (Search WhatsApp Groups) ────────────────────────────────────

router.get('/group-finder/status', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })
  res.json({ ok: true, quota: getDailySearchQuota(user) })
})

router.get('/group-finder/search', async (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  const q = (req.query.q || '').trim()
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20))
  const country = (req.query.country || 'id').toLowerCase() === 'global' ? 'global' : 'id'

  if (!q) {
    return res.json({ ok: false, message: 'Kata kunci pencarian tidak boleh kosong' })
  }

  // Cek kuota harian
  const quota = getDailySearchQuota(user)
  if (!quota.ok) {
    return res.json({ ok: false, quotaExceeded: true, message: quota.message, quota })
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)

    const apiRes = await fetch(`https://linkgroup-eta.vercel.app/api/group/search?q=${encodeURIComponent(q)}&limit=${limit}&country=${country}`, {
      signal: controller.signal
    })
    clearTimeout(timeout)

    const data = await apiRes.json()

    if (!data.success && !Array.isArray(data.groups)) {
      return res.json({ ok: false, message: data.error || 'Gagal mengambil data grup dari server API' })
    }

    // Catat penggunaan kuota
    incrementDailySearchCount(user.id)
    const updatedUser = Users.findById(user.id)
    const newQuota = getDailySearchQuota(updatedUser)

    res.json({
      ok: true,
      query: q,
      country,
      total: data.total || (data.groups || []).length,
      groups: data.groups || [],
      quota: newQuota
    })
  } catch (err) {
    res.json({ ok: false, message: 'Gagal menghubungi server pencarian grup: ' + err.message })
  }
})

router.get('/group-finder/random', async (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  const q = (req.query.q || 'komunitas').trim()
  const count = Math.min(50, Math.max(1, parseInt(req.query.count, 10) || 12))
  const country = (req.query.country || 'id').toLowerCase() === 'global' ? 'global' : 'id'

  const quota = getDailySearchQuota(user)
  if (!quota.ok) {
    return res.json({ ok: false, quotaExceeded: true, message: quota.message, quota })
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)

    const apiRes = await fetch(`https://linkgroup-eta.vercel.app/api/group/random?q=${encodeURIComponent(q)}&count=${count}&country=${country}`, {
      signal: controller.signal
    })
    clearTimeout(timeout)

    const data = await apiRes.json()

    if (!data.success && !Array.isArray(data.groups)) {
      return res.json({ ok: false, message: data.error || 'Gagal mengambil data grup acak' })
    }

    incrementDailySearchCount(user.id)
    const updatedUser = Users.findById(user.id)
    const newQuota = getDailySearchQuota(updatedUser)

    res.json({
      ok: true,
      query: q,
      country,
      total: (data.groups || []).length,
      groups: data.groups || [],
      quota: newQuota
    })
  } catch (err) {
    res.json({ ok: false, message: 'Gagal menghubungi server pencarian grup: ' + err.message })
  }
})

router.post('/group-finder/join', async (req, res) => {
  const { sessionId, link } = req.body
  if (!link) return res.json({ ok: false, message: 'Link grup wajib disertakan' })

  const code = extractInviteCode(link)
  if (!code) return res.json({ ok: false, message: 'Link WhatsApp tidak valid' })

  const user = Users.findById(req.session.userId)
  if (!user) return res.json({ ok: false, message: 'User tidak ditemukan' })

  // Ambil bot session
  let bot = null
  if (sessionId) {
    bot = (user.bots || []).find(b => b.sessionId === sessionId && b.status === 'connected')
  } else {
    bot = Users.getActiveBot(user.id)
  }

  if (!bot) {
    return res.json({ ok: false, message: 'Tidak ada bot WhatsApp yang sedang terhubung' })
  }

  const sess = getSession(user.id)
  if (!sess?.sock || sess.status !== 'connected') {
    return res.json({ ok: false, message: 'Bot WhatsApp belum siap / sedang terputus' })
  }

  try {
    let inviteInfo = null
    try {
      inviteInfo = await sess.sock.groupGetInviteInfo(code)
    } catch (e) {
      const eMsg = (e?.message || String(e || '')).toLowerCase()
      if (eMsg.includes('400') || eMsg.includes('bad request') || eMsg.includes('invalid') || eMsg.includes('404') || eMsg.includes('not found') || eMsg.includes('gone') || eMsg.includes('410')) {
        return res.json({
          ok: false,
          invalid: true,
          message: 'Tautan grup ini sudah tidak valid atau telah direset oleh admin grup. Silakan coba cari tautan grup yang lain.'
        })
      }
    }

    const subject = inviteInfo?.subject || 'Grup WhatsApp'
    const groupJid = await sess.sock.groupAcceptInvite(code)
    clearGroupsCache(bot.sessionId)

    res.json({
      ok: true,
      message: `Berhasil bergabung ke grup "${subject}"`,
      subject,
      groupJid: groupJid || inviteInfo?.id || code,
      size: inviteInfo?.size || inviteInfo?.participants?.length || 0
    })
  } catch (err) {
    const errMsg = (err?.message || String(err || '')).toLowerCase()

    if (errMsg.includes('409') || errMsg.includes('already')) {
      return res.json({ ok: true, already: true, message: 'Bot sudah berada di dalam grup ini' })
    }
    if (errMsg.includes('400') || errMsg.includes('bad request') || errMsg.includes('invalid') || errMsg.includes('bad-request')) {
      return res.json({
        ok: false,
        invalid: true,
        message: 'Tautan grup tidak valid atau sudah kadaluarsa/hangus. Silakan coba cari tautan grup yang lain.'
      })
    }
    if (errMsg.includes('404') || errMsg.includes('not found') || errMsg.includes('gone') || errMsg.includes('410')) {
      return res.json({
        ok: false,
        invalid: true,
        message: 'Grup WhatsApp tidak ditemukan atau link sudah kadaluarsa. Silakan pilih grup lainnya.'
      })
    }
    if (errMsg.includes('401') || errMsg.includes('403') || errMsg.includes('not-authorized') || errMsg.includes('forbidden')) {
      return res.json({
        ok: false,
        message: 'Grup ini memerlukan persetujuan admin untuk bergabung, atau bot dibatasi.'
      })
    }
    if (errMsg.includes('full') || errMsg.includes('overlimit')) {
      return res.json({
        ok: false,
        message: 'Kapasitas anggota grup WhatsApp ini sudah penuh.'
      })
    }

    res.json({
      ok: false,
      invalid: true,
      message: 'Tautan grup tidak valid atau kadaluarsa. Silakan coba cari tautan grup yang lain.'
    })
  }
})

// ── Auto-Reply Keyword 24/7 (Lite: 5, Pro: 25, Business/Premium: Unlimited) ──

router.get('/autoreply', (req, res) => {
  const user = Users.findById(req.session.userId)
  const rules = AutoReplyDB.getByUserId(req.session.userId)
  const limit = getAutoReplyLimit(user)
  const cap = getUserCapabilities(user)
  res.json({ ok: true, rules, limit, enabledFeature: cap.autoReply })
})

router.post('/autoreply', (req, res) => {
  const user = Users.findById(req.session.userId)
  const fc = checkFeature(user, 'autoreply')
  if (!fc.ok) return res.json({ ok: false, message: fc.message })

  const limit = getAutoReplyLimit(user)
  const existing = AutoReplyDB.getByUserId(req.session.userId)
  if (limit !== -1 && existing.length >= limit) {
    return res.json({
      ok: false,
      message: `Batas aturan Auto-Reply paket Anda sudah penuh (${existing.length}/${limit}). Upgrade ke Pro (25 aturan) atau Business (Unlimited).`
    })
  }

  const { keyword, matchType, scope, response, cooldownSec } = req.body
  if (!keyword || !String(keyword).trim()) return res.json({ ok: false, message: 'Kata kunci wajib diisi' })
  if (!response || !String(response).trim()) return res.json({ ok: false, message: 'Pesan balasan wajib diisi' })

  const rule = AutoReplyDB.add(req.session.userId, { keyword, matchType, scope, response, cooldownSec })
  res.json({ ok: true, rule })
})

router.patch('/autoreply/:id', (req, res) => {
  const user = Users.findById(req.session.userId)
  const fc = checkFeature(user, 'autoreply')
  if (!fc.ok) return res.json({ ok: false, message: fc.message })

  const updated = AutoReplyDB.update(req.session.userId, req.params.id, req.body || {})
  if (!updated) return res.json({ ok: false, message: 'Aturan auto-reply tidak ditemukan' })
  res.json({ ok: true, rule: updated })
})

router.delete('/autoreply/:id', (req, res) => {
  const removed = AutoReplyDB.remove(req.session.userId, req.params.id)
  if (!removed) return res.json({ ok: false, message: 'Aturan tidak ditemukan' })
  res.json({ ok: true })
})

// ── Saluran / WhatsApp Channel Manager (Lite: Join, Pro+: Full Post & React) ─

router.get('/channels', async (req, res) => {
  const user = Users.findById(req.session.userId)
  const cap = getUserCapabilities(user)
  const result = await getSubscribedChannels(req.session.userId)
  res.json({ ...result, capabilities: cap })
})

router.post('/channels/join', async (req, res) => {
  const { links } = req.body
  const result = await joinChannelsByLinks(req.session.userId, links)
  res.json(result)
})

router.post('/channels/post', async (req, res) => {
  const { channelJid, mediaType, message, mediaUrl, pollName, pollOptions, pollMultiple } = req.body
  const result = await postToChannel(req.session.userId, channelJid, {
    mediaType, message, mediaUrl, pollName, pollOptions, pollMultiple: Boolean(pollMultiple)
  })
  res.json(result)
})

router.get('/channels/:jid/messages', async (req, res) => {
  const result = await fetchChannelMessages(req.session.userId, decodeURIComponent(req.params.jid), req.query.count || 10)
  res.json(result)
})

router.post('/channels/react', async (req, res) => {
  const { channelJid, serverId, emoji } = req.body
  const result = await reactToChannelMessage(req.session.userId, channelJid, serverId, emoji)
  res.json(result)
})

export default router
