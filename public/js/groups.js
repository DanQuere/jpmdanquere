// ── Groups & Broadcast page ───────────────────────────────────────────────────
const socket = typeof io !== 'undefined' ? io({ transports: ['websocket', 'polling'] }) : null

let allGroups    = []    // semua grup dari API
let selectedJids = new Set()
let activeFilter = 'all'
let searchQuery  = ''
let broadcastOpen = true
let currentPage  = 1
const pageSize   = 20
let userQuotas   = null

// ── Media state ───────────────────────────────────────────────────────────────
let currentMediaType  = 'text'   // text | image | video | ptv | audio | voice | document | poll | event | album
let uploadedMediaUrl  = ''
let uploadedFilename  = ''
let albumItems        = []       // [{ type: 'image'|'video', url, caption, name }]

// Media type tab switching (scoped to #bc-type-tabs only, avoid autobc target btns)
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
  const mediaSection = document.getElementById('bc-media-section')
  const mediaTitle   = document.getElementById('bc-media-title')
  const pollSection  = document.getElementById('bc-poll-section')
  const eventSection = document.getElementById('bc-event-section')
  const albumSection = document.getElementById('bc-album-section')
  const msgWrap      = document.getElementById('bc-msg-wrap')
  const msgLabel     = document.getElementById('bc-msg-label')
  const fileInput    = document.getElementById('bc-file-input')

  const isSingleMedia = ['image', 'video', 'ptv', 'audio', 'voice', 'document'].includes(currentMediaType)

  if (mediaSection) mediaSection.style.display = isSingleMedia ? 'flex' : 'none'
  if (pollSection)  pollSection.style.display  = currentMediaType === 'poll' ? 'flex' : 'none'
  if (eventSection) eventSection.style.display = currentMediaType === 'event' ? 'flex' : 'none'
  if (albumSection) albumSection.style.display = currentMediaType === 'album' ? 'flex' : 'none'
  if (msgWrap)      msgWrap.style.display      = ['poll', 'event'].includes(currentMediaType) ? 'none' : ''

  if (mediaTitle) {
    mediaTitle.innerHTML = currentMediaType === 'ptv'
      ? 'Upload Video Bulat (PTV) <span style="color:var(--text-3);font-weight:400">(MP4 rasio 1:1 / vertikal, disarankan &le; 60 detik)</span>'
      : 'Upload Media <span style="color:var(--text-3);font-weight:400">(file &rarr; upload ke CDN, lalu dikirim via URL)</span>'
  }

  if (msgLabel) {
    if (currentMediaType === 'text') msgLabel.textContent = 'Pesan'
    else if (currentMediaType === 'album') msgLabel.textContent = 'Caption Utama Album (opsional — tampil di media pertama)'
    else if (currentMediaType === 'ptv') msgLabel.textContent = 'Catatan Internal (opsional — PTV tidak menampilkan caption di WA)'
    else if (currentMediaType === 'audio' || currentMediaType === 'voice') msgLabel.textContent = 'Keterangan (opsional)'
    else msgLabel.textContent = 'Caption (opsional)'
  }

  // Restrict accepted file types per media type
  if (fileInput) {
    const accepts = {
      image:    'image/*',
      video:    'video/*',
      ptv:      'video/mp4,video/*',
      audio:    'audio/*',
      voice:    'audio/*',
      document: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar',
    }
    fileInput.accept = accepts[currentMediaType] || ''
  }

  // Reset single-media upload state
  uploadedMediaUrl = ''
  uploadedFilename = ''
  const status  = document.getElementById('bc-upload-status')
  const preview = document.getElementById('bc-media-preview')
  const urlInput = document.getElementById('bc-media-url')
  if (status)  status.textContent = 'Belum ada file dipilih'
  if (preview) { preview.style.display = 'none'; preview.innerHTML = '' }
  if (urlInput) urlInput.value = ''
}

// ── Album Media helpers (Pro+) ────────────────────────────────────────────────
function renderAlbumList() {
  const list = document.getElementById('bc-album-list')
  const cnt  = document.getElementById('bc-album-count')
  if (cnt) cnt.textContent = `${albumItems.length} / 8 item`
  if (!list) return
  if (!albumItems.length) {
    list.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:6px 0">Belum ada media di album (minimal 2 foto/video).</div>'
    return
  }
  list.innerHTML = albumItems.map((it, idx) => {
    const safeCap = String(it.caption || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
    const safeUrl = String(it.url || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
    return `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--card);border:1px solid var(--border);border-radius:9px;flex-wrap:wrap">
      <span class="badge" style="font-size:10px;background:${it.type === 'video' ? 'rgba(245,158,11,.15);color:#f59e0b' : 'rgba(0,122,255,.14);color:var(--blue)'}">${idx + 1}. ${it.type === 'video' ? 'Video' : 'Foto'}</span>
      <input type="text" class="form-input" value="${safeCap}" placeholder="Caption item #${idx + 1} (opsional)" oninput="updateAlbumCaption(${idx}, this.value)" style="flex:1;min-width:140px;font-size:12px;padding:5px 8px" />
      <a href="${safeUrl}" target="_blank" style="font-size:11px;color:var(--blue);text-decoration:none;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(it.name || 'Lihat')}</a>
      <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red);padding:3px 8px" onclick="removeAlbumItem(${idx})">&times;</button>
    </div>`
  }).join('')
}

window.updateAlbumCaption = function(idx, val) {
  if (albumItems[idx]) albumItems[idx].caption = val
}
window.removeAlbumItem = function(idx) {
  albumItems.splice(idx, 1)
  renderAlbumList()
}

document.getElementById('bc-album-file-input')?.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || [])
  if (!files.length) return
  const statusEl = document.getElementById('bc-album-status')
  for (const file of files) {
    if (albumItems.length >= 8) { Toast.warning('Maksimal 8 foto/video per Album'); break }
    if (statusEl) { statusEl.textContent = `Mengupload "${file.name}"…`; statusEl.style.color = 'var(--blue)' }
    const form = new FormData()
    form.append('file', file)
    try {
      const res  = await fetch('/api/upload/media', { method: 'POST', body: form })
      const data = await res.json()
      if (!data.ok) { Toast.error(`Gagal upload ${file.name}: ${data.message}`); continue }
      const isVid = (file.type || '').startsWith('video/') || /\.(mp4|mov|mkv|webm)$/i.test(file.name)
      albumItems.push({ type: isVid ? 'video' : 'image', url: data.url, caption: '', name: file.name })
      renderAlbumList()
    } catch (err) {
      Toast.error(`Error upload ${file.name}: ${err.message}`)
    }
  }
  if (statusEl) { statusEl.textContent = `${albumItems.length} item siap dikirim`; statusEl.style.color = 'var(--green)' }
  e.target.value = ''
})

document.getElementById('btn-add-album-url')?.addEventListener('click', () => {
  if (albumItems.length >= 8) { Toast.warning('Maksimal 8 foto/video per Album'); return }
  const urlEl  = document.getElementById('bc-album-url-input')
  const typeEl = document.getElementById('bc-album-url-type')
  const url = urlEl?.value.trim() || ''
  if (!url) { Toast.warning('Masukkan URL foto/video terlebih dahulu'); return }
  albumItems.push({ type: typeEl?.value === 'video' ? 'video' : 'image', url, caption: '', name: url.split('/').pop() || 'URL' })
  if (urlEl) urlEl.value = ''
  renderAlbumList()
})
renderAlbumList()

