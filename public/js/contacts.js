// ── Contacts & Private Broadcast page ────────────────────────────────────────
const socket = typeof io !== 'undefined' ? io({ transports: ['websocket', 'polling'] }) : null

let allContacts   = []
let allGroups     = []
let selectedJids  = new Set()
let activeFilter  = 'all'
let searchQuery   = ''
let bcOpen        = true
let currentContactPage = 1
const contactPageSize  = 25

// media state
let currentMediaType = 'text'
let uploadedMediaUrl = ''
let uploadedFilename = ''

// blacklist state
let contactBlacklistJids = new Set()

async function loadBlacklistC() {
  try {
    const res  = await fetch('/api/blacklist')
    const data = await res.json()
    contactBlacklistJids = new Set((data.blacklist || []).filter(b => b.type === 'contact').map(b => b.jid))
    updateBlacklistBadgeC()
  } catch {}
}

function updateBlacklistBadgeC() {
  const badge = document.getElementById('bl-count-badge-c')
  const n = contactBlacklistJids.size
  if (badge) { badge.textContent = `${n} diblokir`; badge.style.display = n ? '' : 'none' }
  renderBlacklistC()
}

function renderBlacklistC() {
  const list = document.getElementById('bl-list-c')
  if (!list) return
  if (!contactBlacklistJids.size) {
    list.innerHTML = '<div style="color:var(--text-3);font-size:13px;padding:8px 0">Belum ada kontak yang di-blacklist</div>'
    return
  }
  const items = allContacts.filter(c => contactBlacklistJids.has(c.jid))
  list.innerHTML = items.length ? items.map(c => `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px">
      <span style="flex:1;color:var(--text-2)">+${escHtml(c.phone || c.jid.split('@')[0])}</span>
      <button class="btn btn-ghost btn-sm" style="color:var(--green);font-size:11px" onclick="unblacklistContactC('${escAttr(c.jid)}')">✓ Hapus Blacklist</button>
    </div>
  `).join('') : '<div style="color:var(--text-3);font-size:13px;padding:8px 0">Belum ada kontak yang di-blacklist</div>'
}

window.toggleBlacklistC = async function(jid, phone, btn) {
  if (contactBlacklistJids.has(jid)) {
    await fetch('/api/blacklist', { method: 'DELETE', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ jid }) })
    contactBlacklistJids.delete(jid)
    if (btn) { btn.textContent = '[BL]'; btn.style.color = 'var(--text-3)'; btn.title = 'Blacklist kontak ini' }
  } else {
    await fetch('/api/blacklist', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ jid, name: phone || jid, type: 'contact' }) })
    contactBlacklistJids.add(jid)
    if (btn) { btn.textContent = '[OK]'; btn.style.color = 'var(--red)'; btn.title = 'Hapus dari blacklist' }
  }
  updateBlacklistBadgeC()
  renderContacts()
}

window.unblacklistContactC = async function(jid) {
  await fetch('/api/blacklist', { method: 'DELETE', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ jid }) })
  contactBlacklistJids.delete(jid)
  updateBlacklistBadgeC()
  renderContacts()
}

// ── Load contacts ─────────────────────────────────────────────────────────────
async function loadContacts() {
  setLoading(true)
  try {
    const res  = await fetch('/api/contacts')
    const data = await res.json()
    allContacts = data.contacts || []
    updateStats()
    renderContacts()
    setLoading(false)
  } catch {
    setLoading(false)
    showEmpty('Gagal memuat kontak')
  }
}

// ── Load groups for import dropdown ──────────────────────────────────────────
async function loadGroupsForImport() {
  try {
    const res  = await fetch('/api/groups')
    const data = await res.json()
    allGroups  = data.groups || []
    const sel  = document.getElementById('import-group-select')
    if (!sel) return
    if (!data.ok) {
      sel.innerHTML = '<option value="">Bot belum terhubung</option>'
      return
    }
    if (!allGroups.length) {
      sel.innerHTML = '<option value="">Bot belum di grup manapun</option>'
      return
    }
    sel.innerHTML = '<option value="">— Pilih Grup —</option>' +
      allGroups.map(g => `<option value="${escAttr(g.jid)}">${escHtml(g.name)} (${g.memberCount} member)</option>`).join('')
  } catch {
    const sel = document.getElementById('import-group-select')
    if (sel) sel.innerHTML = '<option value="">Gagal memuat grup</option>'
  }
}

