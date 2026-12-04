// ── Multi-bot Connect page ─────────────────────────────────────────────────────

// ── Socket.io ─────────────────────────────────────────────────────────────────
const socket = io({ transports: ['websocket', 'polling'] })

socket.on('connect', () => console.log('[Socket] connected:', socket.id))

socket.on('bot:status', (data) => {
  console.log('[Socket] bot:status', data)
  const { sessionId, status, phone, pairingCode, qr } = data

  if (!sessionId) return

  const card = document.getElementById('card-' + sessionId)

  if (status === 'disconnected') {
    // Bot dihapus atau logout — hapus kartu
    if (card) card.remove()
    updateSlotInfo()
    // Jika ini bot yang sedang di-pair/connect lewat add-panel, kembalikan ke idle
    if (_newSessionId === sessionId) {
      stopNewCountdown()
      _newSessionId = null
      document.getElementById('add-pairing')?.classList.add('hidden')
      document.getElementById('add-qr')?.classList.add('hidden')
      document.getElementById('add-form')?.classList.remove('hidden')
    }
    return
  }

  if (status === 'connected' && _newSessionId === sessionId) {
    // Pairing / QR scan selesai — reload untuk tampilkan kartu baru dari server
    stopNewCountdown()
    Toast.success('Bot berhasil terhubung! Memuat ulang…')
    setTimeout(() => location.reload(), 1200)
    return
  }

  // Jika sedang menunggu QR di add-panel dan ada QR baru
  if (_newSessionId === sessionId && qr) {
    const qrImg = document.getElementById('new-qr-img')
    const qrLoading = document.getElementById('new-qr-loading')
    if (qrImg && qrLoading) {
      qrImg.src = qr
      qrImg.classList.remove('hidden')
      qrLoading.classList.add('hidden')
    }
  }

  if (!card) return  // bot baru belum ada di DOM, nanti reload

  // Update badge
  const badge = document.getElementById('badge-' + sessionId)
  if (badge) {
    const labels = { connected: 'Terhubung', connecting: 'Menghubungkan...', stopped: 'Stopped' }
    badge.className = 'badge' + (status === 'connected' ? ' badge-connected' : status === 'connecting' ? ' badge-connecting' : '')
    badge.innerHTML = (status === 'connected' ? '<span class="dot dot-green"></span>' : '') + (labels[status] || status)
  }

  // Update card border
  card.dataset.status = status

  // Update icon
  const icon = card.querySelector('.bot-card-icon')
  if (icon) {
    icon.className = 'bot-card-icon ' + (status === 'connected' ? 'green' : status === 'connecting' ? 'blue' : 'gray')
    icon.innerHTML = status === 'connected' ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>' : status === 'connecting' ? '<span class="spinner" style="width:16px;height:16px;border-width:2px"></span>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
  }

  // Update phone label
  const phoneEl = card.querySelector('.bot-card-phone')
  if (phoneEl && phone) phoneEl.textContent = '+' + phone

  // Update pairing code or QR code if connecting
  if (status === 'connecting') {
    let pp = document.getElementById('pairing-' + sessionId)
    if (!pp) {
      pp = document.createElement('div')
      pp.className = 'pairing-panel'
      pp.id = 'pairing-' + sessionId
      card.querySelector('.bot-card-header').after(pp)
    }

    if (qr) {
      pp.innerHTML = `
        <div class="pairing-code-wrap" style="text-align:center;padding:16px">
          <div class="pairing-label" style="margin-bottom:12px">Pindai QR Code di WhatsApp</div>
          <div style="background:#fff;display:inline-block;padding:12px;border-radius:12px;box-shadow:0 4px 14px rgba(0,0,0,0.1)">
            <img src="${qr}" alt="QR Code" style="width:190px;height:190px;display:block" />
          </div>
          <div style="font-size:12px;color:var(--text-3);margin-top:10px">WA &rarr; <b>Perangkat Tertaut</b> &rarr; <b>Tautkan Perangkat</b></div>
        </div>`
      stopCardCountdown(sessionId)
    } else if (pairingCode) {
      const parts = pairingCode.split('-')
      pp.innerHTML = `
        <div class="pairing-code-wrap">
          <div class="pairing-label">Pairing Code — WA → Perangkat Tertaut → Tautkan dengan nomor telepon</div>
          <div class="pairing-code" style="cursor:pointer" title="Klik untuk salin pairing code" onclick="copyPairingCode('${sessionId}')">
            <div class="pairing-segment" id="seg0-${sessionId}">${parts[0] || '----'}</div>
            <div class="pairing-segment" id="seg1-${sessionId}">${parts[1] || '----'}</div>
          </div>
          <button type="button" class="btn btn-copy-code" id="btn-copy-${sessionId}" onclick="copyPairingCode('${sessionId}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:15px;height:15px"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            <span id="btn-copy-text-${sessionId}">Salin Pairing Code</span>
          </button>
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="text-sm" style="color:var(--yellow,#f59e0b);font-weight:600" id="cd-${sessionId}">Kode berlaku: <span class="cd-val">160</span>s</span>
            <span style="font-size:11px;color:var(--red);display:none" id="cd-exp-${sessionId}">Kode kadaluarsa — hubungkan ulang</span>
          </div>
        </div>`
      startCardCountdown(sessionId)
    }
  } else {
    const pp = document.getElementById('pairing-' + sessionId)
    if (pp) pp.remove()
    stopCardCountdown(sessionId)
  }

  // Update action buttons
  renderActions(card, sessionId, status)
})