// ── SpinText chips & Anti-Banned selector ─────────────────────────────────────
document.querySelectorAll('.spin-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    const chk = document.getElementById('chk-spintext')
    if (chk && chk.disabled) {
      Toast.warning('Fitur SpinText & Variabel membutuhkan paket Basic+. Upgrade di menu Pilih Plan!')
      return
    }
    if (chk && !chk.checked) chk.checked = true
    const ta = document.getElementById('broadcast-msg')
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

// File picker → auto upload to top4top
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

    if (!data.ok) {
      if (status) { status.textContent = `[Gagal] Upload gagal: ${data.message}`; status.style.color = 'var(--red)' }
      return
    }

    uploadedMediaUrl = data.url
    uploadedFilename = data.filename || file.name

    if (status) {
      status.innerHTML = `[OK] <a href="${data.url}" target="_blank" style="color:var(--green);word-break:break-all">${data.url}</a>`
      status.style.color = ''
    }

    // Show preview
    if (preview) {
      if (currentMediaType === 'image') {
        preview.innerHTML = `<img src="${data.url}" style="max-width:240px;max-height:180px;border-radius:8px;border:1px solid var(--border)" />`
        preview.style.display = ''
      } else if (currentMediaType === 'video' || currentMediaType === 'ptv') {
        preview.innerHTML = `<video src="${data.url}" controls style="max-width:260px;border-radius:${currentMediaType === 'ptv' ? '50%' : '8px'}"></video>`
        preview.style.display = ''
      } else if (currentMediaType === 'audio' || currentMediaType === 'voice') {
        preview.innerHTML = `<audio src="${data.url}" controls style="width:100%"></audio>`
        preview.style.display = ''
      }
    }

    // Also fill URL input
    const urlInput = document.getElementById('bc-media-url')
    if (urlInput) urlInput.value = data.url

  } catch (err) {
    if (status) { status.textContent = `[Gagal] Error: ${err.message}`; status.style.color = 'var(--red)' }
  }
})

// Manual URL input sync
document.getElementById('bc-media-url')?.addEventListener('input', (e) => {
  uploadedMediaUrl = e.target.value.trim()
  uploadedFilename = uploadedMediaUrl.split('/').pop() || 'file'
})

// ── Blacklist state ───────────────────────────────────────────────────────────
let blacklistedJids = new Set()

async function loadBlacklist() {
  try {
    const res  = await fetch('/api/blacklist')
    const data = await res.json()
    blacklistedJids = new Set((data.blacklist || []).map(b => b.jid))
  } catch {}
}

// ── Quotas & Hidetag UI ───────────────────────────────────────────────────────
async function loadQuotas() {
  try {
    const res  = await fetch('/api/user/quotas')
    const data = await res.json()
    if (data.ok) {
      userQuotas = data
      updateHidetagUI()
    }
  } catch (err) {
    console.error('Failed to load quotas:', err)
  }
}

function updateHidetagUI() {
  const badge = document.getElementById('hidetag-quota-badge')
  const chk   = document.getElementById('chk-hidetag')
  if (!badge) return

  if (!userQuotas || !userQuotas.hidetag) {
    badge.textContent = 'Memuat...'
    return
  }

  const ht = userQuotas.hidetag
  if (ht.limit === 0) {
    badge.textContent = 'Khusus Basic & Pro'
    badge.style.background = 'rgba(255,59,48,.15)'
    badge.style.color = 'var(--red)'
    if (chk) {
      chk.checked = false
      chk.disabled = true
      chk.title = 'Upgrade plan untuk menggunakan fitur Hidetag'
    }
  } else if (ht.limit === -1) {
    badge.textContent = 'Unlimited (Bebas)'
    badge.style.background = 'rgba(52,199,89,.15)'
    badge.style.color = 'var(--green)'
    if (chk) chk.disabled = false
  } else {
    badge.textContent = `Sisa: ${ht.remaining}/${ht.limit} hari ini`
    if (ht.remaining <= 0) {
      badge.style.background = 'rgba(255,59,48,.15)'
      badge.style.color = 'var(--red)'
      if (chk) {
        chk.checked = false
        chk.disabled = true
        chk.title = 'Kuota Hidetag harian Anda sudah habis'
      }
    } else {
      badge.style.background = 'rgba(0,122,255,.15)'
      badge.style.color = 'var(--blue)'
      if (chk) chk.disabled = false
    }
  }
}

// ── Load groups ───────────────────────────────────────────────────────────────
async function loadGroups(refresh = false) {
  showLoading(true)
  loadQuotas()
  try {
    const res  = await fetch('/api/groups' + (refresh ? '?refresh=1' : ''))
    const data = await res.json()

    if (!data.ok) {
      showLoading(false)
      showEmpty(data.message || 'Gagal memuat grup')
      return
    }

    allGroups = data.groups || []
    updateStats()
    renderGroups()
    showLoading(false)

    if (allGroups.length === 0) showEmpty('Bot belum bergabung ke grup manapun')

  } catch (e) {
    showLoading(false)
    showEmpty('Gagal menghubungi server')
  }
}

function showLoading(show) {
  const l = document.getElementById('grp-loading')
  const g = document.getElementById('grp-grid')
  const e = document.getElementById('grp-empty')
  if (l) l.style.display = show ? '' : 'none'
  if (g) g.style.display = show ? 'none' : ''
  if (e) e.style.display = 'none'
}