function setLoading(v) {
  const l = document.getElementById('ct-loading')
  const g = document.getElementById('ct-grid')
  const e = document.getElementById('ct-empty')
  if (l) l.style.display = v ? '' : 'none'
  if (g) g.style.display = v ? 'none' : ''
  if (e) e.style.display = 'none'
}
function showEmpty(msg) {
  const e = document.getElementById('ct-empty')
  const g = document.getElementById('ct-grid')
  if (e) { e.textContent = msg; e.style.display = '' }
  if (g) g.style.display = 'none'
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function updateStats() {
  const groups = new Set(allContacts.map(c => c.sourceGroup).filter(Boolean))
  const admins = allContacts.filter(c => c.admin)
  setEl('stat-total',    allContacts.length)
  setEl('stat-groups',   groups.size)
  setEl('stat-admin',    admins.length)
  setEl('stat-selected', selectedJids.size)
}

function setEl(id, v) { const e = document.getElementById(id); if (e) e.textContent = v }
function escAttr(s) { return String(s).replace(/"/g,'&quot;').replace(/'/g, '&#39;') }
function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') }

/** Tampilkan JID sebagai label ramah:
 *  - @lid  → "Tersembunyi (LID)"
 *  - @s.whatsapp.net → "+628xxx"
 */
function jidLabel(jid) {
  if (!jid) return '?'
  if (jid.endsWith('@lid')) return 'Tersembunyi'
  // strip device suffix: "628xxx:12@s.whatsapp.net" → "628xxx"
  const phone = jid.replace(/:.*@/, '@').split('@')[0]
  return `+${phone}`
}

// ── Render contacts ───────────────────────────────────────────────────────────
// ── Render contacts with pagination ───────────────────────────────────────────
function renderContacts() {
  const grid = document.getElementById('ct-grid')
  const pag  = document.getElementById('ct-pagination')
  if (!grid) return

  const filtered = allContacts.filter(c => {
    const matchS = !searchQuery
      || (c.phone && c.phone.includes(searchQuery))
      || (c.name  && c.name.toLowerCase().includes(searchQuery))
    const matchF = activeFilter === 'all'
      || (activeFilter === 'admin'  && c.admin)
      || (activeFilter === 'member' && !c.admin)
    return matchS && matchF
  })

  if (!filtered.length) {
    grid.style.display = 'none'
    if (pag) pag.style.display = 'none'
    showEmpty('Tidak ada kontak ditemukan')
    return
  }

  const e = document.getElementById('ct-empty')
  if (e) e.style.display = 'none'
  grid.style.display = ''

  const totalPages = Math.max(1, Math.ceil(filtered.length / contactPageSize))
  if (currentContactPage > totalPages) currentContactPage = totalPages
  if (currentContactPage < 1) currentContactPage = 1

  const startIdx = (currentContactPage - 1) * contactPageSize
  const endIdx   = Math.min(startIdx + contactPageSize, filtered.length)
  const pageItems = filtered.slice(startIdx, endIdx)

  grid.innerHTML = pageItems.map(c => {
    const sel        = selectedJids.has(c.jid)
    const adminBadge = c.admin ? `<span class="grp-badge grp-badge-admin">${c.admin}</span>` : ''
    const src        = c.sourceGroupName ? escHtml(c.sourceGroupName.slice(0,28)) : ''
    const isLid      = c.isLid || !c.phone

    // LID = WhatsApp privacy ID bukan nomor HP — tampilkan beda
    const displayName = isLid
      ? `<span style="color:var(--text-3);font-style:italic">Nomor Tersembunyi</span>`
      : `+${escHtml(c.phone)}`
    const lidBadge = isLid
      ? `<span class="grp-badge" style="background:rgba(255,149,0,.12);color:#ff9500;font-size:9px">LID</span>`
      : ''

    const isBlacklisted = contactBlacklistJids.has(c.jid)
    const blBadge = isBlacklisted ? `<span class="grp-badge" style="background:rgba(255,59,48,.15);color:var(--red)">[BL]</span>` : ''

    return `
    <div class="group-card ${sel ? 'selected' : ''} ${isBlacklisted ? 'blacklisted-card' : ''}" data-jid="${escAttr(c.jid)}" onclick="toggleSelect(this,'${escAttr(c.jid)}')">
      <div class="group-card-check ${sel ? 'checked' : ''}" onclick="toggleSelect(this.parentElement,'${escAttr(c.jid)}',event)">
        ${sel ? '✓' : ''}
      </div>
      <div class="group-card-body" style="flex:1">
        <div class="group-card-name">${displayName}</div>
        <div class="group-card-meta">
          ${adminBadge}
          ${lidBadge}
          ${blBadge}
          ${src ? `<span style="color:var(--text-3)">dari ${src}</span>` : ''}
        </div>
      </div>
      <button class="btn btn-ghost btn-sm" style="padding:4px 8px;font-size:14px;color:${isBlacklisted ? 'var(--red)' : 'var(--text-3)'}" title="${isBlacklisted ? 'Hapus dari blacklist' : 'Blacklist kontak ini'}" onclick="event.stopPropagation();toggleBlacklistC('${escAttr(c.jid)}','${escAttr(c.phone||'')}',this)">${isBlacklisted ? '[OK]' : '[BL]'}</button>
      <button class="btn btn-ghost btn-sm" style="padding:4px 8px;color:var(--red)" onclick="deleteContact(event,'${escAttr(c.jid)}')">✕</button>
    </div>`
  }).join('')

  if (pag) {
    pag.style.display = 'flex'
    const pInfo = document.getElementById('ct-page-info')
    if (pInfo) {
      pInfo.textContent = `Menampilkan ${startIdx + 1}-${endIdx} dari ${filtered.length} kontak`
    }
    const prevBtn = document.getElementById('ct-btn-prev')
    const nextBtn = document.getElementById('ct-btn-next')
    if (prevBtn) prevBtn.disabled = (currentContactPage <= 1)
    if (nextBtn) nextBtn.disabled = (currentContactPage >= totalPages)

    const numWrap = document.getElementById('ct-page-numbers')
    if (numWrap) {
      let numsHtml = ''
      const maxButtons = 5
      let startP = Math.max(1, currentContactPage - 2)
      let endP = Math.min(totalPages, startP + maxButtons - 1)
      if (endP - startP < maxButtons - 1) {
        startP = Math.max(1, endP - maxButtons + 1)
      }

      if (startP > 1) {
        numsHtml += `<button class="btn btn-ghost btn-sm" onclick="goToContactPage(1)" style="padding:4px 8px;min-width:28px">1</button>`
        if (startP > 2) numsHtml += `<span style="padding:0 4px;color:var(--text-3)">…</span>`
      }

      for (let p = startP; p <= endP; p++) {
        numsHtml += `<button class="btn ${p === currentContactPage ? 'btn-primary' : 'btn-ghost'} btn-sm" onclick="goToContactPage(${p})" style="padding:4px 8px;min-width:28px">${p}</button>`
      }

      if (endP < totalPages) {
        if (endP < totalPages - 1) numsHtml += `<span style="padding:0 4px;color:var(--text-3)">…</span>`
        numsHtml += `<button class="btn btn-ghost btn-sm" onclick="goToContactPage(${totalPages})" style="padding:4px 8px;min-width:28px">${totalPages}</button>`
      }
      numWrap.innerHTML = numsHtml
    }
  }

  updateSelBadge()
}

window.changeContactPage = function(delta) {
  currentContactPage += delta
  renderContacts()
  document.getElementById('ct-grid')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

window.goToContactPage = function(page) {
  currentContactPage = page
  renderContacts()
  document.getElementById('ct-grid')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function toggleSelect(card, jid, e) {
  if (e) e.stopPropagation()
  if (selectedJids.has(jid)) {
    selectedJids.delete(jid)
    card.classList.remove('selected')
    const chk = card.querySelector('.group-card-check')
    if (chk) { chk.classList.remove('checked'); chk.textContent = '' }
  } else {
    selectedJids.add(jid)
    card.classList.add('selected')
    const chk = card.querySelector('.group-card-check')
    if (chk) { chk.classList.add('checked'); chk.textContent = '✓' }
  }
  updateSelBadge()
}

function updateSelBadge() {
  const n = selectedJids.size;
  const info = document.getElementById('bc-sel-info');
  const badge = document.getElementById('bc-sel-badge');
  const savedBadge = document.getElementById('saved-target-status-badge');
  if (savedBadge) savedBadge.textContent = `${n} kontak dipilih`;

  if (activeTargetMode === 'manual') {
    const textarea = document.getElementById('bc-target-manual');
    const manualResult = extractAllTargets(textarea ? textarea.value : '');
    const mCount = manualResult.numbers.length;
    if (badge) {
      badge.textContent = `${mCount} target`;
      badge.style.display = mCount ? '' : 'none';
    }
    if (info) {
      info.textContent = mCount ? `${mCount} nomor target siap broadcast` : 'Ketik nomor atau upload file target di atas';
    }
  } else {
    if (badge) {
      badge.textContent = `${n} dipilih`;
      badge.style.display = n ? '' : 'none';
    }
    if (info) {
      info.textContent = n ? `${n} kontak terpilih siap broadcast` : 'Pilih kontak dari daftar di bawah';
    }
  }
  setEl('stat-selected', n);
  syncSelectAllCheckboxC();
}

// ── Filter & Search ───────────────────────────────────────────────────────────
document.querySelectorAll('#ct-filter .filter-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#ct-filter .filter-tab').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    activeFilter = btn.dataset.filter
    currentContactPage = 1
    renderContacts()
  })
})
document.getElementById('ct-search')?.addEventListener('input', e => {
  searchQuery = e.target.value.trim().toLowerCase()
  currentContactPage = 1
  renderContacts()
})

// ── Select helpers ────────────────────────────────────────────────────────────
const chkSelectAllC = document.getElementById('chk-select-all-c')
const chkLblC       = document.getElementById('chk-select-all-lbl-c')

function syncSelectAllCheckboxC() {
  if (!chkSelectAllC) return
  const total = allContacts.length
  const sel   = selectedJids.size
  if (sel === 0) {
    chkSelectAllC.checked       = false
    chkSelectAllC.indeterminate = false
    if (chkLblC) chkLblC.textContent = 'Pilih Semua'
  } else if (sel >= total && total > 0) {
    chkSelectAllC.checked       = true
    chkSelectAllC.indeterminate = false
    if (chkLblC) chkLblC.textContent = 'Batalkan Semua'
  } else {
    chkSelectAllC.checked       = false
    chkSelectAllC.indeterminate = true
    if (chkLblC) chkLblC.textContent = `${sel} dipilih`
  }
}

chkSelectAllC?.addEventListener('change', () => {
  if (chkSelectAllC.checked) {
    allContacts.forEach(c => selectedJids.add(c.jid))
  } else {
    selectedJids.clear()
  }
  renderContacts()
})

// ── Delete contact ────────────────────────────────────────────────────────────
window.deleteContact = async function(e, jid) {
  e.stopPropagation()
  await fetch(`/api/contacts/${encodeURIComponent(jid)}`, { method: 'DELETE' })
  allContacts = allContacts.filter(c => c.jid !== jid)
  selectedJids.delete(jid)
  updateStats(); renderContacts()
}

// ── Clear all ─────────────────────────────────────────────────────────────────
document.getElementById('btn-clear-all')?.addEventListener('click', async () => {
  if (!allContacts.length) return
  if (!await Dialog.confirm(`Hapus semua ${allContacts.length} kontak?`, { title: 'Hapus Semua Kontak?', danger: true, okText: 'Hapus' })) return
  await fetch('/api/contacts/clear', { method: 'DELETE' })
  allContacts = []; selectedJids.clear()
  updateStats(); renderContacts()
})

// ── Import from group ─────────────────────────────────────────────────────────
document.getElementById('btn-import')?.addEventListener('click', async () => {
  const sel = document.getElementById('import-group-select')
  const groupJid = sel?.value
  if (!groupJid) { Toast.warning('Pilih grup terlebih dahulu'); return }

  const btn = document.getElementById('btn-import')
  btn.disabled = true; btn.textContent = 'Mengimport…'
  const result = document.getElementById('import-result')
  if (result) result.style.display = 'none'

  try {
    const res  = await fetch('/api/contacts/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupJid })
    })
    const data = await res.json()
    if (result) {
      result.style.display = ''
      if (data.ok) {
        const lidNote = data.lidCount > 0
          ? ` <span style="color:#ff9500">(${data.lidCount} nomor tersembunyi/LID)</span>`
          : ''
        result.innerHTML = `<span style="color:var(--green)">[OK] Import dari <b>${escHtml(data.groupName)}</b> selesai — <b>${data.added}</b> baru, <b>${data.skipped}</b> sudah ada (total ${data.total})${lidNote}</span>`
        await loadContacts()
      } else {
        result.innerHTML = `<span style="color:var(--red)">[Gagal] ${escHtml(data.message)}</span>`
      }
    }
  } catch (err) {
    if (result) { result.style.display = ''; result.innerHTML = `<span style="color:var(--red)">[Gagal] Error: ${err.message}</span>` }
  } finally {
    btn.disabled = false; btn.textContent = 'Import Member'
  }
})

// ── Import panel toggle ───────────────────────────────────────────────────────
document.getElementById('import-toggle')?.addEventListener('click', () => {
  const body    = document.getElementById('import-body')
  const chevron = document.getElementById('import-chevron')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display    = open ? 'none' : ''
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
})

// ── Broadcast toggle ──────────────────────────────────────────────────────────
document.getElementById('bc-toggle')?.addEventListener('click', () => {
  bcOpen = !bcOpen
  const body    = document.getElementById('bc-body')
  const chevron = document.getElementById('bc-chevron')
  if (body)    body.style.display    = bcOpen ? '' : 'none'
  if (chevron) chevron.style.transform = bcOpen ? '' : 'rotate(-90deg)'
})

// ── History toggle ────────────────────────────────────────────────────────────
document.getElementById('history-toggle')?.addEventListener('click', async () => {
  const body    = document.getElementById('history-body')
  const chevron = document.getElementById('history-chevron')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display    = open ? 'none' : ''
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
  if (!open) await loadHistory()
})

let contactHistoryData = []

async function loadHistory() {
  const list = document.getElementById('history-list')
  const loading = document.getElementById('history-loading')
  if (loading) loading.style.display = ''
  if (list) list.innerHTML = ''
  try {
    const res  = await fetch('/api/broadcast/history?limit=20')
    const data = await res.json()
    if (loading) loading.style.display = 'none'
    contactHistoryData = (data.history || []).filter(h => h.type === 'contact')
    if (!contactHistoryData.length) {
      if (list) list.innerHTML = '<div style="text-align:center;color:var(--text-3);padding:20px;font-size:13px">Belum ada riwayat broadcast kontak</div>'
      return
    }
    if (list) list.innerHTML = contactHistoryData.map(h => historyRow(h)).join('')
  } catch {
    if (loading) loading.style.display = 'none'
    if (list) list.innerHTML = '<div style="color:var(--red);padding:10px;font-size:13px;text-align:center">Gagal memuat riwayat</div>'
  }
}

