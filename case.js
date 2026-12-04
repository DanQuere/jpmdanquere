// Ping only — kept for standalone bot mode
function getBody(m) {
  const msg = m.messages[0]
  if (!msg.message) return ''
  return (
    msg.message.conversation ||
    msg.message.extendedTextMessage?.text ||
    ''
  )
}

export default async (vynaa, m) => {
  try {
    const body = getBody(m)
    if (!body) return
    const msg = m.messages[0]
    const jid = msg.key.remoteJid
    const cmd = body.toLowerCase().trim()

    if (cmd === 'ping') {
      const start = Date.now()
      await vynaa.sendMessage(jid, { text: 'pong' })
      const ms = Date.now() - start
      await vynaa.sendMessage(jid, { text: `${ms}ms` })
    }
  } catch {}
}