function showEmpty(msg) {
  const e = document.getElementById('grp-empty')
  const g = document.getElementById('grp-grid')
  if (e) {
    if (msg && (msg.toLowerCase().includes('tidak terhubung') || msg.toLowerCase().includes('belum terhubung'))) {
      e.innerHTML = `<div style="padding:28px 0;display:flex;flex-direction:column;align-items:center;gap:12px">
        <div style="color:var(--text-3);font-size:14px">Bot belum terhubung. Hubungkan bot WhatsApp terlebih dahulu untuk memuat daftar grup.</div>
        <a href="/connect" class="btn btn-sm btn-primary">Hubungkan Bot</a>
      </div>`
    } else {
      e.textContent = msg
    }
    e.style.display = ''
  }
  if (g) g.style.display = 'none'
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function updateStats() {
  const total   = allGroups.length
  const open    = allGroups.filter(g => !g.announce).length
  const closed  = allGroups.filter(g => g.announce).length
  const members = allGroups.reduce((s, g) => s + g.memberCount, 0)

  setEl('stat-total',   total)
  setEl('stat-open',    open)
  setEl('stat-closed',  closed)
  setEl('stat-members', members.toLocaleString('id-ID'))
}

function setEl(id, val) {
  const el = document.getElementById(id)
  if (el) el.textContent = val
}

// ── Render group cards with pagination ────────────────────────────────────────
function renderGroups() {
  const grid = document.getElementById('grp-grid')
  const pag  = document.getElementById('grp-pagination')
  if (!grid) return

  const filtered = allGroups.filter(g => {
    const matchSearch = !searchQuery || g.name.toLowerCase().includes(searchQuery)
    const matchFilter = activeFilter === 'all'
      || (activeFilter === 'open'   && !g.announce)
      || (activeFilter === 'closed' &&  g.announce)
      || (activeFilter === 'admin'  &&  g.botIsAdmin)
    return matchSearch && matchFilter
  })

  if (filtered.length === 0) {
    grid.style.display = 'none'
    if (pag) pag.style.display = 'none'
    const e = document.getElementById('grp-empty')
    if (e) { e.textContent = 'Tidak ada grup ditemukan'; e.style.display = '' }
    return
  }

  const e = document.getElementById('grp-empty')
  if (e) e.style.display = 'none'
  grid.style.display = ''

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  if (currentPage > totalPages) currentPage = totalPages
  if (currentPage < 1) currentPage = 1

  const startIdx = (currentPage - 1) * pageSize
  const endIdx   = Math.min(startIdx + pageSize, filtered.length)
  const pageItems = filtered.slice(startIdx, endIdx)

  grid.innerHTML = pageItems.map(g => {
    const sel  = selectedJids.has(g.jid)
    const mode = g.announce ? 'Tertutup' : 'Terbuka'
    const modeColor = g.announce ? 'var(--red)' : 'var(--green)'
    const adminBadge = g.botIsAdmin
      ? '<span class="grp-badge grp-badge-admin">Admin</span>'
      : ''
    const commBadge = g.isCommunity
      ? '<span class="grp-badge grp-badge-comm">Komunitas</span>'
      : ''

    const isBlacklisted = blacklistedJids.has(g.jid)
    const blBadge = isBlacklisted ? '<span class="grp-badge" style="background:rgba(255,59,48,.15);color:var(--red)">Blacklist</span>' : ''

    return `
    <div class="group-card ${sel ? 'selected' : ''} ${isBlacklisted ? 'blacklisted-card' : ''}" data-jid="${esc(g.jid)}" onclick="toggleCardSelect(this, '${esc(g.jid)}')">
      <div class="group-card-check ${sel ? 'checked' : ''}" onclick="toggleCardSelect(this.parentElement, '${esc(g.jid)}', event)">
        ${sel ? '✓' : ''}
      </div>
      <div class="group-card-body" onclick="openDetail('${esc(g.jid)}', event)">
        <div class="group-card-name">${escHtml(g.name)}</div>
        <div class="group-card-meta">
          <span>&#128100; ${g.memberCount}</span>
          <span style="color:${modeColor}">&#9679; ${mode}</span>
          ${adminBadge}${commBadge}${blBadge}
        </div>
        ${g.desc ? `<div class="group-card-desc">${escHtml(g.desc.slice(0, 80))}${g.desc.length > 80 ? '…' : ''}</div>` : ''}
      </div>
    </div>`
  }).join('')

  if (pag) {
    pag.style.display = 'flex'
    const pInfo = document.getElementById('grp-page-info')
    if (pInfo) {
      pInfo.textContent = `Menampilkan ${startIdx + 1}-${endIdx} dari ${filtered.length} grup`
    }
    const prevBtn = document.getElementById('grp-btn-prev')
    const nextBtn = document.getElementById('grp-btn-next')
    if (prevBtn) prevBtn.disabled = (currentPage <= 1)
    if (nextBtn) nextBtn.disabled = (currentPage >= totalPages)

    const numWrap = document.getElementById('grp-page-numbers')
    if (numWrap) {
      let numsHtml = ''
      const maxButtons = 5
      let startP = Math.max(1, currentPage - 2)
      let endP = Math.min(totalPages, startP + maxButtons - 1)
      if (endP - startP < maxButtons - 1) {
        startP = Math.max(1, endP - maxButtons + 1)
      }

      if (startP > 1) {
        numsHtml += `<button class="btn btn-ghost btn-sm" onclick="goToGroupPage(1)" style="padding:4px 8px;min-width:28px">1</button>`
        if (startP > 2) numsHtml += `<span style="padding:0 4px;color:var(--text-3)">…</span>`
      }

      for (let p = startP; p <= endP; p++) {
        numsHtml += `<button class="btn ${p === currentPage ? 'btn-primary' : 'btn-ghost'} btn-sm" onclick="goToGroupPage(${p})" style="padding:4px 8px;min-width:28px">${p}</button>`
      }

      if (endP < totalPages) {
        if (endP < totalPages - 1) numsHtml += `<span style="padding:0 4px;color:var(--text-3)">…</span>`
        numsHtml += `<button class="btn btn-ghost btn-sm" onclick="goToGroupPage(${totalPages})" style="padding:4px 8px;min-width:28px">${totalPages}</button>`
      }
      numWrap.innerHTML = numsHtml
    }
  }

  updateSelBadge()
}

window.changeGroupPage = function(delta) {
  currentPage += delta
  renderGroups()
  document.getElementById('grp-grid')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

window.goToGroupPage = function(page) {
  currentPage = page
  renderGroups()
  document.getElementById('grp-grid')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function esc(s) { return s.replace(/'/g, "\\'").replace(/"/g, '&quot;') }
function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
}

// ── Selection ─────────────────────────────────────────────────────────────────
function toggleCardSelect(card, jid, e) {
  if (e) e.stopPropagation()
  if (selectedJids.has(jid)) {
    selectedJids.delete(jid)
    card.classList.remove('selected')
    card.querySelector('.group-card-check')?.classList.remove('checked')
    if (card.querySelector('.group-card-check')) card.querySelector('.group-card-check').textContent = ''
  } else {
    selectedJids.add(jid)
    card.classList.add('selected')
    const chk = card.querySelector('.group-card-check')
    if (chk) { chk.classList.add('checked'); chk.textContent = '✓' }
  }
  updateSelBadge()
}

function updateSelBadge() {
  const badge = document.getElementById('selected-badge')
  const info  = document.getElementById('bc-sel-info')
  const n     = selectedJids.size
  if (badge) {
    badge.textContent = `${n} grup dipilih`
    badge.style.display = n > 0 ? '' : 'none'
  }
  if (info) {
    info.textContent = n > 0
      ? `${n} grup dipilih — siap broadcast`
      : 'Pilih grup dari daftar di bawah'
  }
  syncSelectAllCheckbox()
}

// ── Filter & Search ───────────────────────────────────────────────────────────
document.querySelectorAll('.filter-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    activeFilter = btn.dataset.filter
    currentPage = 1
    renderGroups()
  })
})

document.getElementById('grp-search')?.addEventListener('input', e => {
  searchQuery = e.target.value.trim().toLowerCase()
  currentPage = 1
  renderGroups()
})

// ── Broadcast toggle ──────────────────────────────────────────────────────────
document.getElementById('broadcast-toggle')?.addEventListener('click', () => {
  broadcastOpen = !broadcastOpen
  const body    = document.getElementById('broadcast-body')
  const chevron = document.getElementById('broadcast-chevron')
  if (body)    body.style.display    = broadcastOpen ? '' : 'none'
  if (chevron) chevron.style.transform = broadcastOpen ? '' : 'rotate(-90deg)'
})

// ── Select helpers ────────────────────────────────────────────────────────────
const chkSelectAll = document.getElementById('chk-select-all')
const chkLbl       = document.getElementById('chk-select-all-lbl')

function syncSelectAllCheckbox() {
  if (!chkSelectAll) return
  const total = allGroups.length
  const sel   = selectedJids.size
  if (sel === 0) {
    chkSelectAll.checked       = false
    chkSelectAll.indeterminate = false
    if (chkLbl) chkLbl.textContent = 'Pilih Semua'
  } else if (sel >= total && total > 0) {
    chkSelectAll.checked       = true
    chkSelectAll.indeterminate = false
    if (chkLbl) chkLbl.textContent = 'Batalkan Semua'
  } else {
    chkSelectAll.checked       = false
    chkSelectAll.indeterminate = true
    if (chkLbl) chkLbl.textContent = `${sel} dipilih`
  }
}

chkSelectAll?.addEventListener('change', () => {
  if (chkSelectAll.checked) {
    allGroups.forEach(g => selectedJids.add(g.jid))
  } else {
    selectedJids.clear()
  }
  renderGroups()
})

document.getElementById('btn-select-open')?.addEventListener('click', () => {
  selectedJids.clear()
  allGroups.filter(g => !g.announce).forEach(g => selectedJids.add(g.jid))
  renderGroups()
})

document.getElementById('btn-select-admin')?.addEventListener('click', () => {
  selectedJids.clear()
  allGroups.filter(g => g.botIsAdmin).forEach(g => selectedJids.add(g.jid))
  renderGroups()
})

// ── Refresh ───────────────────────────────────────────────────────────────────
async function doRefreshGroups() {
  const btns = [
    document.getElementById('btn-refresh-groups'),
    document.getElementById('btn-refresh-groups-icon'),
    document.getElementById('btn-sync-groups-list'),
    document.getElementById('btn-sync-groups-target'),
  ].filter(Boolean)

  btns.forEach(b => {
    b.disabled = true
    b.style.opacity = '0.6'
  })

  const syncListLbl = document.getElementById('sync-label-list')
  if (syncListLbl) syncListLbl.textContent = 'Memuat…'

  try {
    await loadGroups(true)
    if (typeof Toast !== 'undefined' && Toast.success) {
      Toast.success(`Daftar grup berhasil diperbarui (${allGroups.length} grup ditemukan)`)
    }
  } catch (err) {
    if (typeof Toast !== 'undefined' && Toast.error) {
      Toast.error('Gagal memperbarui data grup: ' + err.message)
    }
  } finally {
    btns.forEach(b => {
      b.disabled = false
      b.style.opacity = ''
    })
    if (syncListLbl) syncListLbl.textContent = 'Reload Grup'
  }
}
document.getElementById('btn-refresh-groups')?.addEventListener('click', doRefreshGroups)
document.getElementById('btn-refresh-groups-icon')?.addEventListener('click', doRefreshGroups)
document.getElementById('btn-sync-groups-list')?.addEventListener('click', doRefreshGroups)
document.getElementById('btn-sync-groups-target')?.addEventListener('click', doRefreshGroups)