function historyRow(h) {
  const typeLabel = { group: 'Grup', contact: 'Private' }[h.type] || h.type
  const mediaIcon = { text:'Teks', image:'Foto', video:'Video', ptv:'PTV', audio:'Audio', voice:'Voice', document:'Dok', poll:'Poll', event:'Event', album:'Album' }[h.mediaType] || 'Teks'
  const date = new Date(h.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
  const rate = h.total > 0 ? Math.round((h.sent || 0) / h.total * 100) : 0
  const status = h.status || 'completed'

  let statusBadge = ''
  if (status === 'running') {
    statusBadge = `<span class="badge badge-connecting" style="font-size:10px">● Berjalan</span>`
  } else if (status === 'paused') {
    statusBadge = `<span class="badge" style="background:rgba(255,159,10,.15);color:#ff9f0a;font-size:10px">Dijeda</span>`
  } else if (status === 'stopped') {
    statusBadge = `<span class="badge badge-disconnected" style="font-size:10px">Stop</span>`
  } else if (status === 'interrupted' || status === 'aborted') {
    statusBadge = `<span class="badge" style="background:rgba(255,149,0,.15);color:#ff9500;font-size:10px">Terputus</span>`
  } else {
    statusBadge = `<span class="badge badge-connected" style="font-size:10px">Selesai</span>`
  }

  const remCount = h.remainingJids ? h.remainingJids.length : Math.max(0, (h.total || 0) - ((h.sent || 0) + (h.failed || 0)))
  const canContinue = status !== 'completed' && status !== 'running' && remCount > 0

  return `
  <div style="display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);font-size:13px;flex-wrap:wrap">
    <div style="min-width:110px;display:flex;flex-direction:column;gap:3px">
      <div style="color:var(--text-3);font-size:11px;font-weight:600">${typeLabel} [${mediaIcon}]</div>
      <div>${statusBadge}</div>
    </div>
    <div style="flex:1;min-width:180px">
      <div style="color:var(--text);line-height:1.4">${escHtml(h.messagePreview || '—')}</div>
      <div style="font-size:11px;color:var(--text-3);margin-top:2px">${date}</div>
    </div>
    <div style="text-align:right;min-width:110px">
      <div><span style="color:var(--green);font-weight:600">${h.sent || 0}</span> / ${h.total || 0} terkirim</div>
      <div style="font-size:11px;color:var(--text-3)">${rate}% sukses ${remCount > 0 && status !== 'completed' ? `· <span style="color:var(--blue)">${remCount} sisa</span>` : ''}</div>
    </div>
    <div style="display:flex;align-items:center;gap:6px">
      ${canContinue ? `<button class="btn btn-sm btn-primary" onclick="continueContactBroadcast('${h.id}', ${remCount})" style="padding:4px 8px;font-size:11px;font-weight:600">Lanjut</button>` : ''}
      <button class="btn btn-ghost btn-sm" style="color:var(--text-3);padding:4px 6px" onclick="deleteContactHistory('${h.id}')" title="Hapus riwayat">✕</button>
    </div>
  </div>`
}

window.continueContactBroadcast = async function(historyId, remCount) {
  if (!await Dialog.confirm(`Lanjutkan broadcast ke ${remCount} kontak yang tersisa?`, { title: 'Lanjutkan Broadcast?', okText: 'Lanjutkan' })) return
  try {
    const res = await fetch(`/api/broadcast/continue/${historyId}`, { method: 'POST' })
    const data = await res.json()
    if (!data.ok) {
      Toast.error(data.message || 'Gagal melanjutkan broadcast')
      return
    }

    const progEl = document.getElementById('bc-progress')
    const formEl = document.getElementById('bc-form')
    if (progEl) progEl.style.display = ''
    if (formEl) formEl.style.display = 'none'

    const total = data.originalTotal || data.total
    document.getElementById('bc-prog-title').textContent = `Mengirim ke ${total} kontak…`
    document.getElementById('bc-prog-sub').textContent = `Melanjutkan ke ${data.total} sisa target…`
    document.getElementById('btn-bc-done').style.display = 'none'
    _resetContactBCControls()

    document.getElementById('broadcast-panel')?.scrollIntoView({ behavior: 'smooth' })
    Toast.success('Broadcast kontak berhasil dilanjutkan!')
    loadHistory()
  } catch (err) {
    Toast.error('Error: ' + err.message)
  }
}

window.deleteContactHistory = async function(historyId) {
  if (!await Dialog.confirm('Hapus log riwayat ini?', { title: 'Hapus Riwayat', okText: 'Hapus', danger: true })) return
  try {
    await fetch(`/api/broadcast/history/${historyId}`, { method: 'DELETE' })
    contactHistoryData = contactHistoryData.filter(h => h.id !== historyId)
    const list = document.getElementById('history-list')
    if (!contactHistoryData.length && list) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-3);padding:20px;font-size:13px">Belum ada riwayat broadcast kontak</div>'
    } else if (list) {
      list.innerHTML = contactHistoryData.map(h => historyRow(h)).join('')
    }
    Toast.success('Riwayat dihapus')
  } catch (err) {
    Toast.error('Gagal menghapus: ' + err.message)
  }
}

// ── Media type switching ──────────────────────────────────────────────────────
let albumItemsC = []

document.querySelectorAll('#bc-type-tabs .bc-type-btn').forEach(btn => {
  if (btn.disabled) return
  btn.addEventListener('click', () => {
    if (btn.dataset.locked === '1') {
      Toast.warning(`Fitur ini membutuhkan paket ${btn.dataset.req || 'berbayar'}. Upgrade di menu Pilih Plan!`)
      return
    }
    document.querySelectorAll('#bc-type-tabs .bc-type-btn').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    currentMediaType = btn.dataset.type
    applyMediaType()
  })
})

function applyMediaType() {
  const section      = document.getElementById('bc-media-section')
  const mediaTitle   = document.getElementById('bc-media-title')
  const pollSection  = document.getElementById('bc-poll-section')
  const eventSection = document.getElementById('bc-event-section')
  const albumSection = document.getElementById('bc-album-section')
  const msgWrap      = document.getElementById('bc-msg-wrap')
  const msgLabel     = document.getElementById('bc-msg-label')
  const fileInput    = document.getElementById('bc-file-input')

  const isSingleMedia = ['image', 'video', 'ptv', 'audio', 'voice', 'document'].includes(currentMediaType)

  if (section)      section.style.display      = isSingleMedia ? 'flex' : 'none'
  if (pollSection)  pollSection.style.display  = currentMediaType === 'poll' ? 'flex' : 'none'
  if (eventSection) eventSection.style.display = currentMediaType === 'event' ? 'flex' : 'none'
  if (albumSection) albumSection.style.display = currentMediaType === 'album' ? 'flex' : 'none'
  if (msgWrap)      msgWrap.style.display      = ['poll', 'event'].includes(currentMediaType) ? 'none' : ''

  if (mediaTitle) {
    mediaTitle.innerHTML = currentMediaType === 'ptv'
      ? 'Upload Video Bulat (PTV) <span style="color:var(--text-3);font-weight:400">(MP4 rasio 1:1 / vertikal, disarankan &le; 60 detik)</span>'
      : 'Upload Media <span style="color:var(--text-3);font-weight:400">(upload ke CDN &rarr; kirim via URL)</span>'
  }
  if (msgLabel) {
    if (currentMediaType === 'text') msgLabel.textContent = 'Pesan'
    else if (currentMediaType === 'album') msgLabel.textContent = 'Caption Utama Album (opsional — tampil di media pertama)'
    else if (currentMediaType === 'ptv') msgLabel.textContent = 'Catatan Internal (opsional — PTV tidak menampilkan caption di WA)'
    else if (['audio','voice'].includes(currentMediaType)) msgLabel.textContent = 'Keterangan (opsional)'
    else msgLabel.textContent = 'Caption (opsional)'
  }

  const accepts = { image:'image/*', video:'video/*', ptv:'video/mp4,video/*', audio:'audio/*', voice:'audio/*', document:'.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar' }
  if (fileInput) fileInput.accept = accepts[currentMediaType] || ''
  uploadedMediaUrl = ''; uploadedFilename = ''
  const status  = document.getElementById('bc-upload-status')
  const preview = document.getElementById('bc-media-preview')
  const urlInput = document.getElementById('bc-media-url')
  if (status)  { status.textContent = 'Belum ada file'; status.style.color = '' }
  if (preview) { preview.style.display = 'none'; preview.innerHTML = '' }
  if (urlInput) urlInput.value = ''
}

// ── Album Media helpers (Pro+) ────────────────────────────────────────────────
function renderAlbumListC() {
  const list = document.getElementById('bc-album-list')
  const cnt  = document.getElementById('bc-album-count')
  if (cnt) cnt.textContent = `${albumItemsC.length} / 8 item`
  if (!list) return
  if (!albumItemsC.length) {
    list.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:6px 0">Belum ada media di album (minimal 2 foto/video).</div>'
    return
  }
  list.innerHTML = albumItemsC.map((it, idx) => `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--card);border:1px solid var(--border);border-radius:9px;flex-wrap:wrap">
      <span class="badge" style="font-size:10px;background:${it.type === 'video' ? 'rgba(245,158,11,.15);color:#f59e0b' : 'rgba(0,122,255,.14);color:var(--blue)'}">${idx + 1}. ${it.type === 'video' ? 'Video' : 'Foto'}</span>
      <input type="text" class="form-input" value="${escAttr(it.caption || '')}" placeholder="Caption item #${idx + 1} (opsional)" oninput="updateAlbumCaptionC(${idx}, this.value)" style="flex:1;min-width:140px;font-size:12px;padding:5px 8px" />
      <a href="${escAttr(it.url)}" target="_blank" style="font-size:11px;color:var(--blue);text-decoration:none;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(it.name || 'Lihat')}</a>
      <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red);padding:3px 8px" onclick="removeAlbumItemC(${idx})">&times;</button>
    </div>
  `).join('')
}
window.updateAlbumCaptionC = (idx, val) => { if (albumItemsC[idx]) albumItemsC[idx].caption = val }
window.removeAlbumItemC = (idx) => { albumItemsC.splice(idx, 1); renderAlbumListC() }

document.getElementById('bc-album-file-input')?.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || [])
  if (!files.length) return
  const statusEl = document.getElementById('bc-album-status')
  for (const file of files) {
    if (albumItemsC.length >= 8) { Toast.warning('Maksimal 8 foto/video per Album'); break }
    if (statusEl) { statusEl.textContent = `Mengupload "${file.name}"…`; statusEl.style.color = 'var(--blue)' }
    const form = new FormData()
    form.append('file', file)
    try {
      const res  = await fetch('/api/upload/media', { method: 'POST', body: form })
      const data = await res.json()
      if (!data.ok) { Toast.error(`Gagal upload ${file.name}: ${data.message}`); continue }
      const isVid = (file.type || '').startsWith('video/') || /\.(mp4|mov|mkv|webm)$/i.test(file.name)
      albumItemsC.push({ type: isVid ? 'video' : 'image', url: data.url, caption: '', name: file.name })
      renderAlbumListC()
    } catch (err) {
      Toast.error(`Error upload ${file.name}: ${err.message}`)
    }
  }
  if (statusEl) { statusEl.textContent = `${albumItemsC.length} item siap dikirim`; statusEl.style.color = 'var(--green)' }
  e.target.value = ''
})