// ── Per-card countdown ─────────────────────────────────────────────────────────
const _cardTimers = {}

function startCardCountdown(sessionId) {
  stopCardCountdown(sessionId)
  let val = 160
  const cdEl   = document.getElementById('cd-' + sessionId)
  const expEl  = document.getElementById('cd-exp-' + sessionId)
  _cardTimers[sessionId] = setInterval(() => {
    val--
    const span = cdEl?.querySelector('.cd-val')
    if (span) span.textContent = Math.max(0, val)
    if (val <= 30 && cdEl) cdEl.style.color = 'var(--red,#ef4444)'
    if (val <= 0) {
      stopCardCountdown(sessionId)
      if (expEl) expEl.style.display = ''
      if (cdEl)  cdEl.style.display  = 'none'
    }
  }, 1000)
}

function stopCardCountdown(sessionId) {
  clearInterval(_cardTimers[sessionId])
  delete _cardTimers[sessionId]
}

// Start countdowns for cards that loaded in 'connecting' state with a code
document.querySelectorAll('.bot-card[data-status="connecting"]').forEach(card => {
  const sid = card.dataset.session
  if (document.getElementById('seg0-' + sid)) startCardCountdown(sid)
})

// ── Actions ───────────────────────────────────────────────────────────────────
function renderActions(card, sessionId, status) {
  const actEl = document.getElementById('actions-' + sessionId)
  if (!actEl) return
  const s = sessionId
  if (status === 'connected') {
    actEl.innerHTML = `
      <button class="btn btn-warning btn-sm" onclick="botAction('${s}','stop')">Stop</button>
      <button class="btn btn-ghost btn-sm" onclick="botAction('${s}','restart')">Restart</button>
      <button class="btn btn-danger btn-sm" onclick="botAction('${s}','disconnect')">Putuskan</button>`
  } else if (status === 'connecting') {
    actEl.innerHTML = `<button class="btn btn-danger btn-sm" onclick="botAction('${s}','disconnect')">Batalkan</button>`
  } else if (status === 'stopped') {
    actEl.innerHTML = `
      <button class="btn btn-primary btn-sm" onclick="botAction('${s}','start')">Start</button>
      <button class="btn btn-ghost btn-sm" onclick="botAction('${s}','restart')">Restart</button>
      <button class="btn btn-danger btn-sm" onclick="botAction('${s}','disconnect')">Hapus Session</button>`
  } else {
    actEl.innerHTML = ''
  }
}