// ── Broadcast submit ──────────────────────────────────────────────────────────
document.getElementById('btn-broadcast')?.addEventListener('click', async () => {
  const msg   = document.getElementById('broadcast-msg')?.value || ''
  const delay = parseInt(document.getElementById('broadcast-delay')?.value, 10) || 3

  // Resolve final media URL (upload took priority, else manual URL input)
  const finalMediaUrl = uploadedMediaUrl || document.getElementById('bc-media-url')?.value?.trim() || ''
  const singleMediaTypes = ['image', 'video', 'ptv', 'audio', 'voice', 'document']

  let pollName, pollOptions, pollMultiple
  let eventName, eventDesc, eventStartTime, eventEndTime, eventLocation

  if (currentMediaType === 'text' && !msg.trim()) {
    Toast.warning('Ketik pesan terlebih dahulu'); return
  }
  if (singleMediaTypes.includes(currentMediaType) && !finalMediaUrl) {
    Toast.warning('Upload file atau masukkan URL media terlebih dahulu'); return
  }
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
    if (albumItems.length < 2 || albumItems.length > 8) {
      Toast.warning('Album Media wajib berisi 2 sampai 8 foto/video'); return
    }
  }
  if (selectedJids.size === 0) { Toast.warning('Pilih minimal 1 grup'); return }

  const abMode = document.getElementById('bc-antibanned-mode')?.value || 'none'
  const isWarmUp = abMode === 'warmup'
  const isShield = abMode === 'shield'
  const isBasicAB = abMode === 'basic'
  const batchSize = parseInt(document.getElementById('bc-batch-size')?.value, 10) || 15
  const batchRestSec = parseInt(document.getElementById('bc-batch-rest-sec')?.value, 10) || 40
  const useSpintext = document.getElementById('chk-spintext')?.checked || false

  const typeLabel = {
    text: 'Teks', image: 'Foto', video: 'Video', ptv: 'Video Bulat (PTV)',
    audio: 'Audio', voice: 'Voice Note', document: 'Dokumen',
    poll: 'Polling', event: 'Event', album: `Album (${albumItems.length} media)`
  }[currentMediaType] || currentMediaType

  const abLabel = { none: 'Standar', basic: 'Anti-Banned Basic', shield: 'Full Shield', warmup: 'Warm-Up (Maks 30)' }[abMode] || 'Standar'
  const previewSrc = currentMediaType === 'poll' ? pollName : currentMediaType === 'event' ? eventName : msg.trim()
  const preview = previewSrc.slice(0, 150) + (previewSrc.length > 150 ? '…' : '')
  const confirmMsg = `Broadcast [${typeLabel}] ke ${isWarmUp && selectedJids.size > 30 ? '30 (limit Warm-Up dari ' + selectedJids.size + ')' : selectedJids.size} grup\nDelay: ${delay}s · Proteksi: ${abLabel}${useSpintext ? ' · SpinText Aktif' : ''}\n${preview ? '\nIsi:\n' + preview : ''}`
  if (!await Dialog.confirm(confirmMsg, { title: 'Kirim Broadcast?' })) return

  const jids = [...selectedJids]
  const isHidetag = document.getElementById('chk-hidetag')?.checked || false
  let res, data
  try {
    res  = await fetch('/api/groups/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jids,
        message:       msg,
        delay,
        mediaType:     currentMediaType,
        mediaUrl:      finalMediaUrl || undefined,
        mediaFilename: uploadedFilename || undefined,
        hidetag:       isHidetag,
        pollName, pollOptions, pollMultiple,
        eventName, eventDesc,
        eventStartTime: eventStartTime ? new Date(eventStartTime).toISOString() : undefined,
        eventEndTime:   eventEndTime ? new Date(eventEndTime).toISOString() : undefined,
        eventLocation,
        albumItems: currentMediaType === 'album' ? albumItems.map(({ type, url, caption }) => ({ type, url, caption })) : undefined,
        useSpintext,
        antiBannedMode: isWarmUp ? 'shield' : abMode,
        simulateTyping: isBasicAB || isShield || isWarmUp,
        batchRest:      isShield || isWarmUp,
        batchSize,
        batchRestSec,
        warmUp:         isWarmUp
      })
    })
    data = await res.json()
  } catch (err) {
    Toast.error('Gagal menghubungi server: ' + err.message); return
  }

  if (!data.ok) { Toast.error(data.message || 'Gagal memulai broadcast'); return }
  loadQuotas()

  // Show progress
  document.getElementById('broadcast-form').style.display     = 'none'
  document.getElementById('broadcast-progress').style.display = ''
  document.getElementById('bc-prog-title').textContent = `Mengirim ke ${data.total} grup…`
  document.getElementById('bc-prog-sub').textContent   = 'Memulai broadcast…'
  document.getElementById('bc-bar').style.width = '0%'
  document.getElementById('bc-sent').textContent   = '0'
  document.getElementById('bc-failed').textContent  = '0'
  document.getElementById('bc-log').innerHTML = ''
  document.getElementById('btn-bc-done').style.display = 'none'
  _resetBCControls()
})

let _bcPaused = false