document.getElementById('btn-add-album-url')?.addEventListener('click', () => {
  if (albumItemsC.length >= 8) { Toast.warning('Maksimal 8 foto/video per Album'); return }
  const urlEl  = document.getElementById('bc-album-url-input')
  const typeEl = document.getElementById('bc-album-url-type')
  const url = urlEl?.value.trim() || ''
  if (!url) { Toast.warning('Masukkan URL foto/video terlebih dahulu'); return }
  albumItemsC.push({ type: typeEl?.value === 'video' ? 'video' : 'image', url, caption: '', name: url.split('/').pop() || 'URL' })
  if (urlEl) urlEl.value = ''
  renderAlbumListC()
})
renderAlbumListC()

// ── SpinText chips & Anti-Banned selector ─────────────────────────────────────
document.querySelectorAll('.spin-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    const chk = document.getElementById('chk-spintext')
    if (chk && chk.disabled) {
      Toast.warning('Fitur SpinText & Variabel membutuhkan paket Basic+. Upgrade di menu Pilih Plan!')
      return
    }
    if (chk && !chk.checked) chk.checked = true
    const ta = document.getElementById('bc-msg')
    if (!ta) return
    const ins = btn.dataset.insert || ''
    const start = ta.selectionStart ?? ta.value.length
    const end   = ta.selectionEnd ?? ta.value.length
    ta.value = ta.value.slice(0, start) + ins + ta.value.slice(end)
    ta.focus()
    ta.selectionStart = ta.selectionEnd = start + ins.length
  })
})

document.getElementById('bc-antibanned-mode')?.addEventListener('change', (e) => {
  const extra = document.getElementById('bc-shield-extra')
  if (extra) extra.style.display = e.target.value === 'shield' ? 'flex' : 'none'
})

// ── Smart WA Number Checker ───────────────────────────────────────────────────
let _lastWaCheckActive = []

window.runWaNumberChecker = async function() {
  let rawList = []
  if (activeTargetMode === 'manual') {
    const ta = document.getElementById('bc-target-manual')
    const extracted = extractAllTargets(ta ? ta.value : '')
    rawList = extracted.numbers || []
  } else {
    const source = selectedJids.size > 0
      ? allContacts.filter(c => selectedJids.has(c.jid))
      : allContacts
    rawList = source.map(c => c.phone || '').filter(Boolean)
  }

  if (!rawList.length) {
    Toast.warning(activeTargetMode === 'manual'
      ? 'Masukkan atau upload daftar nomor terlebih dahulu untuk dicek'
      : 'Belum ada kontak dengan nomor HP yang bisa dicek')
    return
  }

  const btn1 = document.getElementById('btn-check-wa')
  const btn2 = document.getElementById('btn-check-wa-saved')
  const orig1 = btn1 ? btn1.innerHTML : ''
  const orig2 = btn2 ? btn2.innerHTML : ''
  if (btn1) { btn1.disabled = true; btn1.textContent = `Mengecek ${rawList.length} nomor…` }
  if (btn2) { btn2.disabled = true; btn2.textContent = `Mengecek ${rawList.length} nomor…` }

  try {
    const res = await fetch('/api/contacts/check-wa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numbers: rawList })
    })
    const data = await res.json()
    if (!data.ok) {
      Toast.error(data.message || 'Gagal mengecek nomor WA')
      return
    }

    _lastWaCheckActive = data.active || []
    const inactiveCount = (data.inactive || []).length
    const activeCount = _lastWaCheckActive.length

    const qBadge = document.getElementById('wa-check-quota-badge')
    if (qBadge && data.quota) {
      qBadge.textContent = data.quota.limit === -1
        ? 'Kuota: Unlimited'
        : `Kuota: ${data.quota.remaining}/${data.quota.limit} hari ini`
    }

    const box = document.getElementById('wa-check-result-box')
    const summary = document.getElementById('wa-check-summary')
    const applyBtn = document.getElementById('btn-apply-active-wa')
    if (summary) {
      const truncNote = data.truncatedByQuota
        ? `<div style="font-size:11.5px;color:#f59e0b;margin-top:2px">Sebagian nomor terpotong batas kuota harian (dicek ${data.checkedCount} dari ${rawList.length}). Upgrade ke Pro untuk Unlimited!</div>`
        : ''
      summary.innerHTML = `<strong style="color:var(--green)">${activeCount} nomor AKTIF di WhatsApp</strong> · <span style="color:var(--red)">${inactiveCount} tidak terdaftar</span> (dari ${data.checkedCount} dicek)${truncNote}`
    }
    if (applyBtn) {
      applyBtn.disabled = activeCount === 0
      applyBtn.textContent = `Pakai Hanya Nomor Aktif (${activeCount})`
    }
    if (box) box.style.display = ''
    Toast.success(`Selesai: ${activeCount} aktif, ${inactiveCount} tidak aktif`)
  } catch (err) {
    Toast.error('Gagal menghubungi server: ' + err.message)
  } finally {
    if (btn1) { btn1.disabled = false; btn1.innerHTML = orig1 }
    if (btn2) { btn2.disabled = false; btn2.innerHTML = orig2 }
  }
}

window.applyActiveWaNumbers = function() {
  if (!_lastWaCheckActive.length) {
    Toast.warning('Tidak ada nomor aktif untuk diterapkan')
    return
  }
  if (activeTargetMode === 'manual') {
    const ta = document.getElementById('bc-target-manual')
    if (ta) {
      ta.value = _lastWaCheckActive.map(x => x.phone).join('\n')
      ta.dispatchEvent(new Event('input'))
    }
    Toast.success(`Daftar target diperbarui: ${_lastWaCheckActive.length} nomor WA aktif siap broadcast!`)
  } else {
    const activePhoneSet = new Set(_lastWaCheckActive.map(x => x.phone))
    selectedJids.clear()
    allContacts.forEach(c => {
      if (c.phone && activePhoneSet.has(c.phone)) selectedJids.add(c.jid)
    })
    renderContacts()
    Toast.success(`${selectedJids.size} kontak WA aktif terpilih untuk broadcast!`)
  }
}

window.copyActiveWaNumbers = function() {
  if (!_lastWaCheckActive.length) { Toast.warning('Tidak ada nomor aktif'); return }
  const txt = _lastWaCheckActive.map(x => x.phone).join('\n')
  navigator.clipboard?.writeText(txt).then(() => Toast.success(`${_lastWaCheckActive.length} nomor aktif disalin!`))
    .catch(() => Toast.error('Gagal menyalin ke clipboard'))
}

// File upload
document.getElementById('bc-file-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0]
  if (!file) return
  const status  = document.getElementById('bc-upload-status')
  const preview = document.getElementById('bc-media-preview')
  if (status) { status.textContent = `Mengupload "${file.name}"…`; status.style.color = 'var(--blue)' }
  if (preview) { preview.style.display = 'none'; preview.innerHTML = '' }

  const form = new FormData()
  form.append('file', file)
  try {
    const res  = await fetch('/api/upload/media', { method: 'POST', body: form })
    const data = await res.json()
    if (!data.ok) { if (status) { status.textContent = `[Gagal] ${data.message}`; status.style.color = 'var(--red)' }; return }
    uploadedMediaUrl = data.url; uploadedFilename = data.filename || file.name
    if (status) { status.innerHTML = `[OK] <a href="${data.url}" target="_blank" style="color:var(--green)">${data.url}</a>`; status.style.color = '' }
    const urlInput = document.getElementById('bc-media-url')
    if (urlInput) urlInput.value = data.url
    if (preview) {
      if (currentMediaType === 'image') preview.innerHTML = `<img src="${data.url}" style="max-width:240px;border-radius:8px;border:1px solid var(--border)">`
      else if (currentMediaType === 'video' || currentMediaType === 'ptv') preview.innerHTML = `<video src="${data.url}" controls style="max-width:260px;border-radius:${currentMediaType === 'ptv' ? '50%' : '8px'}"></video>`
      else if (['audio','voice'].includes(currentMediaType)) preview.innerHTML = `<audio src="${data.url}" controls style="width:100%"></audio>`
      preview.style.display = preview.innerHTML ? '' : 'none'
    }
  } catch (err) {
    if (status) { status.textContent = `[Gagal] ${err.message}`; status.style.color = 'var(--red)' }
  }
})

document.getElementById('bc-media-url')?.addEventListener('input', e => {
  uploadedMediaUrl = e.target.value.trim()
  uploadedFilename = uploadedMediaUrl.split('/').pop() || 'file'
})