async function botAction(sessionId, action) {
  const confirmMessages = {
    stop:       { msg: 'Session tetap tersimpan, bisa dihidupkan lagi.', title: 'Matikan Bot?', danger: false },
    disconnect: { msg: 'Bot akan logout dan session dihapus permanen.', title: 'Putuskan Koneksi?', danger: true, okText: 'Putuskan' },
    restart:    { msg: 'Bot akan terputus sebentar lalu konek ulang.', title: 'Restart Bot?', danger: false },
  }
  const cfg = confirmMessages[action]
  if (cfg) {
    const ok = await Dialog.confirm(cfg.msg, { title: cfg.title, danger: cfg.danger || false, okText: cfg.okText })
    if (!ok) return
  }

  const res  = await fetch(`/api/bots/${sessionId}/${action}`, { method: 'POST' }).catch(() => null)
  const data = res ? await res.json() : null
  if (!data?.ok) Toast.error(data?.message || `Gagal: ${action}`)
  // State update handled via socket
}

// ── Add-bot panel ─────────────────────────────────────────────────────────────
let _newSessionId = null
let _newCdTimer   = null
let _activeConnMethod = 'pairing'

const btnShowAdd     = document.getElementById('btn-show-add')
const btnHideAdd     = document.getElementById('btn-hide-add')
const addPanel       = document.getElementById('add-bot-panel')
const addForm        = document.getElementById('add-form')
const addPairing     = document.getElementById('add-pairing')
const addQr          = document.getElementById('add-qr')
const btnConnect     = document.getElementById('btn-connect')
const btnConnectQr   = document.getElementById('btn-connect-qr')
const phoneInput     = document.getElementById('phone-input')
const connectErr     = document.getElementById('connect-error')
const btnCancelNew   = document.getElementById('btn-cancel-new')
const btnCancelQr    = document.getElementById('btn-cancel-qr')

window.switchConnTab = function(method) {
  _activeConnMethod = method
  const tabPairing = document.getElementById('tab-pairing')
  const tabQr      = document.getElementById('tab-qr')
  const formPairing = document.getElementById('form-pairing-body')
  const formQr      = document.getElementById('form-qr-body')

  if (method === 'pairing') {
    tabPairing.style.background = 'var(--card)'
    tabPairing.style.color = 'var(--blue)'
    tabPairing.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)'
    tabQr.style.background = 'transparent'
    tabQr.style.color = 'var(--text-3)'
    tabQr.style.boxShadow = 'none'

    formPairing?.classList.remove('hidden')
    formQr?.classList.add('hidden')
    phoneInput?.focus()
  } else {
    tabQr.style.background = 'var(--card)'
    tabQr.style.color = 'var(--blue)'
    tabQr.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)'
    tabPairing.style.background = 'transparent'
    tabPairing.style.color = 'var(--text-3)'
    tabPairing.style.boxShadow = 'none'

    formQr?.classList.remove('hidden')
    formPairing?.classList.add('hidden')
  }
  hideConnectError()
}

btnShowAdd?.addEventListener('click', () => {
  addPanel?.classList.remove('hidden')
  btnShowAdd.style.display = 'none'
  if (_activeConnMethod === 'pairing') phoneInput?.focus()
})

btnHideAdd?.addEventListener('click', () => {
  addPanel?.classList.add('hidden')
  btnShowAdd.style.display = ''
  hideConnectError()
})

function showConnectError(msg) {
  if (!connectErr) return
  connectErr.textContent = msg
  connectErr.classList.remove('hidden')
}
function hideConnectError() { connectErr?.classList.add('hidden') }

// Connect via Pairing Code
btnConnect?.addEventListener('click', async () => {
  let raw = phoneInput?.value.trim().replace(/\D/g, '') || ''
  if (raw.startsWith('0')) {
    raw = '62' + raw.slice(1)
  } else if (!raw.startsWith('62') && raw.startsWith('8')) {
    raw = '62' + raw
  }
  const phone = raw
  if (phone.length < 11 || !phone.startsWith('62')) { showConnectError('Nomor tidak valid. Contoh: 08123456789 atau 628123456789'); return }

  hideConnectError()
  btnConnect.disabled = true
  btnConnect.innerHTML = '<span class="spinner"></span>'

  try {
    const res  = await fetch('/api/bot/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, method: 'pairing' })
    })
    const data = await res.json()

    if (!data.ok) {
      showConnectError(data.message || 'Terjadi kesalahan')
      btnConnect.disabled = false
      btnConnect.innerHTML = 'Dapatkan Pairing Code'
      return
    }

    // Switch to pairing view
    _newSessionId = data.sessionId
    addForm?.classList.add('hidden')
    addPairing?.classList.remove('hidden')

    if (data.pairingCode) {
      updateNewPairingCode(data.pairingCode)
      startNewCountdown()
    }

  } catch {
    showConnectError('Gagal menghubungi server')
    btnConnect.disabled = false
    btnConnect.innerHTML = 'Dapatkan Pairing Code'
  }
})