function _resetBCControls() {
  _bcPaused = false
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
  if (_bcPaused) {
    const res  = await fetch('/api/broadcast/resume', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _bcPaused = false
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
      _bcPaused = true
      const btn = document.getElementById('btn-bc-pause')
      if (btn) {
        btn.textContent = '▶ Lanjutkan'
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
  if (!await Dialog.confirm('Hentikan broadcast ini sekarang?', { title: 'Stop Broadcast?', okText: 'Hentikan', danger: true })) return
  const res  = await fetch('/api/broadcast/stop', { method: 'POST' })
  const data = await res.json()
  if (data.ok) {
    Toast.info('Broadcast dihentikan')
  } else {
    Toast.error(data.message || 'Gagal menghentikan broadcast')
  }
})

document.getElementById('btn-bc-done')?.addEventListener('click', () => {
  document.getElementById('broadcast-progress').style.display = 'none'
  document.getElementById('broadcast-form').style.display     = ''
  document.getElementById('bc-log').innerHTML = ''
})

// ── Socket.io broadcast progress ─────────────────────────────────────────────
if (socket) {
  socket.on('broadcast:progress', (data) => {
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
      const progEl = document.getElementById('broadcast-progress')
      const formEl = document.getElementById('broadcast-form')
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
      if (sub) sub.textContent = `[${data.current}/${data.total}] Mengirim ke ${data.jid?.slice(0,20)}…`
    } else if (data.type === 'resting') {
      const rMsg = data.reason || `Anti-Banned Shield: istirahat ${data.waitSec || 30} detik agar nomor aman…`
      if (sub) sub.textContent = rMsg
      appendLog(log, 'sent', `⏸ ${rMsg}`)
    } else if (data.type === 'sent') {
      const name = allGroups.find(g => g.jid === data.jid)?.name || data.jid?.slice(0,20)
      appendLog(log, 'sent', `✓ ${name}`)
    } else if (data.type === 'failed') {
      const name = allGroups.find(g => g.jid === data.jid)?.name || data.jid?.slice(0,20)
      appendLog(log, 'failed', `✗ ${name} — ${data.reason || ''}`)
    } else if (data.type === 'paused') {
      _bcPaused = true
      if (bar) bar.classList.remove('running')
      if (pBtn) {
        pBtn.textContent = '▶ Lanjutkan'
        pBtn.style.color = 'var(--green)'
        pBtn.style.borderColor = 'rgba(52,199,89,.3)'
        pBtn.style.background = 'rgba(52,199,89,.12)'
      }
      if (sub) sub.textContent = data.reason || 'Broadcast dijeda'
    } else if (data.type === 'resumed') {
      _bcPaused = false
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
      if (title) title.textContent = `Broadcast selesai`
      if (sub)   sub.textContent   = `${data.sent} terkirim, ${data.failed} gagal dari ${data.total} grup`
      if (bar)   bar.style.width   = '100%'
      if (pBtn)  pBtn.style.display = 'none'
      if (sBtn)  sBtn.style.display = 'none'
      if (done)  done.style.display = ''
      loadGroupHistory()
    } else if (data.type === 'aborted') {
      if (bar) bar.classList.remove('running')
      if (title) title.textContent = 'Broadcast dihentikan'
      if (sub)   sub.textContent   = data.reason || 'Bot terputus / dihentikan'
      if (pBtn)  pBtn.style.display = 'none'
      if (sBtn)  sBtn.style.display = 'none'
      if (done)  done.style.display = ''
      loadGroupHistory()
    }
  })
}

// Cek active broadcast saat load
async function syncActiveBroadcast() {
  try {
    const res  = await fetch('/api/broadcast/status')
    const data = await res.json()
    if (data.active && data.mode === 'broadcast' && (data.type === 'group' || !data.type)) {
      const progEl = document.getElementById('broadcast-progress')
      const formEl = document.getElementById('broadcast-form')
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

      if (title) title.textContent = `Mengirim ke ${data.total} grup…`
      if (sent)  sent.textContent   = data.sent   || 0
      if (failed) failed.textContent = data.failed || 0
      const current = (data.sent || 0) + (data.failed || 0)
      const pct = data.total > 0 ? Math.round(current / data.total * 100) : 0
      if (bar) {
        bar.style.width = pct + '%'
        bar.classList.add('active', 'running')
      }
      _bcPaused = !!data.paused || data.status === 'paused'
      if (pBtn) {
        pBtn.style.display = ''
        if (_bcPaused) {
          pBtn.textContent = 'Lanjutkan'
          pBtn.style.color = 'var(--green)'
          pBtn.style.borderColor = 'rgba(52,199,89,.3)'
          pBtn.style.background = 'rgba(52,199,89,.12)'
          if (sub) sub.textContent = 'Broadcast dijeda sementara'
        } else {
          pBtn.textContent = 'Jeda'
          pBtn.style.color = '#ff9f0a'
          pBtn.style.borderColor = 'rgba(255,159,10,.3)'
          pBtn.style.background = 'rgba(255,159,10,.12)'
          if (sub) sub.textContent = `[${current}/${data.total}] Mengirim broadcast…`
        }
      }
      if (sBtn) sBtn.style.display = ''
      if (done) done.style.display = 'none'
    }
  } catch {}
}

syncActiveBroadcast()

function appendLog(container, type, msg) {
  if (!container) return
  const el  = document.createElement('div')
  el.className = `bc-log-item bc-log-${type}`
  el.textContent = msg
  container.appendChild(el)
  container.scrollTop = container.scrollHeight
}

// ── Detail drawer ─────────────────────────────────────────────────────────────
window.openDetail = async function(jid, e) {
  if (e) e.stopPropagation()
  const overlay = document.getElementById('detail-overlay')
  const drawer  = document.getElementById('detail-drawer')
  const body    = document.getElementById('dd-body')
  const nameEl  = document.getElementById('dd-name')
  const jidEl   = document.getElementById('dd-jid')

  // Local data first
  const local = allGroups.find(g => g.jid === jid)
  if (nameEl) nameEl.textContent = local?.name || '…'
  if (jidEl)  jidEl.textContent  = jid

  if (body) body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-3)"><div class="spinner" style="margin:0 auto 12px"></div>Memuat detail…</div>`
  if (overlay) overlay.style.display = ''
  requestAnimationFrame(() => drawer?.classList.add('open'))

  try {
    const res  = await fetch(`/api/groups/${encodeURIComponent(jid)}/detail`)
    const data = await res.json()

    if (!data.ok) {
      if (body) body.innerHTML = `<div style="color:var(--red);padding:20px">${data.message}</div>`
      return
    }

    const d   = data.detail
    const fmt = ts => ts ? new Date(ts).toLocaleString('id-ID') : 'Tidak diketahui'
    const yn  = v  => v ? 'Ya' : 'Tidak'
    const na  = v  => v || 'Tidak diketahui'

    const modeGrup     = d.announce ? 'Tertutup (Hanya Admin)' : 'Terbuka (Semua Member)'
    const editInfo     = d.restrict ? 'Hanya Admin' : 'Semua Member'
    const joinApproval = d.joinApprovalMode === undefined || d.joinApprovalMode === null ? 'Unknown' : (d.joinApprovalMode ? 'ON' : 'OFF')
    const memberAdd    = d.memberAddMode === undefined || d.memberAddMode === null ? 'Unknown' : (d.memberAddMode ? 'Admin Only' : 'Semua Member')
    const ephemeral    = d.ephemeralDuration > 0 ? `${d.ephemeralDuration} detik` : 'OFF'

    if (nameEl) nameEl.textContent = d.name

    const invLink = d.inviteLink
      ? `<a href="${d.inviteLink}" target="_blank" style="color:var(--blue);word-break:break-all">${d.inviteLink}</a>`
      : '<span style="color:var(--text-3)">Bot bukan admin / tidak dapat diambil</span>'

    if (body) body.innerHTML = `
      <div class="dd-section">
        <div class="dd-row"><span class="dd-key">ID Grup</span><span class="dd-val mono">${d.jid}</span></div>
        <div class="dd-row"><span class="dd-key">Owner</span><span class="dd-val mono">${na(d.owner)}</span></div>
        <div class="dd-row"><span class="dd-key">Dibuat</span><span class="dd-val">${fmt(d.creation)}</span></div>
      </div>

      <div class="dd-section">
        <div class="dd-label">Anggota</div>
        <div class="dd-stats-row">
          <div class="dd-stat"><div class="dd-stat-val">${d.memberCount}</div><div class="dd-stat-lbl">Total</div></div>
          <div class="dd-stat"><div class="dd-stat-val" style="color:var(--blue)">${d.superAdminCount}</div><div class="dd-stat-lbl">Super Admin</div></div>
          <div class="dd-stat"><div class="dd-stat-val" style="color:var(--purple)">${d.adminCount}</div><div class="dd-stat-lbl">Admin</div></div>
          <div class="dd-stat"><div class="dd-stat-val">${d.memberOnlyCount}</div><div class="dd-stat-lbl">Member</div></div>
        </div>
      </div>

      <div class="dd-section">
        <div class="dd-label">Pengaturan Grup</div>
        <div class="dd-row"><span class="dd-key">Mode Grup</span><span class="dd-val">${modeGrup}</span></div>
        <div class="dd-row"><span class="dd-key">Edit Info</span><span class="dd-val">${editInfo}</span></div>
        <div class="dd-row"><span class="dd-key">Join Approval</span><span class="dd-val">${joinApproval}</span></div>
        <div class="dd-row"><span class="dd-key">Member Add Mode</span><span class="dd-val">${memberAdd}</span></div>
        <div class="dd-row"><span class="dd-key">Pesan Sementara</span><span class="dd-val">${ephemeral}</span></div>
        <div class="dd-row"><span class="dd-key">Bot Admin</span><span class="dd-val">${d.botIsAdmin ? '<span style="color:var(--green)">✓ Ya</span>' : 'Tidak'}</span></div>
      </div>

      <div class="dd-section">
        <div class="dd-label">Komunitas</div>
        <div class="dd-row"><span class="dd-key">Komunitas</span><span class="dd-val">${yn(d.isCommunity)}</span></div>
        <div class="dd-row"><span class="dd-key">Community Announce</span><span class="dd-val">${yn(d.isCommunityAnnounce)}</span></div>
        ${d.linkedParent ? `<div class="dd-row"><span class="dd-key">Parent ID</span><span class="dd-val mono">${d.linkedParent}</span></div>` : ''}
      </div>

      <div class="dd-section">
        <div class="dd-label">Metadata</div>
        <div class="dd-row"><span class="dd-key">Subject Owner</span><span class="dd-val mono">${na(d.subjectOwner)}</span></div>
        <div class="dd-row"><span class="dd-key">Subject Time</span><span class="dd-val">${fmt(d.subjectTime)}</span></div>
        <div class="dd-row"><span class="dd-key">Desc Owner</span><span class="dd-val mono">${na(d.descOwner)}</span></div>
        <div class="dd-row"><span class="dd-key">Desc Time</span><span class="dd-val">${fmt(d.descTime)}</span></div>
        <div class="dd-row"><span class="dd-key">Last Author</span><span class="dd-val mono">${na(d.author)}</span></div>
      </div>

      <div class="dd-section">
        <div class="dd-label">Link Undangan</div>
        <div style="padding:8px 0;word-break:break-all;font-size:13px">${invLink}</div>
      </div>

      ${d.desc ? `
      <div class="dd-section">
        <div class="dd-label">Deskripsi</div>
        <div style="font-size:13px;color:var(--text-2);line-height:1.6;padding:8px 0;white-space:pre-wrap">${escHtml(d.desc)}</div>
      </div>` : ''}

      <div style="padding-top:8px;display:flex;flex-direction:column;gap:8px">
        <button class="btn btn-primary btn-block" onclick="selectGroupFromDetail('${esc(d.jid)}', '${esc(d.name)}', this)">
          ${selectedJids.has(d.jid) ? '✓ Grup Dipilih untuk Broadcast' : '+ Pilih untuk Broadcast'}
        </button>
        <button class="btn btn-block" id="dd-bl-btn"
          style="${blacklistedJids.has(d.jid) ? 'background:rgba(255,59,48,.12);color:#ff3b30;border:1px solid rgba(255,59,48,.3)' : 'background:var(--surface-2);border:1px solid var(--border);color:var(--text-2)'}"
          onclick="toggleBlacklist('${esc(d.jid)}', '${esc(d.name)}', this)">
          ${blacklistedJids.has(d.jid) ? '[OK] Hapus dari Blacklist' : 'Tambah ke Blacklist'}
        </button>
      </div>
    `
  } catch (err) {
    if (body) body.innerHTML = `<div style="color:var(--red);padding:20px">Gagal memuat detail</div>`
  }
}