// ── Broadcast submit ──────────────────────────────────────────────────────────
document.getElementById('btn-broadcast-c')?.addEventListener('click', async () => {
  const msg       = document.getElementById('bc-msg')?.value || ''
  const delayMin  = parseInt(document.getElementById('bc-delay-min')?.value, 10) || 3
  const delayMax  = parseInt(document.getElementById('bc-delay-max')?.value, 10) || delayMin
  const finalUrl  = uploadedMediaUrl || document.getElementById('bc-media-url')?.value?.trim() || ''
  const singleMediaTypes = ['image', 'video', 'ptv', 'audio', 'voice', 'document']

  let pollName, pollOptions, pollMultiple
  let eventName, eventDesc, eventStartTime, eventEndTime, eventLocation

  if (currentMediaType === 'text' && !msg.trim()) { Toast.warning('Ketik pesan terlebih dahulu'); return }
  if (singleMediaTypes.includes(currentMediaType) && !finalUrl) { Toast.warning('Upload file atau masukkan URL media'); return }

  if (currentMediaType === 'poll') {
    pollName = document.getElementById('bc-poll-name')?.value.trim() || ''
    pollOptions = (document.getElementById('bc-poll-options')?.value || '').split('\n').map(s => s.trim()).filter(Boolean)
    pollMultiple = document.getElementById('bc-poll-multiple')?.checked || false
    if (!pollName) { Toast.warning('Isi pertanyaan polling terlebih dahulu'); return }
    if (new Set(pollOptions).size < 2 || new Set(pollOptions).size > 12) {
      Toast.warning('Polling wajib memiliki 2 sampai 12 pilihan jawaban unik'); return
    }
  }
  if (currentMediaType === 'event') {
    eventName = document.getElementById('bc-event-name')?.value.trim() || ''
    eventStartTime = document.getElementById('bc-event-start')?.value || ''
    eventEndTime = document.getElementById('bc-event-end')?.value || ''
    eventLocation = document.getElementById('bc-event-location')?.value.trim() || ''
    eventDesc = document.getElementById('bc-event-desc')?.value.trim() || ''
    if (!eventName) { Toast.warning('Nama acara/event wajib diisi'); return }
    if (!eventStartTime) { Toast.warning('Waktu mulai acara wajib diisi'); return }
  }
  if (currentMediaType === 'album') {
    if (albumItemsC.length < 2 || albumItemsC.length > 8) {
      Toast.warning('Album Media wajib berisi 2 sampai 8 foto/video'); return
    }
  }

  let targetJids = [];
  if (activeTargetMode === 'manual') {
    const textarea = document.getElementById('bc-target-manual');
    const result = extractAllTargets(textarea ? textarea.value : '');
    if (!result.numbers.length) {
      Toast.warning('Masukkan nomor telepon atau upload file target terlebih dahulu');
      return;
    }
    targetJids = result.numbers.map(n => n + '@s.whatsapp.net');
  } else {
    if (selectedJids.size === 0) {
      Toast.warning('Pilih minimal 1 kontak dari daftar di bawah');
      return;
    }
    targetJids = [...selectedJids];
  }

  const abMode = document.getElementById('bc-antibanned-mode')?.value || 'none'
  const isWarmUp = abMode === 'warmup'
  const isShield = abMode === 'shield'
  const isBasicAB = abMode === 'basic'
  const batchSize = parseInt(document.getElementById('bc-batch-size')?.value, 10) || 15
  const batchRestSec = parseInt(document.getElementById('bc-batch-rest-sec')?.value, 10) || 40
  const useSpintext = document.getElementById('chk-spintext')?.checked || false

  const typeLabel = {
    text:'Teks', image:'Foto', video:'Video', ptv:'Video Bulat (PTV)',
    audio:'Audio', voice:'Voice Note', document:'Dokumen',
    poll:'Polling', event:'Event', album:`Album (${albumItemsC.length} media)`
  }[currentMediaType] || currentMediaType
  const abLabel = { none:'Standar', basic:'Anti-Banned Basic', shield:'Full Shield', warmup:'Warm-Up (Maks 30)' }[abMode] || 'Standar'

  if (!await Dialog.confirm(`Broadcast Private [${typeLabel}] ke ${isWarmUp && targetJids.length > 30 ? '30 (limit Warm-Up dari ' + targetJids.length + ')' : targetJids.length} nomor target\nDelay: ${delayMin}–${delayMax}s · Proteksi: ${abLabel}${useSpintext ? ' · SpinText Aktif' : ''}`, { title: 'Kirim Broadcast?' })) return

  const jids = targetJids;
  try {
    const res  = await fetch('/api/contacts/broadcast', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jids, message: msg, delay: delayMin, delayMax,
        mediaType: currentMediaType,
        mediaUrl: finalUrl || undefined,
        mediaFilename: uploadedFilename || undefined,
        pollName, pollOptions, pollMultiple,
        eventName, eventDesc,
        eventStartTime: eventStartTime ? new Date(eventStartTime).toISOString() : undefined,
        eventEndTime:   eventEndTime ? new Date(eventEndTime).toISOString() : undefined,
        eventLocation,
        albumItems: currentMediaType === 'album' ? albumItemsC.map(({ type, url, caption }) => ({ type, url, caption })) : undefined,
        useSpintext,
        antiBannedMode: isWarmUp ? 'shield' : abMode,
        simulateTyping: isBasicAB || isShield || isWarmUp,
        batchRest:      isShield || isWarmUp,
        batchSize,
        batchRestSec,
        warmUp:         isWarmUp
      })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal'); return }

    document.getElementById('bc-form').style.display     = 'none'
    document.getElementById('bc-progress').style.display = ''
    document.getElementById('bc-prog-title').textContent = `Mengirim ke ${data.total} kontak…`
    document.getElementById('bc-prog-sub').textContent   = 'Memulai…'
    document.getElementById('bc-bar').style.width = '0%'
    document.getElementById('bc-sent').textContent  = '0'
    document.getElementById('bc-failed').textContent = '0'
    document.getElementById('bc-log').innerHTML = ''
    document.getElementById('btn-bc-done').style.display = 'none'
    _resetContactBCControls()
  } catch (err) { Toast.error('Error: ' + err.message) }
})

let _contactBCPaused = false

function _resetContactBCControls() {
  _contactBCPaused = false
  const pBtn = document.getElementById('btn-bc-pause')
  const sBtn = document.getElementById('btn-bc-stop')
  const dBtn = document.getElementById('btn-bc-done')
  if (pBtn) {
    pBtn.style.display = ''
    pBtn.textContent = 'Jeda'
    pBtn.style.color = '#ff9f0a'
    pBtn.style.borderColor = 'rgba(255,159,10,.3)'
    pBtn.style.background = 'rgba(255,159,10,.12)'
  }
  if (sBtn) sBtn.style.display = ''
  if (dBtn) dBtn.style.display = 'none'
}

document.getElementById('btn-bc-pause')?.addEventListener('click', async () => {
  if (_contactBCPaused) {
    const res  = await fetch('/api/broadcast/resume', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _contactBCPaused = false
      const btn = document.getElementById('btn-bc-pause')
      if (btn) {
        btn.textContent = 'Jeda'
        btn.style.color = '#ff9f0a'
        btn.style.borderColor = 'rgba(255,159,10,.3)'
        btn.style.background = 'rgba(255,159,10,.12)'
      }
      Toast.success('Broadcast dilanjutkan')
    } else {
      Toast.error(data.message || 'Gagal melanjutkan broadcast')
    }
  } else {
    const res  = await fetch('/api/broadcast/pause', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _contactBCPaused = true
      const btn = document.getElementById('btn-bc-pause')
      if (btn) {
        btn.textContent = 'Lanjutkan'
        btn.style.color = 'var(--green)'
        btn.style.borderColor = 'rgba(52,199,89,.3)'
        btn.style.background = 'rgba(52,199,89,.12)'
      }
      Toast.info('Broadcast dijeda')
    } else {
      Toast.error(data.message || 'Gagal menjeda broadcast')
    }
  }
})

document.getElementById('btn-bc-stop')?.addEventListener('click', async () => {
  if (!await Dialog.confirm('Hentikan broadcast kontak ini sekarang?', { title: 'Stop Broadcast?', okText: 'Hentikan', danger: true })) return
  const res  = await fetch('/api/broadcast/stop', { method: 'POST' })
  const data = await res.json()
  if (data.ok) {
    Toast.info('Broadcast dihentikan')
  } else {
    Toast.error(data.message || 'Gagal menghentikan broadcast')
  }
})

document.getElementById('btn-bc-done')?.addEventListener('click', () => {
  document.getElementById('bc-progress').style.display = 'none'
  document.getElementById('bc-form').style.display     = ''
  document.getElementById('bc-log').innerHTML = ''
})

// ── Socket progress ───────────────────────────────────────────────────────────
if (socket) {
  socket.on('broadcast:progress', data => {
    const bar    = document.getElementById('bc-bar')
    const title  = document.getElementById('bc-prog-title')
    const sub    = document.getElementById('bc-prog-sub')
    const sent   = document.getElementById('bc-sent')
    const failed = document.getElementById('bc-failed')
    const log    = document.getElementById('bc-log')
    const done   = document.getElementById('btn-bc-done')
    const pBtn   = document.getElementById('btn-bc-pause')
    const sBtn   = document.getElementById('btn-bc-stop')

    // Pastikan progress container tampil jika sedang berjalan
    if (data.type === 'sending' || data.type === 'sent' || data.type === 'failed' || data.type === 'start' || data.type === 'resting') {
      const progEl = document.getElementById('bc-progress')
      const formEl = document.getElementById('bc-form')
      if (progEl && progEl.style.display === 'none') {
        progEl.style.display = ''
        if (formEl) formEl.style.display = 'none'
      }
      if (bar) bar.classList.add('active', 'running')
      if (pBtn) pBtn.style.display = ''
      if (sBtn) sBtn.style.display = ''
      if (done) done.style.display = 'none'
    }

    if (sent)   sent.textContent   = data.sent   ?? 0
    if (failed) failed.textContent = data.failed ?? 0
    const pct = data.total > 0 ? Math.round((data.current || 0) / data.total * 100) : 0
    if (bar) bar.style.width = pct + '%'

    if (data.type === 'sending') {
      const label = jidLabel(data.jid)
      if (sub) sub.textContent = `[${data.current}/${data.total}] Mengirim ke ${label}…`
    } else if (data.type === 'resting') {
      const rMsg = data.reason || `Anti-Banned Shield: istirahat ${data.waitSec || 30} detik agar nomor aman…`
      if (sub) sub.textContent = rMsg
      appendLog(log, 'sent', `⏸ ${rMsg}`)
    } else if (data.type === 'sent') {
      appendLog(log, 'sent', `✓ ${jidLabel(data.jid)}`)
    } else if (data.type === 'failed') {
      appendLog(log, 'failed', `✗ ${jidLabel(data.jid)} — ${data.reason || ''}`)
    } else if (data.type === 'paused') {
      _contactBCPaused = true
      if (bar) bar.classList.remove('running')
      if (pBtn) {
        pBtn.textContent = 'Lanjutkan'
        pBtn.style.color = 'var(--green)'
        pBtn.style.borderColor = 'rgba(52,199,89,.3)'
        pBtn.style.background = 'rgba(52,199,89,.12)'
      }
      if (sub) sub.textContent = data.reason || 'Broadcast dijeda'
    } else if (data.type === 'resumed') {
      _contactBCPaused = false
      if (bar) bar.classList.add('running')
      if (pBtn) {
        pBtn.textContent = 'Jeda'
        pBtn.style.color = '#ff9f0a'
        pBtn.style.borderColor = 'rgba(255,159,10,.3)'
        pBtn.style.background = 'rgba(255,159,10,.12)'
      }
      if (sub) sub.textContent = 'Melanjutkan pengiriman…'
    } else if (data.type === 'done') {
      if (bar) bar.classList.remove('running')
      if (title) title.textContent = 'Broadcast selesai'
      if (sub)   sub.textContent   = `${data.sent} terkirim, ${data.failed} gagal dari ${data.total} kontak`
      if (bar)   bar.style.width   = '100%'
      if (pBtn)  pBtn.style.display = 'none'
      if (sBtn)  sBtn.style.display = 'none'
      if (done)  done.style.display = ''
      loadHistory()
    } else if (data.type === 'aborted') {
      if (bar) bar.classList.remove('running')
      if (title) title.textContent = 'Broadcast dihentikan'
      if (sub)   sub.textContent   = data.reason || 'Bot terputus / dihentikan'
      if (pBtn)  pBtn.style.display = 'none'
      if (sBtn)  sBtn.style.display = 'none'
      if (done)  done.style.display = ''
      loadHistory()
    }
  })
}