// Connect via QR Code
btnConnectQr?.addEventListener('click', async () => {
  hideConnectError()
  btnConnectQr.disabled = true
  btnConnectQr.innerHTML = '<span class="spinner"></span> Menyiapkan QR Code...'

  try {
    const res  = await fetch('/api/bot/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'qr' })
    })
    const data = await res.json()

    if (!data.ok) {
      showConnectError(data.message || 'Terjadi kesalahan')
      btnConnectQr.disabled = false
      btnConnectQr.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:15px;height:15px"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Buat QR Code WhatsApp`
      return
    }

    _newSessionId = data.sessionId
    addForm?.classList.add('hidden')
    addQr?.classList.remove('hidden')

    const qrImg = document.getElementById('new-qr-img')
    const qrLoading = document.getElementById('new-qr-loading')
    if (data.qr && qrImg && qrLoading) {
      qrImg.src = data.qr
      qrImg.classList.remove('hidden')
      qrLoading.classList.add('hidden')
    }

  } catch {
    showConnectError('Gagal menghubungi server')
    btnConnectQr.disabled = false
    btnConnectQr.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:15px;height:15px"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
      Buat QR Code WhatsApp`
  }
})

function updateNewPairingCode(code) {
  const parts = code.split('-')
  const s0 = document.getElementById('new-seg-0')
  const s1 = document.getElementById('new-seg-1')
  if (s0) s0.textContent = parts[0] || '----'
  if (s1) s1.textContent = parts[1] || '----'
}

function startNewCountdown() {
  stopNewCountdown()
  let val    = 160
  const cdEl  = document.getElementById('new-cd-val')
  const expEl = document.getElementById('new-cd-exp')
  const hint  = document.getElementById('new-countdown')
  _newCdTimer = setInterval(() => {
    val--
    if (cdEl) cdEl.textContent = Math.max(0, val)
    if (val <= 30 && hint) hint.style.color = 'var(--red,#ef4444)'
    if (val <= 0) {
      stopNewCountdown()
      if (expEl) expEl.style.display = ''
      if (hint)  hint.style.display  = 'none'
    }
  }, 1000)
}

function stopNewCountdown() {
  clearInterval(_newCdTimer)
  _newCdTimer = null
}

async function cancelAddBot() {
  if (_newSessionId) {
    await fetch(`/api/bots/${_newSessionId}/disconnect`, { method: 'POST' }).catch(() => null)
    _newSessionId = null
  }
  stopNewCountdown()
  addPairing?.classList.add('hidden')
  addQr?.classList.add('hidden')
  addForm?.classList.remove('hidden')
  if (btnConnect)   { btnConnect.disabled = false; btnConnect.innerHTML = 'Dapatkan Pairing Code' }
  if (btnConnectQr) {
    btnConnectQr.disabled = false
    btnConnectQr.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:15px;height:15px"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
      Buat QR Code WhatsApp`
  }
  const qrImg = document.getElementById('new-qr-img')
  const qrLoading = document.getElementById('new-qr-loading')
  if (qrImg) qrImg.classList.add('hidden')
  if (qrLoading) qrLoading.classList.remove('hidden')
  if (phoneInput)  phoneInput.value = ''
}

btnCancelNew?.addEventListener('click', cancelAddBot)
btnCancelQr?.addEventListener('click', cancelAddBot)

// ── Reset semua session ────────────────────────────────────────────────────────
document.getElementById('btn-reset-all')?.addEventListener('click', async () => {
  if (!await Dialog.confirm('Semua bot akan terputus dan harus dihubungkan ulang.', { title: 'Reset Semua Session?', danger: true, okText: 'Hapus Semua' })) return
  await fetch('/api/bot/session/clear', { method: 'POST' })
  Toast.success('Semua session dihapus')
  setTimeout(() => location.reload(), 800)
})