window.selectGroupFromDetail = function(jid, name, btn) {
  if (selectedJids.has(jid)) {
    selectedJids.delete(jid)
    if (btn) btn.textContent = '+ Pilih untuk Broadcast'
  } else {
    selectedJids.add(jid)
    if (btn) btn.textContent = '✓ Grup Dipilih untuk Broadcast'
  }
  // Update card in grid
  const card = document.querySelector(`.group-card[data-jid="${jid}"]`)
  if (card) {
    card.classList.toggle('selected', selectedJids.has(jid))
    const chk = card.querySelector('.group-card-check')
    if (chk) { chk.classList.toggle('checked', selectedJids.has(jid)); chk.textContent = selectedJids.has(jid) ? '✓' : '' }
  }
  updateSelBadge()
}

window.closeDetail = function(e) {
  if (e?.target === document.getElementById('detail-overlay')) closeDetailPanel()
}

window.closeDetailPanel = function() {
  const drawer  = document.getElementById('detail-drawer')
  const overlay = document.getElementById('detail-overlay')
  drawer?.classList.remove('open')
  setTimeout(() => { if (overlay) overlay.style.display = 'none' }, 280)
}

// ── Auto Broadcast Loop ───────────────────────────────────────────────────────
let autoBCTarget  = 'all'
let autoBCRunning = false

window.setAutoBCTarget = function(t) {
  autoBCTarget = t
  document.querySelectorAll('.autobc-target-btn').forEach(b => b.classList.remove('active'))
  document.getElementById(t === 'all' ? 'autobc-t-all' : 'autobc-t-sel')?.classList.add('active')
  const info = document.getElementById('autobc-target-info')
  if (info) info.textContent = t === 'all'
    ? 'Akan kirim ke semua grup yang diikuti bot'
    : `Akan kirim ke ${selectedJids.size} grup yang dipilih`
}

// Update count badge in auto BC target button and schedule count when selection changes
const _origUpdateSelBadge = updateSelBadge
updateSelBadge = function() {
  _origUpdateSelBadge()
  const el = document.getElementById('autobc-sel-count')
  if (el) el.textContent = selectedJids.size
  const schEl = document.getElementById('sch-sel-count')
  if (schEl) schEl.textContent = selectedJids.size
  if (autoBCTarget === 'selected') {
    const info = document.getElementById('autobc-target-info')
    if (info) info.textContent = `Akan kirim ke ${selectedJids.size} grup yang dipilih`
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

  const jids = autoBCTarget === 'all'
    ? allGroups.map(g => g.jid)
    : [...selectedJids]

  if (!jids.length) {
    Toast.warning(autoBCTarget === 'selected' ? 'Pilih grup dulu dari daftar di bawah' : 'Belum ada grup. Refresh dulu.')
    return
  }

  const cycleInfo = cdelay > 0 ? `, jeda ${cdelay}s antar siklus` : ', langsung ulang'
  if (!await Dialog.confirm(`Mulai Auto Broadcast ke ${jids.length} grup\nDelay: ${dmin}–${dmax}s per kirim${cycleInfo}\n\nAkan berjalan terus tanpa batas!\nHentikan manual dengan tombol Stop.`, { title: 'Mulai Auto BC?' })) return

  try {
    const res  = await fetch('/api/autobc/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jids, message: msg, delayMin: dmin * 1000, delayMax: dmax * 1000, cycleDelay: cdelay * 1000, type: 'group' })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal memulai Auto BC'); return }
    _showAutoBCRunning()
  } catch (err) { Toast.error('Error: ' + err.message) }
})

document.getElementById('btn-autobc-stop')?.addEventListener('click', async () => {
  if (!await Dialog.confirm('Hentikan Auto BC sekarang?', { title: 'Stop Auto BC?', okText: 'Hentikan', danger: true })) return
  await fetch('/api/autobc/stop', { method: 'POST' })
})

let _autoBCPaused = false
document.getElementById('btn-autobc-pause')?.addEventListener('click', async () => {
  if (_autoBCPaused) {
    // Resume
    const res  = await fetch('/api/autobc/resume', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _autoBCPaused = false
      const btn = document.getElementById('btn-autobc-pause')
      if (btn) { btn.textContent = 'Jeda'; btn.style.color = '#ff9f0a'; btn.style.borderColor = 'rgba(255,159,10,.3)'; btn.style.background = 'rgba(255,159,10,.12)' }
      const dot = document.getElementById('abc-live-dot')
      if (dot) dot.style.animationPlayState = ''
      const lbl = document.getElementById('abc-run-label')
      if (lbl) lbl.textContent = 'Auto BC Sedang Berjalan'
    }
  } else {
    // Pause
    const res  = await fetch('/api/autobc/pause', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      _autoBCPaused = true
      const btn = document.getElementById('btn-autobc-pause')
      if (btn) { btn.textContent = '▶ Lanjutkan'; btn.style.color = 'var(--green)'; btn.style.borderColor = 'rgba(52,199,89,.3)'; btn.style.background = 'rgba(52,199,89,.12)' }
      const dot = document.getElementById('abc-live-dot')
      if (dot) dot.style.animationPlayState = 'paused'
      const lbl = document.getElementById('abc-run-label')
      if (lbl) lbl.textContent = 'Auto BC Dijeda'
    }
  }
})