// Cek active broadcast saat load
async function syncActiveContactBroadcast() {
  try {
    const res  = await fetch('/api/broadcast/status')
    const data = await res.json()
    if (data.active && data.mode === 'broadcast' && data.type === 'contact') {
      const progEl = document.getElementById('bc-progress')
      const formEl = document.getElementById('bc-form')
      if (progEl) progEl.style.display = ''
      if (formEl) formEl.style.display = 'none'

      const title  = document.getElementById('bc-prog-title')
      const sub    = document.getElementById('bc-prog-sub')
      const sent   = document.getElementById('bc-sent')
      const failed = document.getElementById('bc-failed')
      const bar    = document.getElementById('bc-bar')
      const pBtn   = document.getElementById('btn-bc-pause')
      const sBtn   = document.getElementById('btn-bc-stop')
      const done   = document.getElementById('btn-bc-done')

      if (title) title.textContent = `Mengirim ke ${data.total} kontak…`
      if (sent)  sent.textContent   = data.sent   || 0
      if (failed) failed.textContent = data.failed || 0
      const current = (data.sent || 0) + (data.failed || 0)
      const pct = data.total > 0 ? Math.round(current / data.total * 100) : 0
      if (bar) {
        bar.style.width = pct + '%'
        bar.classList.add('active', 'running')
      }
      _contactBCPaused = !!data.paused || data.status === 'paused'
      if (pBtn) {
        pBtn.style.display = ''
        if (_contactBCPaused) {
          pBtn.textContent = 'Lanjutkan'
          pBtn.style.color = 'var(--green)'
          pBtn.style.borderColor = 'rgba(52,199,89,.3)'
          pBtn.style.background = 'rgba(52,199,89,.12)'
          if (sub) sub.textContent = 'Broadcast kontak dijeda sementara'
        } else {
          pBtn.textContent = 'Jeda'
          pBtn.style.color = '#ff9f0a'
          pBtn.style.borderColor = 'rgba(255,159,10,.3)'
          pBtn.style.background = 'rgba(255,159,10,.12)'
          if (sub) sub.textContent = `[${current}/${data.total}] Mengirim broadcast kontak…`
        }
      }
      if (sBtn) sBtn.style.display = ''
      if (done) done.style.display = 'none'
    }
  } catch {}
}

syncActiveContactBroadcast()

function appendLog(container, type, msg) {
  if (!container) return
  const el = document.createElement('div')
  el.className = `bc-log-item bc-log-${type}`
  el.textContent = msg
  container.appendChild(el)
  container.scrollTop = container.scrollHeight
}

// ── Template modal ────────────────────────────────────────────────────────────
let templates = []

document.getElementById('btn-load-tpl')?.addEventListener('click', async () => {
  await openTplModal()
})

document.getElementById('btn-save-tpl')?.addEventListener('click', async () => {
  const name = await Dialog.prompt('Nama template:', { title: 'Simpan Template', placeholder: 'Contoh: Promo Ramadan…' })
  if (!name?.trim()) return
  const msg      = document.getElementById('bc-msg')?.value || ''
  const mediaUrl = uploadedMediaUrl || document.getElementById('bc-media-url')?.value?.trim() || ''
  const res  = await fetch('/api/templates', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), message: msg, mediaType: currentMediaType, mediaUrl: mediaUrl || null, mediaFilename: uploadedFilename || null })
  })
  const data = await res.json()
  if (data.ok) Toast.success(`Template "${name.trim()}" tersimpan!`)
  else Toast.error('Gagal: ' + data.message)
})

async function openTplModal() {
  const overlay = document.getElementById('tpl-overlay')
  const drawer  = document.getElementById('tpl-drawer')
  const body    = document.getElementById('tpl-list')
  if (!overlay) return
  overlay.style.display = ''
  requestAnimationFrame(() => drawer?.classList.add('open'))
  if (body) body.innerHTML = '<div style="color:var(--text-3);padding:20px;text-align:center">Memuat…</div>'

  try {
    const res  = await fetch('/api/templates')
    const data = await res.json()
    templates  = data.templates || []
    if (!templates.length) {
      body.innerHTML = '<div style="color:var(--text-3);padding:20px;text-align:center">Belum ada template tersimpan</div>'
      return
    }
    body.innerHTML = templates.map(t => `
      <div style="border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:8px;cursor:pointer;transition:background .15s"
           onmouseenter="this.style.background='var(--surface-2)'" onmouseleave="this.style.background=''"
           onclick="applyTemplate('${t.id}')">
        <div style="font-weight:600;font-size:13px">${escHtml(t.name)}</div>
        <div style="font-size:12px;color:var(--text-3);margin-top:3px">${{'text':'Teks','image':'Foto','video':'Video','audio':'Audio','voice':'Voice','document':'Dok'}[t.mediaType]||'Teks'} ${t.message ? escHtml(t.message.slice(0,60)) + (t.message.length>60?'…':'') : '(tidak ada teks)'}</div>
        <button onclick="event.stopPropagation();deleteTpl('${t.id}', this)" class="btn btn-ghost btn-sm" style="color:var(--red);padding:2px 6px;margin-top:4px;font-size:11px">Hapus</button>
      </div>
    `).join('')
  } catch {
    if (body) body.innerHTML = '<div style="color:var(--red);padding:20px">Gagal memuat template</div>'
  }
}

window.applyTemplate = function(id) {
  const t = templates.find(x => x.id === id)
  if (!t) return
  // set media type
  const typeBtn = document.querySelector(`#bc-type-tabs .bc-type-btn[data-type="${t.mediaType || 'text'}"]`)
  if (typeBtn) { document.querySelectorAll('#bc-type-tabs .bc-type-btn').forEach(b => b.classList.remove('active')); typeBtn.classList.add('active'); currentMediaType = t.mediaType || 'text'; applyMediaType() }
  // set message
  const msgEl = document.getElementById('bc-msg')
  if (msgEl) msgEl.value = t.message || ''
  // set media url
  if (t.mediaUrl) { const urlEl = document.getElementById('bc-media-url'); if (urlEl) urlEl.value = t.mediaUrl; uploadedMediaUrl = t.mediaUrl; uploadedFilename = t.mediaFilename || '' }
  closeTplModal()
}

window.deleteTpl = async function(id, btn) {
  if (!await Dialog.confirm('Hapus template ini?', { title: 'Hapus Template?', danger: true, okText: 'Hapus' })) return
  await fetch(`/api/templates/${id}`, { method: 'DELETE' })
  templates = templates.filter(t => t.id !== id)
  btn.closest('div[onclick]')?.remove()
}

window.closeTplModal = function(e) {
  if (e && e.target !== document.getElementById('tpl-overlay')) return
  const drawer  = document.getElementById('tpl-drawer')
  const overlay = document.getElementById('tpl-overlay')
  drawer?.classList.remove('open')
  setTimeout(() => { if (overlay) overlay.style.display = 'none' }, 280)
}

// ── Auto Broadcast Private Loop ───────────────────────────────────────────────
let autoBCTarget2  = 'all'
let autoBCRunning2 = false

window.setAutoBCTarget = function(t) {
  autoBCTarget2 = t
  document.querySelectorAll('.autobc-target-btn').forEach(b => b.classList.remove('active'))
  document.getElementById(t === 'all' ? 'autobc-t-all' : 'autobc-t-sel')?.classList.add('active')
  const info = document.getElementById('autobc-target-info')
  if (info) info.textContent = t === 'all'
    ? 'Akan kirim ke semua kontak tersimpan'
    : `Akan kirim ke ${selectedJids.size} kontak yang dipilih`
}

// Keep sel count badge in sync
const _origUpdateSelBadge2 = updateSelBadge
updateSelBadge = function() {
  _origUpdateSelBadge2()
  const el = document.getElementById('autobc-sel-count')
  if (el) el.textContent = selectedJids.size
  const schEl = document.getElementById('sch-sel-count-c')
  if (schEl) schEl.textContent = selectedJids.size
  if (autoBCTarget2 === 'selected') {
    const info = document.getElementById('autobc-target-info')
    if (info) info.textContent = `Akan kirim ke ${selectedJids.size} kontak yang dipilih`
  }
}

document.getElementById('autobc-hdr')?.addEventListener('click', () => {
  const body    = document.getElementById('autobc-body')
  const chevron = document.getElementById('autobc-chevron')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display     = open ? 'none' : ''
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
})

document.getElementById('btn-autobc-start')?.addEventListener('click', async () => {
  const msg    = document.getElementById('autobc-msg')?.value || ''
  const dmin   = parseInt(document.getElementById('autobc-dmin')?.value,   10) || 10
  const dmax   = parseInt(document.getElementById('autobc-dmax')?.value,   10) || 20
  const cdelay = parseInt(document.getElementById('autobc-cdelay')?.value, 10) || 0

  if (!msg.trim()) { Toast.warning('Ketik pesan terlebih dahulu'); return }

  const jids = autoBCTarget2 === 'all'
    ? allContacts.map(c => c.jid)
    : [...selectedJids]

  if (!jids.length) {
    Toast.warning(autoBCTarget2 === 'selected' ? 'Pilih kontak dulu dari daftar di bawah' : 'Belum ada kontak tersimpan. Import dulu dari grup.')
    return
  }

  const cycleInfo = cdelay > 0 ? `, jeda ${cdelay}s antar siklus` : ', langsung ulang'
  if (!await Dialog.confirm(`Mulai Auto Private BC ke ${jids.length} kontak\nDelay: ${dmin}–${dmax}s per kirim${cycleInfo}\n\nAkan berjalan terus tanpa batas!\nHentikan manual dengan tombol Stop.`, { title: 'Mulai Auto BC?' })) return

  try {
    const res  = await fetch('/api/autobc/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jids, message: msg, delayMin: dmin * 1000, delayMax: dmax * 1000, cycleDelay: cdelay * 1000, type: 'contact' })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal memulai Auto BC'); return }
    _showAutoBCRunning2()
  } catch (err) { Toast.error('Error: ' + err.message) }
})

