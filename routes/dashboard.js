import { Router } from 'express'
import { Users, Config, AdsDB, PaymentsDB, ContactsDB, BroadcastHistory, ReferralsDB, AutoReplyDB, generateReferralCode } from '../database.js'
import { requireAuth } from '../middleware/auth.js'
import { getStatus, getSession, getAllBotsStatus } from '../bot/manager.js'
import { getUserPlanConfig, getDailySearchQuota, getUserCapabilities } from '../lib/plan.js'
import { getUserActivities, getClientIp, parseUserAgent } from '../lib/activity.js'

const router = Router()
router.use(requireAuth)

router.get('/home', (req, res) => {
  const user      = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')
  const allBots   = getAllBotsStatus(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const planCfg   = getUserPlanConfig(user)
  const ads       = AdsDB.getActive()
  const broadcasts = BroadcastHistory.getByUserId(req.session.userId, 1000) || []
  const totalSent = broadcasts.reduce((acc, h) => acc + (Number(h.sent) || 0), 0)
  const contacts   = ContactsDB.getByUserId(req.session.userId) || []
  const contactsCount = contacts.length
  const connectedBotsCount = allBots.filter(b => b.status === 'connected').length
  const searchQuota = getDailySearchQuota(user)
  const referralStats = ReferralsDB.getStats(user.id)
  res.render('home', {
    title: 'Dashboard', user, activeBot, botStatus, page: 'home',
    planName:           planCfg.name || 'Free',
    planKey:            planCfg._key || 'free',
    planExpired:        planCfg._expired || false,
    planExpiresAt:      user?.plan_expires_at || null,
    maxBots:            planCfg.maxBots || 1,
    maxMsgsPerDay:      planCfg.maxMsgsPerDay ?? 50,
    connectedBotsCount,
    totalBotsCount:     allBots.length,
    broadcastRunsCount: broadcasts.length,
    searchQuota,
    referralCount:      referralStats?.total || 0,
    ads,
    totalSent,
    contactsCount
  })
})

router.get('/connect', (req, res) => {
  const user     = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')
  const planCfg  = getUserPlanConfig(user)
  const allBots  = getAllBotsStatus(req.session.userId)
  const activeBot = allBots.find(b => b.status === 'connected' || b.status === 'connecting') || null
  const botStatus = activeBot ? activeBot.status : (allBots.find(b => b.status === 'stopped') ? 'stopped' : 'disconnected')
  const capabilities = getUserCapabilities(user)
  res.render('connect', {
    title:      'Hubungkan Bot',
    user,
    allBots,
    maxBots:    planCfg.maxBots || 1,
    planName:   planCfg.name   || 'Free',
    planExpired: planCfg._expired || false,
    botStatus,
    activeBot,
    capabilities,
    page: 'connect'
  })
})

router.get('/groups', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const capabilities = getUserCapabilities(user)
  res.render('groups', { title: 'Grup WhatsApp', user, activeBot, botStatus, capabilities, page: 'groups' })
})

router.get('/contacts', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const capabilities = getUserCapabilities(user)
  res.render('contacts', { title: 'Kontak & Broadcast Private', user, activeBot, botStatus, capabilities, page: 'contacts' })
})

router.get('/autoreply', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const capabilities = getUserCapabilities(user)
  const rules = AutoReplyDB.getByUserId(req.session.userId)
  res.render('autoreply', {
    title: 'Auto-Reply Keyword 24/7',
    user,
    activeBot,
    botStatus,
    capabilities,
    rules,
    page: 'autoreply'
  })
})

router.get('/channels', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const capabilities = getUserCapabilities(user)
  res.render('channels', {
    title: 'Saluran & Auto Join Channel WA',
    user,
    activeBot,
    botStatus,
    capabilities,
    page: 'channels'
  })
})

router.get('/group-finder', (req, res) => {
  const user          = Users.findById(req.session.userId)
  const activeBot     = Users.getActiveBot(req.session.userId)
  const botStatus     = getStatus(req.session.userId)
  const allBots       = user?.bots || []
  const connectedBots = allBots.filter(b => b.status === 'connected')
  const searchQuota   = getDailySearchQuota(user)
  res.render('group-finder', {
    title: 'Cari Grup WhatsApp',
    user,
    activeBot,
    botStatus,
    allBots,
    connectedBots,
    searchQuota,
    page: 'group-finder'
  })
})

router.get('/story', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  res.render('story', { title: 'Kirim WA Story', user, activeBot, botStatus, page: 'story' })
})

router.get('/profile', (req, res) => {
  const user       = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')
  const activeBot  = Users.getActiveBot(req.session.userId)
  const botStatus  = getStatus(req.session.userId)
  const planConfig = getUserPlanConfig(user)
  const activities = getUserActivities(req.session.userId, 15)
  const botsCount  = (user.bots || []).length
  const broadcasts = BroadcastHistory.getByUserId(req.session.userId) || []
  const contacts   = ContactsDB.getByUserId(req.session.userId) || []
  const currentIp  = getClientIp(req)
  const currentUa  = parseUserAgent(req.headers['user-agent'] || '')

  res.render('profile', {
    title: 'Profile',
    user,
    activeBot,
    botStatus,
    planConfig,
    activities,
    botsCount,
    broadcastsCount: broadcasts.length,
    contactsCount: contacts.length,
    currentIp,
    currentUa,
    page: 'profile'
  })
})

router.get('/history', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  res.render('history', { title: 'Riwayat Broadcast', user, activeBot, botStatus, page: 'history' })
})

router.get('/pricing', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const payments  = PaymentsDB.getByUserId(req.session.userId, 50)
  res.render('pricing', { title: 'Pilih Plan', user, activeBot, botStatus, payments, page: 'pricing' })
})


// ── User Referral Page ────────────────────────────────────────────────────────
router.get('/referral', (req, res) => {
  const user = Users.findById(req.session.userId)
  if (!user) return res.redirect('/login')

  // Pastikan user memiliki kode referral unik
  if (!user.referral_code) {
    const allUsers = Users.getAll()
    const existingCodes = new Set(allUsers.map(u => u.referral_code).filter(Boolean))
    const code = generateReferralCode(existingCodes)
    Users.update(user.id, { referral_code: code })
    user.referral_code = code
  }

  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  const referralStats = ReferralsDB.getStats(user.id)
  const refConfig = Config.getReferral()
  
  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https'
  const host = req.get('host') || 'danquere.cloud'
  const domain = `${protocol}://${host}`
  const referralLink = `${domain}/ref/${user.referral_code}`

  res.render('referral', {
    title: 'Program Referral & Afiliasi',
    user,
    activeBot,
    botStatus,
    page: 'referral',
    referralStats,
    referralCode: user.referral_code,
    referralLink,
    refConfig,
    domain
  })
})

router.get('/dashboard/referral', (req, res) => res.redirect('/referral'))

router.get('/changelog', (req, res) => {
  const user      = Users.findById(req.session.userId)
  const activeBot = Users.getActiveBot(req.session.userId)
  const botStatus = getStatus(req.session.userId)
  res.render('changelog', { title: 'Changelog & Pembaruan Sistem', user, activeBot, botStatus, page: 'changelog' })
})

export default router