function _showAutoBCRunning() {
  autoBCRunning = true
  document.getElementById('autobc-cfg').style.display  = 'none'
  document.getElementById('autobc-run').style.display  = 'flex'
  document.getElementById('autobc-badge').style.display = ''
  // Auto-open panel
  const body    = document.getElementById('autobc-body')
  const chevron = document.getElementById('autobc-chevron')
  if (body)    body.style.display     = ''
  if (chevron) chevron.style.transform = ''
}

function _showAutoBCStopped() {
  autoBCRunning = false
  document.getElementById('autobc-cfg').style.display  = ''
  document.getElementById('autobc-run').style.display  = 'none'
  document.getElementById('autobc-badge').style.display = 'none'
}

function _abcLog(msg, type) {
  const log = document.getElementById('abc-log')
  if (!log) return
  const el = document.createElement('div')
  if (type === 'sent')   el.className = 'bc-log-item bc-log-sent'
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
        _showAutoBCRunning()
        if (subEl)      subEl.textContent      = `Memulai Auto BC ke ${data.total} grup…`
        if (barEl)      barEl.style.width      = '0%'
        if (progressEl) progressEl.textContent = `0/${data.total}`
        break

      case 'cycle_start':
        if (subEl)      subEl.textContent      = `Siklus ${data.cycle} dimulai`
        if (progressEl) progressEl.textContent = `0/${data.total}`
        if (barEl)      barEl.style.width      = '0%'
        _abcLog(`── Siklus ${data.cycle} dimulai ──`, 'info')
        break

      case 'sending': {
        const pct  = data.total > 0 ? Math.round(data.current / data.total * 100) : 0
        if (barEl)      barEl.style.width      = pct + '%'
        if (progressEl) progressEl.textContent = `${data.current}/${data.total}`
        const name = allGroups.find(g => g.jid === data.jid)?.name || data.jid?.slice(0,20)
        if (subEl) subEl.textContent = `[${data.current}/${data.total}] Mengirim ke ${name}…`
        break
      }
      case 'sent': {
        const name = allGroups.find(g => g.jid === data.jid)?.name || data.jid?.slice(0,20)
        _abcLog(`✓ ${name}`, 'sent')
        break
      }
      case 'failed': {
        const name = allGroups.find(g => g.jid === data.jid)?.name || data.jid?.slice(0,20)
        _abcLog(`✗ ${name} — ${data.reason || ''}`, 'failed')
        break
      }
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
        _showAutoBCStopped()
        if (subEl) subEl.textContent = `Dihentikan — ${data.totalSent} terkirim, ${data.cycles} siklus`
        _abcLog(`── Dihentikan (${data.totalSent} terkirim, ${data.cycles} siklus) ──`, 'info')
        break
    }
  })
}

// ── Blacklist toggle ──────────────────────────────────────────────────────────
window.toggleBlacklist = async function(jid, name, btn) {
  const isBlocked = blacklistedJids.has(jid)
  try {
    const res = await fetch('/api/blacklist', {
      method: isBlocked ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jid, name, type: 'group' })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal'); return }
    if (isBlocked) {
      blacklistedJids.delete(jid)
      if (btn) { btn.textContent = 'Tambah ke Blacklist'; btn.style.cssText = 'background:var(--surface-2);border:1px solid var(--border);color:var(--text-2)' }
    } else {
      blacklistedJids.add(jid)
      if (btn) { btn.textContent = '[OK] Hapus dari Blacklist'; btn.style.cssText = 'background:rgba(255,59,48,.12);color:#ff3b30;border:1px solid rgba(255,59,48,.3)' }
      // Remove from selection if blacklisted
      selectedJids.delete(jid)
    }
    renderGroups()
  } catch (err) { Toast.error('Error: ' + err.message) }
}

// ── Templates ─────────────────────────────────────────────────────────────────
let templates = []

async function loadTemplates() {
  try {
    const res  = await fetch('/api/templates')
    const data = await res.json()
    templates = data.templates || []
    renderTemplateSelect()
  } catch {}
}

function renderTemplateSelect() {
  const sel = document.getElementById('tpl-select')
  if (!sel) return
  sel.innerHTML = '<option value="">— Pilih Template —</option>' +
    templates.map(t => `<option value="${t.id}">${escHtml(t.name)}</option>`).join('')
}

document.getElementById('btn-load-tpl')?.addEventListener('click', () => {
  const sel = document.getElementById('tpl-select')
  const id  = sel?.value
  if (!id) { Toast.warning('Pilih template terlebih dahulu'); return }
  const tpl = templates.find(t => t.id === id)
  if (!tpl) return
  const msgEl = document.getElementById('broadcast-msg')
  if (msgEl) msgEl.value = tpl.message || ''
  // Set media type if any
  if (tpl.mediaType && tpl.mediaType !== 'text') {
    const btn = document.querySelector(`#bc-type-tabs .bc-type-btn[data-type="${tpl.mediaType}"]`)
    if (btn && !btn.disabled) btn.click()
    const urlEl = document.getElementById('bc-media-url')
    if (urlEl && tpl.mediaUrl) urlEl.value = tpl.mediaUrl
  } else {
    const textBtn = document.querySelector('#bc-type-tabs .bc-type-btn[data-type="text"]')
    if (textBtn) textBtn.click()
  }
})

document.getElementById('btn-save-tpl')?.addEventListener('click', async () => {
  const msg  = document.getElementById('broadcast-msg')?.value || ''
  const name = await Dialog.prompt('Nama template:', { title: 'Simpan Template', placeholder: 'Contoh: Promo Ramadan…' })
  if (!name?.trim()) return
  try {
    const res  = await fetch('/api/templates', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), message: msg, mediaType: currentMediaType })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal menyimpan'); return }
    templates.push(data.template)
    renderTemplateSelect()
    Toast.success('Template tersimpan!')
  } catch (err) { Toast.error('Error: ' + err.message) }
})

// ── Schedule panel ────────────────────────────────────────────────────────────
let schedules = []

async function loadSchedules() {
  try {
    const res  = await fetch('/api/schedule')
    const data = await res.json()
    schedules = data.schedules || []
    renderSchedules()
  } catch {}
}

function renderSchedules() {
  const wrap = document.getElementById('sch-list-wrap')
  const list = document.getElementById('sch-list')
  const badge = document.getElementById('schedule-count-badge')
  if (!wrap || !list) return
  if (badge) {
    badge.textContent  = `${schedules.length} terjadwal`
    badge.style.display = schedules.length ? '' : 'none'
  }
  if (!schedules.length) { wrap.style.display = 'none'; return }
  wrap.style.display = ''
  list.innerHTML = schedules.map(s => {
    const at = new Date(s.scheduledAt).toLocaleString('id-ID')
    return `<div style="display:flex;align-items:center;gap:10px;padding:10px;background:var(--surface-2);border-radius:8px;border:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:600">${at}</div>
        <div style="font-size:12px;color:var(--text-3);margin-top:2px">ke ${s.jids.length} grup · "${(s.message||'').slice(0,50)}…"</div>
      </div>
      <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="deleteSchedule('${s.id}', this)">✕</button>
    </div>`
  }).join('')
}

window.deleteSchedule = async function(id, btn) {
  if (!await Dialog.confirm('Hapus jadwal ini?', { title: 'Hapus Jadwal?', danger: true, okText: 'Hapus' })) return
  try {
    await fetch(`/api/schedule/${id}`, { method: 'DELETE' })
    schedules = schedules.filter(s => s.id !== id)
    renderSchedules()
  } catch {}
}

document.getElementById('schedule-hdr')?.addEventListener('click', () => {
  const body    = document.getElementById('schedule-body')
  const chevron = document.getElementById('schedule-chevron')
  const open    = body?.style.display !== 'none'
  if (body)    body.style.display     = open ? 'none' : 'flex'
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
})