document.getElementById('btn-autobc-stop')?.addEventListener('click', async () => {
  if (!await Dialog.confirm('Hentikan Auto BC sekarang?', { title: 'Stop Auto BC?', okText: 'Hentikan', danger: true })) return
  await fetch('/api/autobc/stop', { method: 'POST' })
})

let _autoBCPaused2 = false
document.getElementById('btn-autobc-pause')?.addEventListener('click', async () => {
  if (_autoBCPaused2) {
    const res  = await fetch('/api/autobc/resume', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _autoBCPaused2 = false
      const btn = document.getElementById('btn-autobc-pause')
      if (btn) { btn.textContent = 'Jeda'; btn.style.color = '#ff9f0a'; btn.style.borderColor = 'rgba(255,159,10,.3)'; btn.style.background = 'rgba(255,159,10,.12)' }
      const dot = document.getElementById('abc-live-dot')
      if (dot) dot.style.animationPlayState = ''
      const lbl = document.getElementById('abc-run-label')
      if (lbl) lbl.textContent = 'Auto Private BC Sedang Berjalan'
    }
  } else {
    const res  = await fetch('/api/autobc/pause', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _autoBCPaused2 = true
      const btn = document.getElementById('btn-autobc-pause')
      if (btn) { btn.textContent = 'Lanjutkan'; btn.style.color = 'var(--green)'; btn.style.borderColor = 'rgba(52,199,89,.3)'; btn.style.background = 'rgba(52,199,89,.12)' }
      const dot = document.getElementById('abc-live-dot')
      if (dot) dot.style.animationPlayState = 'paused'
      const lbl = document.getElementById('abc-run-label')
      if (lbl) lbl.textContent = 'Auto Private BC Dijeda'
    }
  }
})

function _showAutoBCRunning2() {
  autoBCRunning2 = true
  document.getElementById('autobc-cfg').style.display  = 'none'
  document.getElementById('autobc-run').style.display  = 'flex'
  document.getElementById('autobc-badge').style.display = ''
  const body    = document.getElementById('autobc-body')
  const chevron = document.getElementById('autobc-chevron')
  if (body)    body.style.display     = ''
  if (chevron) chevron.style.transform = ''
}

function _showAutoBCStopped2() {
  autoBCRunning2 = false
  document.getElementById('autobc-cfg').style.display  = ''
  document.getElementById('autobc-run').style.display  = 'none'
  document.getElementById('autobc-badge').style.display = 'none'
}

function _abc2Log(msg, type) {
  const log = document.getElementById('abc-log')
  if (!log) return
  const el = document.createElement('div')
  if (type === 'sent')        el.className = 'bc-log-item bc-log-sent'
  else if (type === 'failed') el.className = 'bc-log-item bc-log-failed'
  else { el.className = 'bc-log-item'; el.style.cssText = 'color:var(--text-3);font-size:11px;text-align:center' }
  el.textContent = msg
  log.appendChild(el)
  log.scrollTop = log.scrollHeight
  while (log.children.length > 100) log.removeChild(log.firstChild)
}

if (socket) {
  socket.on('autobc:status', data => {
    const cycleEl    = document.getElementById('abc-cycle')
    const progressEl = document.getElementById('abc-progress')
    const sentEl     = document.getElementById('abc-sent')
    const failedEl   = document.getElementById('abc-failed')
    const barEl      = document.getElementById('abc-bar')
    const subEl      = document.getElementById('abc-sub')

    if (data.totalSent   !== undefined && sentEl)   sentEl.textContent   = data.totalSent
    if (data.totalFailed !== undefined && failedEl) failedEl.textContent = data.totalFailed
    if (data.cycle       !== undefined && cycleEl)  cycleEl.textContent  = data.cycle

    switch (data.type) {
      case 'started':
        _showAutoBCRunning2()
        if (subEl)      subEl.textContent      = `Memulai Auto BC ke ${data.total} kontak…`
        if (barEl)      barEl.style.width      = '0%'
        if (progressEl) progressEl.textContent = `0/${data.total}`
        break

      case 'cycle_start':
        if (subEl)      subEl.textContent      = `Siklus ${data.cycle} dimulai`
        if (progressEl) progressEl.textContent = `0/${data.total}`
        if (barEl)      barEl.style.width      = '0%'
        _abc2Log(`── Siklus ${data.cycle} dimulai ──`, 'info')
        break

      case 'sending': {
        const pct  = data.total > 0 ? Math.round(data.current / data.total * 100) : 0
        if (barEl)      barEl.style.width      = pct + '%'
        if (progressEl) progressEl.textContent = `${data.current}/${data.total}`
        if (subEl) subEl.textContent = `[${data.current}/${data.total}] Mengirim ke ${jidLabel(data.jid)}…`
        break
      }
      case 'sent':
        _abc2Log(`✓ ${jidLabel(data.jid)}`, 'sent')
        break

      case 'failed':
        _abc2Log(`✗ ${jidLabel(data.jid)} — ${data.reason || ''}`, 'failed')
        break

      case 'cycle_done': {
        if (barEl) barEl.style.width = '100%'
        const waitTxt = data.cycleDelay > 0 ? `, jeda ${data.cycleDelay/1000}s…` : ', mengulang…'
        if (subEl) subEl.textContent = `Siklus ${data.cycle} selesai${waitTxt}`
        break
      }
      case 'waiting': {
        const sec = Math.ceil(data.remaining / 1000)
        if (subEl) subEl.textContent = `Menunggu… mulai siklus baru dalam ${sec}s`
        break
      }
      case 'paused':
        if (subEl) subEl.textContent = data.reason || 'Dijeda…'
        break

      case 'stopped':
        _showAutoBCStopped2()
        if (subEl) subEl.textContent = `Dihentikan — ${data.totalSent} terkirim, ${data.cycles} siklus`
        _abc2Log(`── Dihentikan (${data.totalSent} terkirim, ${data.cycles} siklus) ──`, 'info')
        break
    }
  })
}

// ── Schedule Broadcast Private ────────────────────────────────────────────────
document.getElementById('schedule-hdr-c')?.addEventListener('click', () => {
  const body    = document.getElementById('schedule-body-c')
  const chevron = document.getElementById('schedule-chevron-c')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display    = open ? 'none' : 'flex'
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
})

document.getElementById('blacklist-hdr-c')?.addEventListener('click', () => {
  const body    = document.getElementById('blacklist-body-c')
  const chevron = document.getElementById('blacklist-chevron-c')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display    = open ? 'none' : 'flex'
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
  if (!open) renderBlacklistC()
})

document.getElementById('btn-schedule-add-c')?.addEventListener('click', async () => {
  const msg  = document.getElementById('sch-msg-c')?.value || ''
  const time = document.getElementById('sch-time-c')?.value
  const delay = parseInt(document.getElementById('sch-delay-c')?.value, 10) || 3

  if (!msg.trim()) { Toast.warning('Ketik pesan terlebih dahulu'); return }
  if (!time) { Toast.warning('Pilih waktu jadwal terlebih dahulu'); return }
  if (selectedJids.size === 0) { Toast.warning('Pilih minimal 1 kontak dari daftar di bawah'); return }

  const at = new Date(time)
  if (isNaN(at.getTime()) || at <= new Date()) { Toast.warning('Waktu harus di masa mendatang'); return }

  const jids = [...selectedJids]
  const btn  = document.getElementById('btn-schedule-add-c')
  btn.disabled = true; btn.textContent = 'Menyimpan…'

  try {
    const res  = await fetch('/api/schedule', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jids, message: msg, scheduledAt: at.toISOString(), type: 'contact', delay })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal menjadwalkan'); return }
    Toast.success(`Jadwal disimpan! Pesan akan dikirim ke ${jids.length} kontak pada ${at.toLocaleString('id-ID')}`)
    document.getElementById('sch-msg-c').value  = ''
    document.getElementById('sch-time-c').value = ''
    await loadScheduleC()
  } catch (err) { Toast.error('Error: ' + err.message) }
  finally { btn.disabled = false; btn.textContent = 'Tambah ke Jadwal' }
})

async function loadScheduleC() {
  try {
    const res  = await fetch('/api/schedule')
    const data = await res.json()
    const all  = (data.schedules || []).filter(s => s.type === 'contact')
    const badge = document.getElementById('schedule-count-badge-c')
    if (badge) { badge.textContent = `${all.length} terjadwal`; badge.style.display = all.length ? '' : 'none' }
    const wrap = document.getElementById('sch-list-wrap-c')
    const list = document.getElementById('sch-list-c')
    if (!list) return
    if (!all.length) { if (wrap) wrap.style.display = 'none'; return }
    if (wrap) wrap.style.display = ''
    list.innerHTML = all.map(s => {
      const at = new Date(s.scheduledAt).toLocaleString('id-ID')
      return `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--surface-2);border-radius:8px;font-size:13px">
        <div style="flex:1">
          <div style="font-weight:600;color:var(--blue)">${at}</div>
          <div style="color:var(--text-2);margin-top:2px">${escHtml((s.message||'').slice(0,60))}${(s.message||'').length>60?'…':''}</div>
          <div style="font-size:11px;color:var(--text-3);margin-top:2px">${s.jids?.length||0} kontak · delay ${s.delay}s</div>
        </div>
        <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteScheduleC('${s.id}',this)">✕ Batal</button>
      </div>`
    }).join('')
  } catch {}
}