// ── Toggle Feature Settings ───────────────────────────────────────────────────
function toggleAutoJoinSub(sessionId, show) {
  const el = document.getElementById(`autojoin-sub-${sessionId}`)
  if (el) el.style.display = show ? 'flex' : 'none'
}

function toggleAutoJoinChSub(sessionId, show) {
  const el = document.getElementById(`autojoin-ch-sub-${sessionId}`)
  if (el) el.style.display = show ? 'flex' : 'none'
}

async function toggleBotSetting(sessionId, key, value, el, subId) {
  try {
    const res = await fetch(`/api/bots/${sessionId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: value })
    })
    const data = await res.json()
    if (data.ok) {
      const labels = {
        autoRead: 'Auto Read Chat',
        autoReadSw: 'Auto Read Story',
        autoTyping: 'Auto Typing',
        autoRecord: 'Auto Record',
        alwaysOnline: 'Always Online',
        autoJoinGroup: 'Auto Join Group',
        autoJoinFilterMode: 'Filter Auto Join',
        autoJoinOwnerNumber: 'Nomor Owner Notifikasi',
        autoJoinNotifyOwner: 'Notifikasi Owner',
        autoJoinReplySender: 'Balas Pengirim Link',
        autoJoinChannel: 'Auto Join Saluran WA',
        autoJoinChannelFilterMode: 'Filter Auto Join Saluran'
      }
      let valStr = typeof value === 'boolean' ? (value ? 'AKTIF' : 'NONAKTIF') : value || '(dikosongkan)'
      Toast.success(`${labels[key] || key}: ${valStr}`)
    } else {
      if (el && el.type === 'checkbox') el.checked = !value
      if (subId) {
        const subEl = document.getElementById(subId)
        if (subEl) subEl.style.display = !value ? 'flex' : 'none'
      }
      Toast.error(data.message || 'Gagal mengubah pengaturan')
    }
  } catch (err) {
    if (el && el.type === 'checkbox') el.checked = !value
    Toast.error('Gagal menghubungi server')
  }
}

// ── Slot info update ──────────────────────────────────────────────────────────
function updateSlotInfo() {
  const cards = document.querySelectorAll('#bot-list .bot-card')
  const slotEl = document.querySelector('.slot-info span')
  if (slotEl) {
    const used = cards.length
    // maxBots is in topbar-sub, extract from DOM or just reload
  }
}

// ── Copy Pairing Code ────────────────────────────────────────────────────────
window.copyPairingCode = function(id) {
  let seg0 = '', seg1 = '', btnText = null, btn = null
  if (id === 'new') {
    seg0 = document.getElementById('new-seg-0')?.textContent?.trim() || ''
    seg1 = document.getElementById('new-seg-1')?.textContent?.trim() || ''
    btnText = document.getElementById('btn-copy-new-text')
    btn = document.getElementById('btn-copy-new-code')
  } else {
    seg0 = document.getElementById('seg0-' + id)?.textContent?.trim() || ''
    seg1 = document.getElementById('seg1-' + id)?.textContent?.trim() || ''
    btnText = document.getElementById('btn-copy-text-' + id)
    btn = document.getElementById('btn-copy-' + id)
  }

  if (!seg0 || seg0 === '----') {
    if (window.Toast) Toast.warning('Pairing code belum siap')
    return
  }

  const code = seg1 && seg1 !== '----' ? `${seg0}-${seg1}` : seg0

  // Salin ke clipboard (dengan fallback)
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(code).then(onSuccess).catch(() => fallbackCopy(code))
  } else {
    fallbackCopy(code)
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.left = '-9999px'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      document.execCommand('copy')
      ta.remove()
      onSuccess()
    } catch (err) {
      if (window.Toast) Toast.error('Gagal menyalin: ' + err.message)
    }
  }

  function onSuccess() {
    if (btnText) btnText.textContent = 'Pairing Code Disalin!'
    if (btn) btn.classList.add('copied')
    if (window.Toast) Toast.success(`Pairing code disalin: ${code}`)

    setTimeout(() => {
      if (btnText) btnText.textContent = 'Salin Pairing Code'
      if (btn) btn.classList.remove('copied')
    }, 2800)
  }
}

