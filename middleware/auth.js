import { Users, Config } from '../database.js'

export function requireAuth(req, res, next) {
  if (req.session && (req.session.userId || req.session.isAdmin)) return next()
  res.redirect('/login')
}

export function requireGuest(req, res, next) {
  if (req.session && req.session.userId) return res.redirect('/home')
  if (req.session && req.session.isAdmin) return res.redirect('/admin')
  next()
}

export function requireAdmin(req, res, next) {
  // 1. Explicit admin session flag
  if (req.session && req.session.isAdmin === true) {
    return next()
  }

  // 2. User with explicitly assigned admin role in database
  if (req.session && req.session.userId) {
    const user = Users.findById(req.session.userId)
    if (user && (user.role === 'admin' || user.isAdmin === true)) {
      req.session.isAdmin = true
      req.session.adminUsername = user.username
      return next()
    }
    // Regular non-admin user -> BLOCK ACCESS and redirect to /home
    return res.redirect('/home')
  }

  // Unauthenticated -> redirect to /login
  res.redirect('/login')
}