window.deleteScheduleC = async function(id, btn) {
  if (!await Dialog.confirm('Batalkan jadwal ini?', { title: 'Batalkan Jadwal?', danger: true, okText: 'Batalkan' })) return
  await fetch(`/api/schedule/${id}`, { method: 'DELETE' })
  if (btn) btn.closest('div[style]')?.remove()
  await loadScheduleC()
}

// ── Init ──────────────────────────────────────────────────────────────────────
;(async () => {
  if (document.getElementById('ct-grid')) {
    await Promise.all([loadContacts(), loadGroupsForImport(), loadBlacklistC(), loadScheduleC()])
    // Restore auto BC UI if already running
    try {
      const res  = await fetch('/api/autobc/status')
      const data = await res.json()
      if (data.active && data.type === 'contact') {
        _showAutoBCRunning2()
        const cycleEl    = document.getElementById('abc-cycle')
        const sentEl     = document.getElementById('abc-sent')
        const failedEl   = document.getElementById('abc-failed')
        const progressEl = document.getElementById('abc-progress')
        if (cycleEl)    cycleEl.textContent    = data.cycleCount
        if (sentEl)     sentEl.textContent     = data.totalSent
        if (failedEl)   failedEl.textContent   = data.totalFailed
        if (progressEl) progressEl.textContent = `${data.currentIdx + 1}/${data.total}`
        document.getElementById('abc-sub').textContent = 'Sedang berjalan…'
      }
    } catch {}
  }
})()


// ── Manual / File Auto-Detection & Target Management ─────────────────────────
let activeTargetMode = 'manual';

window.setTargetMode = function(mode) {
  activeTargetMode = mode;
  document.querySelectorAll('#target-mode-tabs .filter-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  const manualWrap = document.getElementById('target-mode-manual-wrap');
  const savedWrap  = document.getElementById('target-mode-saved-wrap');
  if (manualWrap) manualWrap.style.display = (mode === 'manual') ? '' : 'none';
  if (savedWrap)  savedWrap.style.display  = (mode === 'saved')  ? '' : 'none';
  updateSelBadge();
};

window.scrollToContactsList = function() {
  document.getElementById('ct-search')?.focus();
  document.getElementById('ct-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function cleanTargetPhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  // Ignore timestamps (13-digit Unix ms)
  if (digits.length === 13 && (digits.startsWith('16') || digits.startsWith('17') || digits.startsWith('18'))) return null;
  if (digits.startsWith('08')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) digits = '62' + digits;
  if (digits.length < 9 || digits.length > 16) return null;
  if (/^(\d)\1+$/.test(digits)) return null;
  return digits;
}

function parseJsonTargetsDeep(data, set) {
  if (!data) return;
  if (Array.isArray(data)) {
    for (const item of data) {
      if (typeof item === 'string' || typeof item === 'number') {
        const c = cleanTargetPhone(item);
        if (c) set.add(c);
      } else if (typeof item === 'object' && item !== null) {
        parseJsonTargetsDeep(item, set);
      }
    }
  } else if (typeof data === 'object' && data !== null) {
    for (const [key, val] of Object.entries(data)) {
      if (typeof val === 'string' || typeof val === 'number') {
        const lk = key.toLowerCase();
        if (/phone|nomor|nohp|hp|wa|whatsapp|telp|mobile|contact|target|jid|number|penerima|user|to/.test(lk)) {
          const c = cleanTargetPhone(val);
          if (c) set.add(c);
        } else if (/^(\+?62|0)?8[0-9]{7,13}$/.test(String(val).replace(/\D/g, ''))) {
          const c = cleanTargetPhone(val);
          if (c) set.add(c);
        }
      } else if (typeof val === 'object' && val !== null) {
        parseJsonTargetsDeep(val, set);
      }
    }
  }
}

function extractTargetsFromText(text, set) {
  if (!text) return;
  const lines = text.split(/[\r\n]+/);
  for (const line of lines) {
    const regex = /(?:^|[^\w+])((?:\+62|62|0)8[0-9\-. \t]{7,15}[0-9]|\+[1-9][0-9\-. \t]{7,16}[0-9]|(?:[0-9]{9,16}@s\.whatsapp\.net))(?:[^\w]|$)/g;
    let m;
    while ((m = regex.exec(line)) !== null) {
      const raw = m[1].replace(/@s\.whatsapp\.net/, '');
      const c = cleanTargetPhone(raw);
      if (c) set.add(c);
    }
    const parts = line.split(/[,;|\t]+/);
    for (let part of parts) {
      part = part.trim().replace(/@s\.whatsapp\.net/, '');
      const pure = part.replace(/[^0-9+]/g, '');
      if (/^(\+?62|0)?8[0-9]{7,13}$/.test(pure) || /^\+[1-9][0-9]{8,15}$/.test(pure)) {
        const c = cleanTargetPhone(pure);
        if (c) set.add(c);
      }
    }
  }
}

function extractAllTargets(input) {
  const set = new Set();
  let totalRawCount = 0;

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed);
        parseJsonTargetsDeep(parsed, set);
      } catch {}
    }
    extractTargetsFromText(input, set);
    const rawMatches = input.match(/[0-9]{8,16}/g) || [];
    totalRawCount = rawMatches.length;
  } else if (typeof input === 'object' && input !== null) {
    parseJsonTargetsDeep(input, set);
    totalRawCount = set.size;
  }

  const numbers = Array.from(set);
  const duplicatesCount = Math.max(0, totalRawCount - numbers.length);
  return { numbers, duplicatesCount };
}

function updateManualStats() {
  const textarea = document.getElementById('bc-target-manual');
  const counter  = document.getElementById('manual-target-counter');
  if (!textarea || !counter) return;
  const result = extractAllTargets(textarea.value);
  counter.textContent = `${result.numbers.length} nomor valid`;
  updateSelBadge();
}

window.dismissDetectBanner = function() {
  const b = document.getElementById('target-detect-banner');
  if (b) b.style.display = 'none';
};

window.handleTargetFile = async function(event) {
  const file = event.target?.files?.[0];
  if (!file) return;

  const fname = file.name || 'file';
  const ext = fname.split('.').pop().toLowerCase();

  try {
    // If Excel file and XLSX is available
    if ((ext === 'xlsx' || ext === 'xls') && typeof XLSX !== 'undefined') {
      const reader = new FileReader();
      reader.onload = function(e) {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const allRows = [];
          for (const sheetName of workbook.SheetNames) {
            const sheet = workbook.Sheets[sheetName];
            const json = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            allRows.push(json);
          }
          const result = extractAllTargets(allRows);
          applyDetectedTargets(result, fname);
        } catch (err) {
          Toast.error('Gagal membaca file Excel: ' + err.message);
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    // Default: read as text (JSON, CSV, TXT, VCF, etc.)
    const reader = new FileReader();
    reader.onload = function(e) {
      try {
        const text = e.target.result || '';
        const result = extractAllTargets(text);
        applyDetectedTargets(result, fname);
      } catch (err) {
        Toast.error('Gagal memproses file: ' + err.message);
      }
    };
    reader.readAsText(file);
  } catch (err) {
    Toast.error('Error saat upload file: ' + err.message);
  } finally {
    event.target.value = '';
  }
};

function applyDetectedTargets(result, fname) {
  const textarea = document.getElementById('bc-target-manual');
  const banner   = document.getElementById('target-detect-banner');
  const textEl   = document.getElementById('target-detect-text');

  if (!result.numbers.length) {
    Toast.warning('Tidak ditemukan nomor WhatsApp valid pada file ' + fname);
    return;
  }

  // Set numbers into textarea (one per line)
  if (textarea) {
    textarea.value = result.numbers.join('\n');
    updateManualStats();
  }

  if (banner && textEl) {
    banner.style.display = 'flex';
    textEl.innerHTML = `Berhasil mendeteksi <b>${result.numbers.length} nomor</b> dari file <code>${escHtml(fname)}</code> (${result.duplicatesCount} duplikat disaring).`;
  }

  Toast.success(`Berhasil mendeteksi ${result.numbers.length} nomor target`);
}

window.formatTargetNumbers = function() {
  const textarea = document.getElementById('bc-target-manual');
  if (!textarea || !textarea.value.trim()) {
    Toast.warning('Masukkan nomor terlebih dahulu');
    return;
  }
  const result = extractAllTargets(textarea.value);
  if (!result.numbers.length) {
    Toast.warning('Tidak ada nomor telepon yang valid');
    return;
  }
  textarea.value = result.numbers.join('\n');
  updateManualStats();
  Toast.success(`Format dirapikan: ${result.numbers.length} nomor valid siap digunakan`);
};

window.saveTargetsToContacts = async function() {
  const textarea = document.getElementById('bc-target-manual');
  if (!textarea || !textarea.value.trim()) {
    Toast.warning('Daftar nomor masih kosong');
    return;
  }
  const result = extractAllTargets(textarea.value);
  if (!result.numbers.length) {
    Toast.warning('Tidak ada nomor valid yang dapat disimpan');
    return;
  }

  const btn = document.getElementById('btn-save-targets-to-db');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan…'; }

  try {
    const res = await fetch('/api/contacts/add-manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numbers: result.numbers, sourceName: 'Input Manual / File' })
    });
    const data = await res.json();
    if (data.ok) {
      Toast.success(`Berhasil menyimpan ${data.added} nomor baru ke Buku Kontak (${data.skipped} sudah ada)`);
      await loadContacts();
    } else {
      Toast.error(data.message || 'Gagal menyimpan kontak');
    }
  } catch (err) {
    Toast.error('Error: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;margin-right:4px"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Simpan ke Buku Kontak`;
    }
  }
};

window.clearTargetInput = function() {
  const textarea = document.getElementById('bc-target-manual');
  if (textarea) textarea.value = '';
  window.dismissDetectBanner();
  updateManualStats();
};

// Drag and drop for dropzone
const dropzone = document.getElementById('target-dropzone');
if (dropzone) {
  dropzone.addEventListener('dragover', e => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files.length) {
      const input = document.getElementById('target-file-input');
      if (input) {
        input.files = e.dataTransfer.files;
        handleTargetFile({ target: input });
      }
    }
  });
}

// Textarea input & paste listeners
document.getElementById('bc-target-manual')?.addEventListener('input', () => {
  updateManualStats();
});
document.getElementById('bc-target-manual')?.addEventListener('paste', () => {
  setTimeout(updateManualStats, 50);
});