document.getElementById('btn-schedule-add')?.addEventListener('click', async () => {
  const msg  = document.getElementById('sch-msg')?.value || ''
  const at   = document.getElementById('sch-time')?.value
  const delay = parseInt(document.getElementById('sch-delay')?.value, 10) || 3

  if (!msg.trim()) { Toast.warning('Ketik pesan terlebih dahulu'); return }
  if (!at) { Toast.warning('Pilih waktu kirim'); return }

  const jids = [...selectedJids]
  if (!jids.length) { Toast.warning('Pilih minimal 1 grup dari daftar di bawah'); return }

  if (!await Dialog.confirm(`Jadwalkan broadcast ke ${jids.length} grup\nWaktu: ${new Date(at).toLocaleString('id-ID')}`, { title: 'Jadwalkan Broadcast?' })) return

  try {
    const res  = await fetch('/api/schedule', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jids, message: msg, scheduledAt: at, type: 'group', delay })
    })
    const data = await res.json()
    if (!data.ok) { Toast.error(data.message || 'Gagal menjadwalkan'); return }
    schedules.push(data.schedule)
    renderSchedules()
    document.getElementById('sch-msg').value = ''
    document.getElementById('sch-time').value = ''
    Toast.success('Broadcast berhasil dijadwalkan!')
  } catch (err) { Toast.error('Error: ' + err.message) }
})

// ── Broadcast History on Groups page ───────────────────────────────────────────
let groupHistoryData = []

async function loadGroupHistory() {
  const list = document.getElementById('grp-history-list')
  const loading = document.getElementById('grp-history-loading')
  if (loading) loading.style.display = ''
  try {
    const res = await fetch('/api/broadcast/history?limit=15')
    const data = await res.json()
    if (loading) loading.style.display = 'none'
    groupHistoryData = (data.history || []).filter(h => (h.type === 'group' || !h.type))
    renderGroupHistory()
  } catch {
    if (loading) loading.style.display = 'none'
    if (list) list.innerHTML = '<div style="color:var(--red);font-size:13px;padding:12px;text-align:center">Gagal memuat riwayat</div>'
  }
}

function renderGroupHistory() {
  const list = document.getElementById('grp-history-list')
  if (!list) return
  if (!groupHistoryData.length) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-3);padding:24px;font-size:13px">Belum ada riwayat broadcast grup</div>'
    return
  }

  list.innerHTML = groupHistoryData.map(h => {
    const at = new Date(h.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
    const media = h.mediaType && h.mediaType !== 'text' ? ` <span style="font-size:11px;color:var(--blue);font-weight:600">[${h.mediaType}]</span>` : ''
    const preview = escHtml((h.messagePreview || h.rawMessage || '—').slice(0, 70))
    const status = h.status || 'completed'

    let statusHtml = ''
    if (status === 'running') {
      statusHtml = `<span class="badge badge-connecting" style="font-size:11px">Berjalan</span>`
    } else if (status === 'paused') {
      statusHtml = `<span class="badge" style="background:rgba(255,159,10,.15);color:#ff9f0a;font-size:11px">Dijeda</span>`
    } else if (status === 'stopped') {
      statusHtml = `<span class="badge badge-disconnected" style="font-size:11px">Dihentikan</span>`
    } else if (status === 'interrupted' || status === 'aborted') {
      statusHtml = `<span class="badge" style="background:rgba(255,149,0,.15);color:#ff9500;font-size:11px">Terhenti</span>`
    } else {
      statusHtml = `<span class="badge badge-connected" style="font-size:11px">Selesai</span>`
    }

    const remCount = h.remainingJids ? h.remainingJids.length : Math.max(0, (h.total || 0) - ((h.sent || 0) + (h.failed || 0)))
    const canContinue = status !== 'completed' && status !== 'running' && remCount > 0

    return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;background:var(--surface-2);border-radius:10px;border:1px solid var(--border);flex-wrap:wrap">
      <div style="flex:1;min-width:200px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
          <span style="font-size:12px;color:var(--text-3);font-weight:600">${at}</span>
          ${statusHtml}
          ${media}
        </div>
        <div style="font-size:13px;color:var(--text);line-height:1.4">${preview}</div>
        <div style="font-size:12px;color:var(--text-3);margin-top:4px">
          <span style="color:var(--green);font-weight:600">${h.sent || 0}</span> terkirim ·
          <span style="color:var(--red);font-weight:600">${h.failed || 0}</span> gagal dari
          <span style="font-weight:600">${h.total || 0}</span> grup
          ${remCount > 0 && status !== 'completed' ? ` · <span style="color:var(--blue)">${remCount} tersisa</span>` : ''}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        ${canContinue ? `<button class="btn btn-sm btn-primary" onclick="continueGroupBroadcast('${h.id}', ${remCount})" style="padding:6px 12px;font-size:12px;font-weight:600">▶ Lanjut (${remCount})</button>` : ''}
        <button class="btn btn-ghost btn-sm" style="color:var(--text-3);padding:6px 8px" onclick="deleteGroupHistory('${h.id}')" title="Hapus riwayat">✕</button>
      </div>
    </div>`
  }).join('')
}

window.continueGroupBroadcast = async function(historyId, remCount) {
  if (!await Dialog.confirm(`Lanjutkan broadcast ke ${remCount} grup yang tersisa?`, { title: 'Lanjutkan Broadcast?', okText: 'Lanjutkan' })) return
  try {
    const res = await fetch(`/api/broadcast/continue/${historyId}`, { method: 'POST' })
    const data = await res.json()
    if (!data.ok) {
      Toast.error(data.message || 'Gagal melanjutkan broadcast')
      return
    }

    // Switch to progress view
    const progEl = document.getElementById('broadcast-progress')
    const formEl = document.getElementById('broadcast-form')
    if (progEl) progEl.style.display = ''
    if (formEl) formEl.style.display = 'none'

    const total = data.originalTotal || data.total
    document.getElementById('bc-prog-title').textContent = `Mengirim ke ${total} grup…`
    document.getElementById('bc-prog-sub').textContent = `Melanjutkan ke ${data.total} sisa target…`
    document.getElementById('btn-bc-done').style.display = 'none'
    _resetBCControls()

    document.getElementById('broadcast-panel')?.scrollIntoView({ behavior: 'smooth' })
    Toast.success(`Broadcast berhasil dilanjutkan!`)
    loadGroupHistory()
  } catch (err) {
    Toast.error('Error: ' + err.message)
  }
}

window.deleteGroupHistory = async function(historyId) {
  if (!await Dialog.confirm('Hapus log riwayat ini?', { title: 'Hapus Riwayat', okText: 'Hapus', danger: true })) return
  try {
    await fetch(`/api/broadcast/history/${historyId}`, { method: 'DELETE' })
    groupHistoryData = groupHistoryData.filter(h => h.id !== historyId)
    renderGroupHistory()
    Toast.success('Riwayat dihapus')
  } catch (err) {
    Toast.error('Gagal menghapus: ' + err.message)
  }
}

document.getElementById('grp-history-toggle')?.addEventListener('click', () => {
  const body = document.getElementById('grp-history-body')
  const chevron = document.getElementById('grp-history-chevron')
  const open = body?.style.display !== 'none'
  if (body) body.style.display = open ? 'none' : ''
  if (chevron) chevron.style.transform = open ? 'rotate(-90deg)' : ''
  if (!open) loadGroupHistory()
})

// ── Init ──────────────────────────────────────────────────────────────────────
;(async () => {
  const hasGrid = document.getElementById('grp-grid')
  if (hasGrid) {
    await Promise.all([loadBlacklist(), loadTemplates(), loadSchedules(), loadGroupHistory()])
    await loadGroups()
    // Restore auto BC UI if it's already running on server
    try {
      const res  = await fetch('/api/autobc/status')
      const data = await res.json()
      if (data.active && data.type === 'group') {
        _showAutoBCRunning()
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
