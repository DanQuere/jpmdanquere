/**
 * Bot command handler
 * 
 * HANYA menangani perintah 'ping' / '.ping' untuk cek respon/status bot.
 * Semua fitur broadcast, JPM, dan push kontak wajib dijalankan melalui Web Dashboard
 * untuk menjamin keamanan, kuota, dan isolasi akun masing-masing pengguna.
 */

function parseCtx(msg) {
  const m = msg.message || {}
  const jid = msg.key.remoteJid

  // Ambil teks dari berbagai tipe pesan
  const body = (
    m.conversation                             ||
    m.extendedTextMessage?.text                ||
    m.imageMessage?.caption                    ||
    m.videoMessage?.caption                    ||
    m.documentMessage?.caption                 ||
    m.buttonsResponseMessage?.selectedButtonId ||
    ''
  ).trim()

  const lower = body.toLowerCase()
  const isPing = lower === 'ping' || lower === '.ping' || lower === '/ping'

  return { jid, isPing }
}

export default async function handler(sock, m) {
  try {
    const msg = m.messages[0]
    if (!msg?.message) return

    const { jid, isPing } = parseCtx(msg)
    if (!isPing) return

    const start = Date.now()
    const ms = Date.now() - start
    await sock.sendMessage(
      jid,
      { text: `🏓 *Pong!*\n⚡ Respon: *${ms}ms*` },
      { quoted: msg }
    )
  } catch (err) {
    // Silent error handler
  }
}


