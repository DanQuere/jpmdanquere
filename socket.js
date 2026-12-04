/**
 * Socket.io singleton
 * Panggil setIO(io) dari server.js saat init.
 * Panggil getIO() di mana saja untuk emit event ke client.
 */

let _io = null

export function setIO(io) {
  _io = io
}

export function getIO() {
  return _io
}

/**
 * Emit update status bot ke semua client yang tergabung di room userId.
 * @param {string} userId
 * @param {object} payload  — { status, phone?, sessionId?, pairingCode? }
 */
export function emitBotStatus(userId, payload) {
  if (!_io) return
  _io.to(`user:${userId}`).emit('bot:status', payload)
}

/**
 * Emit progress broadcast grup ke browser user.
 * @param {string} userId
 * @param {object} payload  — { type, current, total, sent, failed, jid?, reason? }
 */
export function emitBroadcastProgress(userId, payload) {
  if (!_io) return
  _io.to(`user:${userId}`).emit('broadcast:progress', payload)
}

/**
 * Emit status Auto Broadcast ke browser user.
 * @param {string} userId
 * @param {object} payload  — { type, cycle?, current?, total?, totalSent?, totalFailed?, jid?, reason? }
 */
export function emitAutoBCStatus(userId, payload) {
  if (!_io) return
  _io.to(`user:${userId}`).emit('autobc:status', payload)
}
