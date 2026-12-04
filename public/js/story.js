// ── WA Story page ─────────────────────────────────────────────────────────────

let currentType    = 'text'
let currentBg      = '#000000'
let uploadedUrl    = ''
let selectedGroups = new Set()
let allGroups      = []

// ── Tipe konten ───────────────────────────────────────────────────────────────
document.querySelectorAll('#story-type-tabs .bc-type-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#story-type-tabs .bc-type-btn').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    currentType = btn.dataset.type
    applyType()
  })
})

function applyType() {
  const secText   = document.getElementById('section-text')
  const secMedia  = document.getElementById('section-media')
  const capSec    = document.getElementById('section-caption')
  const capLabel  = document.getElementById('caption-label')
  const fileInput = document.getElementById('story-file')

  if (currentType === 'text') {
    secText.style.display  = ''
    secMedia.style.display = 'none'
  } else {
    secText.style.display  = 'none'
    secMedia.style.display = 'flex'
    if (currentType === 'audio') {
      capSec.style.display = 'none'
    } else {
      capSec.style.display = ''
      capLabel.textContent = 'Caption (opsional)'
    }
    const accepts = { image: 'image/*', video: 'video/mp4,video/*', audio: 'audio/mp3,audio/mpeg,audio/aac,audio/*' }
    if (fileInput) fileInput.accept = accepts[currentType] || ''
  }

  // Reset upload state
  uploadedUrl = ''
  const status  = document.getElementById('story-upload-status')
  const preview = document.getElementById('story-preview')
  const urlInput = document.getElementById('story-media-url')
  if (status)   { status.textContent = 'Belum ada file'; status.style.color = '' }
  if (preview)  { preview.style.display = 'none'; preview.innerHTML = '' }
  if (urlInput) urlInput.value = ''

  updatePreview()
}

// ── Background color ──────────────────────────────────────────────────────────
document.querySelectorAll('#bg-palette .bg-swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#bg-palette .bg-swatch').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    currentBg = btn.dataset.color
    updatePreview()
  })
})

document.getElementById('bg-custom')?.addEventListener('input', e => {
  currentBg = e.target.value
  document.querySelectorAll('#bg-palette .bg-swatch').forEach(b => b.classList.remove('active'))
  updatePreview()
})

// ── Teks live preview ─────────────────────────────────────────────────────────
document.getElementById('story-text')?.addEventListener('input', updatePreview)

function updatePreview() {
  const frame       = document.getElementById('story-preview-frame')
  const textWrap    = document.getElementById('preview-text-wrap')
  const textContent = document.getElementById('preview-text-content')
  const mediaWrap   = document.getElementById('preview-media-wrap')
  const placeholder = document.getElementById('preview-placeholder')
  if (!frame) return

  if (currentType === 'text') {
    frame.style.background  = currentBg
    textWrap.style.display  = 'flex'
    mediaWrap.style.display = 'none'
    if (placeholder) placeholder.style.display = 'none'

    const txt = document.getElementById('story-text')?.value || ''
    textContent.textContent  = txt || 'Ketik teks di sebelah kiri…'
    textContent.style.color  = currentBg === '#ffffff' ? '#000' : '#fff'
    textContent.style.opacity = txt ? '1' : '0.4'
  } else {
    frame.style.background  = '#111'
    textWrap.style.display  = 'none'
    const finalUrl = uploadedUrl || document.getElementById('story-media-url')?.value?.trim()

    if (finalUrl && currentType !== 'audio') {
      mediaWrap.style.display = 'block'
      if (placeholder) placeholder.style.display = 'none'
      if (currentType === 'image') {
        mediaWrap.innerHTML = `<img src="${finalUrl}" style="width:100%;height:100%;object-fit:contain" />`
      } else if (currentType === 'video') {
        mediaWrap.innerHTML = `<video src="${finalUrl}" style="width:100%;height:100%;object-fit:contain" muted loop autoplay playsinline></video>`
      }
    } else if (finalUrl && currentType === 'audio') {
      mediaWrap.style.display = 'flex'
      mediaWrap.style.cssText = 'display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px;width:100%;height:100%'
      mediaWrap.innerHTML = `
        
        <audio src="${finalUrl}" controls style="width:80%"></audio>
      `
      if (placeholder) placeholder.style.display = 'none'
    } else {
      mediaWrap.style.display = 'none'
      if (placeholder) placeholder.style.display = 'block'
    }
  }
}

// ── File upload ───────────────────────────────────────────────────────────────
document.getElementById('story-file')?.addEventListener('change', async e => {
  const file = e.target.files?.[0]
  if (!file) return

  const status  = document.getElementById('story-upload-status')
  const preview = document.getElementById('story-preview')
  if (status) { status.textContent = `Mengupload "${file.name}"…`; status.style.color = 'var(--blue)' }
  if (preview) { preview.style.display = 'none'; preview.innerHTML = '' }

  const form = new FormData()
  form.append('file', file)
  try {
    const res  = await fetch('/api/upload/media', { method: 'POST', body: form })
    const data = await res.json()
    if (!data.ok) {
      if (status) { status.textContent = `[Gagal] ${data.message}`; status.style.color = 'var(--red)' }
      return
    }
    uploadedUrl = data.url
    const urlInput = document.getElementById('story-media-url')
    if (urlInput) urlInput.value = data.url
    if (status) {
      status.innerHTML = `[OK] <a href="${data.url}" target="_blank" style="color:var(--green)">${data.url}</a>`
      status.style.color = ''
    }
    updatePreview()
  } catch (err) {
    if (status) { status.textContent = `[Gagal] ${err.message}`; status.style.color = 'var(--red)' }
  }
})

document.getElementById('story-media-url')?.addEventListener('input', e => {
  uploadedUrl = e.target.value.trim()
  updatePreview()
})

// ── Load & render grup ────────────────────────────────────────────────────────
document.getElementById('btn-load-groups')?.addEventListener('click', () => loadGroups(true))
document.getElementById('grp-search')?.addEventListener('input', e => renderGrpList(e.target.value.toLowerCase()))

async function loadGroups(force = false) {
  const loading = document.getElementById('grp-list-loading')
  if (loading) loading.style.display = ''
  try {
    const res  = await fetch('/api/groups' + (force ? '?refresh=1' : ''))
    const data = await res.json()
    allGroups  = data.groups || []
    renderGrpList('')
    if (!data.ok) {
      const list = document.getElementById('grp-list')
      if (list) list.innerHTML = '<div style="color:var(--text-3);font-size:13px;text-align:center;padding:16px"><span style="color:var(--yellow)">●</span> Bot belum terhubung — hubungkan bot untuk melihat grup</div>'
    }
  } catch {
    const list = document.getElementById('grp-list')
    if (list) list.innerHTML = '<div style="color:var(--red);font-size:13px">Gagal memuat grup</div>'
  } finally {
    if (loading) loading.style.display = 'none'
  }
}

// ── Quick selection checklist: Semua Grup Terbuka & Pilih Semua ──
const chkStoryOpen = document.getElementById('chk-story-select-open')
const chkStoryAll  = document.getElementById('chk-story-select-all')
const btnStoryClear = document.getElementById('btn-story-clear-all')

chkStoryOpen?.addEventListener('change', () => {
  const openGroups = allGroups.filter(g => !g.announce)
  if (chkStoryOpen.checked) {
    openGroups.forEach(g => selectedGroups.add(g.jid))
  } else {
    openGroups.forEach(g => selectedGroups.delete(g.jid))
  }
  syncStoryChecklist()
  renderGrpList(document.getElementById('grp-search')?.value?.toLowerCase() || '')
})

chkStoryAll?.addEventListener('change', () => {
  if (chkStoryAll.checked) {
    allGroups.forEach(g => selectedGroups.add(g.jid))
  } else {
    selectedGroups.clear()
  }
  syncStoryChecklist()
  renderGrpList(document.getElementById('grp-search')?.value?.toLowerCase() || '')
})

btnStoryClear?.addEventListener('click', () => {
  selectedGroups.clear()
  syncStoryChecklist()
  renderGrpList(document.getElementById('grp-search')?.value?.toLowerCase() || '')
})

function syncStoryChecklist() {
  const openGroups = allGroups.filter(g => !g.announce)
  const isAllOpen = openGroups.length > 0 && openGroups.every(g => selectedGroups.has(g.jid))
  const isAll = allGroups.length > 0 && allGroups.length === selectedGroups.size

  if (chkStoryOpen) chkStoryOpen.checked = isAllOpen
  if (chkStoryAll) chkStoryAll.checked = isAll
  if (btnStoryClear) btnStoryClear.style.display = selectedGroups.size > 0 ? '' : 'none'
  updateGrpCount()
}

function renderGrpList(q) {
  const list = document.getElementById('grp-list')
  if (!list) return
  const filtered = q ? allGroups.filter(g => g.name.toLowerCase().includes(q)) : allGroups

  if (!filtered.length) {
    list.innerHTML = '<div style="color:var(--text-3);font-size:13px;text-align:center;padding:16px">Tidak ada grup ditemukan</div>'
    syncStoryChecklist()
    return
  }

  list.innerHTML = filtered.map(g => {
    const sel = selectedGroups.has(g.jid)
    const isOpen = !g.announce
    return `
    <label style="
      display:flex;align-items:center;gap:10px;padding:10px 12px;
      border:1px solid ${sel ? 'var(--blue)' : 'var(--border)'};
      border-radius:8px;cursor:pointer;transition:all .15s;
      background:${sel ? 'var(--blue-dim)' : 'transparent'};
    ">
      <input type="checkbox" ${sel ? 'checked' : ''} data-jid="${g.jid}"
        style="width:16px;height:16px;accent-color:var(--blue);flex-shrink:0"
        onchange="toggleGrp('${g.jid.replace(/'/g,"\\'")}', this.checked)" />
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(g.name)}</div>
          <span style="font-size:10.5px;font-weight:600;padding:2px 7px;border-radius:4px;flex-shrink:0;${isOpen ? 'background:rgba(52,199,89,0.15);color:var(--green)' : 'background:rgba(255,59,48,0.12);color:var(--red)'}">
            ${isOpen ? 'Terbuka' : 'Tertutup'}
          </span>
        </div>
        <div style="font-size:11px;color:var(--text-3);margin-top:2px;display:flex;align-items:center;gap:8px">
          <span>${g.memberCount} member</span>
          ${g.botIsAdmin ? '<span style="color:var(--blue);font-weight:600">· Bot Admin</span>' : ''}
        </div>
      </div>
    </label>`
  }).join('')

  syncStoryChecklist()
}

window.toggleGrp = function(jid, checked) {
  if (checked) selectedGroups.add(jid)
  else selectedGroups.delete(jid)
  syncStoryChecklist()
  renderGrpList(document.getElementById('grp-search')?.value?.toLowerCase() || '')
}

function updateGrpCount() {
  const el = document.getElementById('grp-selected-count')
  if (el) {
    const openCount = allGroups.filter(g => !g.announce && selectedGroups.has(g.jid)).length
    el.textContent = `${selectedGroups.size} grup dipilih (${openCount} terbuka)`
  }
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
}

// ── Socket.io Progress Listener ───────────────────────────────────────────────
const socket = typeof io !== 'undefined' ? io() : null
if (socket) {
  socket.on('broadcast:progress', (data) => {
    if (!data || !data.type || !data.type.startsWith('story:')) return
    const progBox = document.getElementById('story-progress')
    const bar = document.getElementById('story-bar')
    const pctEl = document.getElementById('story-percent')
    const sentEl = document.getElementById('story-sent')
    const failedEl = document.getElementById('story-failed')
    const subEl = document.getElementById('story-prog-sub')
    const logEl = document.getElementById('story-log')
    const titleEl = document.getElementById('story-prog-title')

    if (progBox) progBox.style.display = ''

    const total = data.total || 1
    const current = data.current || 0
    const sent = data.sent || 0
    const failed = data.failed || 0
    const pct = Math.min(100, Math.round((current / total) * 100))

    if (bar) bar.style.width = `${pct}%`
    if (pctEl) pctEl.textContent = `${pct}%`
    if (sentEl) sentEl.textContent = sent
    if (failedEl) failedEl.textContent = failed

    if (data.type === 'story:start') {
      if (subEl) subEl.textContent = `Memulai pengiriman ke ${total} grup…`
      if (titleEl) {
        titleEl.innerHTML = `<span class="spinner" style="width:15px;height:15px;border-width:2px;display:inline-block"></span><span>Mengirim Story ke Grup…</span>`
      }
      if (logEl) {
        logEl.style.display = 'flex'
        logEl.innerHTML = `<div style="color:var(--text-3)">[${new Date().toLocaleTimeString('id-ID')}] Mulai proses pengiriman story ke ${total} target...</div>`
      }
    } else if (data.type === 'story:sending') {
      if (subEl) subEl.textContent = `Mengirim ke target ${current} dari ${total}…`
    } else if (data.type === 'story:progress') {
      if (subEl) subEl.textContent = `Progres: ${current}/${total} grup selesai (${pct}%)`
      if (logEl) {
        logEl.style.display = 'flex'
        const item = document.createElement('div')
        item.style.color = 'var(--text-2)'
        const jidDisplay = data.jid ? data.jid.split('@')[0] : `Grup ${current}`
        item.textContent = `[${new Date().toLocaleTimeString('id-ID')}] #${current} Target (${jidDisplay}) selesai diproses`
        logEl.appendChild(item)
        logEl.scrollTop = logEl.scrollHeight
      }
    } else if (data.type === 'paused') {
      if (subEl) subEl.textContent = 'Status: Pengiriman story dijeda sementara'
      const pBtn = document.getElementById('btn-story-pause')
      if (pBtn) {
        pBtn.textContent = '▶ Lanjutkan'
        pBtn.style.color = 'var(--green)'
      }
      isStoryPaused = true
    } else if (data.type === 'resumed') {
      if (subEl) subEl.textContent = 'Melanjutkan pengiriman story…'
      const pBtn = document.getElementById('btn-story-pause')
      if (pBtn) {
        pBtn.textContent = 'Jeda'
        pBtn.style.color = ''
      }
      isStoryPaused = false
    } else if (data.type === 'story:done') {
      if (subEl) subEl.textContent = `Selesai! ${sent} terkirim, ${failed} gagal.`
      if (bar) bar.style.width = '100%'
      if (pctEl) pctEl.textContent = '100%'
      if (titleEl) {
        titleEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--green);display:inline-block"><polyline points="20 6 9 17 4 12"/></svg><span style="color:var(--green);font-weight:700">Pengiriman Story Selesai</span>`
      }
      if (logEl) {
        const item = document.createElement('div')
        item.style.color = 'var(--green)'
        item.style.fontWeight = '600'
        item.textContent = `[${new Date().toLocaleTimeString('id-ID')}] Selesai: Berhasil ke ${sent} grup, Gagal ${failed} grup. Tersimpan di Riwayat!`
        logEl.appendChild(item)
        logEl.scrollTop = logEl.scrollHeight
      }
      const postBtn = document.getElementById('btn-post-story')
      if (postBtn) {
        postBtn.disabled = false
        postBtn.textContent = 'Post ke WA Story'
      }
      const pBtn = document.getElementById('btn-story-pause')
      if (pBtn) {
        pBtn.textContent = 'Jeda'
        pBtn.style.color = ''
      }
      isStoryPaused = false
    }
  })
}

// ── Story Pause / Stop Controls ───────────────────────────────────────────────
let isStoryPaused = false

document.getElementById('btn-story-pause')?.addEventListener('click', async () => {
  const pBtn = document.getElementById('btn-story-pause')
  const endpoint = isStoryPaused ? '/api/broadcast/resume' : '/api/broadcast/pause'
  try {
    const res = await fetch(endpoint, { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      isStoryPaused = !isStoryPaused
      if (pBtn) {
        pBtn.textContent = isStoryPaused ? '▶ Lanjutkan' : 'Jeda'
        pBtn.style.color = isStoryPaused ? 'var(--green)' : ''
      }
    }
  } catch (err) {
    console.error('Story pause/resume error:', err)
  }
})

document.getElementById('btn-story-stop')?.addEventListener('click', async () => {
  if (!await Dialog.confirm('Hentikan pengiriman story ini?', { title: 'Hentikan Story' })) return
  try {
    const res = await fetch('/api/broadcast/stop', { method: 'POST' })
    const data = await res.json()
    if (data.ok) {
      const subEl = document.getElementById('story-prog-sub')
      if (subEl) subEl.textContent = 'Pengiriman story telah dihentikan.'
      const btn = document.getElementById('btn-post-story')
      if (btn) {
        btn.disabled = false
        btn.textContent = 'Post ke WA Story'
      }
    }
  } catch (err) {
    console.error('Story stop error:', err)
  }
})

// ── Post story ────────────────────────────────────────────────────────────────
document.getElementById('btn-post-story')?.addEventListener('click', async () => {
  const btn    = document.getElementById('btn-post-story')
  const result = document.getElementById('post-result')
  const progBox = document.getElementById('story-progress')
  const bar = document.getElementById('story-bar')
  const pctEl = document.getElementById('story-percent')
  const sentEl = document.getElementById('story-sent')
  const failedEl = document.getElementById('story-failed')
  const subEl = document.getElementById('story-prog-sub')
  const logEl = document.getElementById('story-log')
  const titleEl = document.getElementById('story-prog-title')

  // Validasi
  if (currentType === 'text') {
    const txt = document.getElementById('story-text')?.value?.trim()
    if (!txt) { showResult('[Gagal] Ketik teks story terlebih dahulu', false); return }
  } else {
    const finalUrl = uploadedUrl || document.getElementById('story-media-url')?.value?.trim()
    if (!finalUrl) { showResult('[Gagal] Upload file atau masukkan URL media', false); return }
  }

  if (selectedGroups.size === 0) {
    showResult('[Gagal] Pilih minimal 1 grup sebagai target', false); return
  }

  const mediaType  = currentType
  const caption    = document.getElementById('story-caption')?.value || ''
  const text       = document.getElementById('story-text')?.value || ''
  const finalUrl   = uploadedUrl || document.getElementById('story-media-url')?.value?.trim() || ''

  const payload = {
    mediaType,
    caption:         mediaType === 'text' ? text : caption,
    bgColor:         currentBg,
    mediaUrl:        mediaType !== 'text' ? finalUrl : undefined,
    targetGroupJids: [...selectedGroups],
  }

  const typeLabel = { text: 'Teks', image: 'Foto', video: 'Video', audio: 'Audio' }[mediaType]
  if (!await Dialog.confirm(`Post Story [${typeLabel}] ke ${selectedGroups.size} grup?`, { title: 'Post Story' })) return

  btn.disabled = true
  btn.textContent = 'Mengirim…'
  if (result) result.style.display = 'none'

  // Reset & buka progress bar
  if (progBox) progBox.style.display = ''
  if (bar) bar.style.width = '0%'
  if (pctEl) pctEl.textContent = '0%'
  if (sentEl) sentEl.textContent = '0'
  if (failedEl) failedEl.textContent = '0'
  if (subEl) subEl.textContent = `Menyiapkan pengiriman ke ${selectedGroups.size} grup…`
  if (titleEl) {
    titleEl.innerHTML = `<span class="spinner" style="width:15px;height:15px;border-width:2px;display:inline-block"></span><span>Mengirim Story ke Grup…</span>`
  }
  if (logEl) {
    logEl.style.display = 'flex'
    logEl.innerHTML = `<div style="color:var(--text-3)">[${new Date().toLocaleTimeString('id-ID')}] Memulai inisialisasi pengiriman story...</div>`
  }

  try {
    const res  = await fetch('/api/story/post', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const data = await res.json()
    if (data.ok) {
      if (data.started) {
        showResult(`[OK] Pengiriman story ke ${data.total} grup dimulai! Pantau progres di bawah atau di <a href="/history" style="color:inherit;text-decoration:underline;font-weight:700">Riwayat Broadcast</a>.`, true)
      } else {
        const info = data.targeted > 0
          ? ` — berhasil ke ${data.targeted} grup${data.failed > 0 ? `, gagal ${data.failed} grup` : ''}`
          : ''
        showResult(`[OK] Story berhasil dipost!${info}. Masuk ke <a href="/history" style="color:inherit;text-decoration:underline;font-weight:700">Riwayat Broadcast</a>.`, true)
        if (bar) bar.style.width = '100%'
        if (pctEl) pctEl.textContent = '100%'
        if (titleEl) {
          titleEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--green);display:inline-block"><polyline points="20 6 9 17 4 12"/></svg><span style="color:var(--green);font-weight:700">Pengiriman Story Selesai</span>`
        }
        btn.disabled = false
        btn.textContent = 'Post ke WA Story'
      }
    } else {
      showResult('[Gagal] ' + (data.message || 'Gagal'), false)
      btn.disabled = false
      btn.textContent = 'Post ke WA Story'
    }
  } catch (err) {
    showResult('[Gagal] Error: ' + err.message, false)
    btn.disabled = false
    btn.textContent = 'Post ke WA Story'
  }
})

function showResult(msg, ok) {
  const el = document.getElementById('post-result')
  if (!el) return
  el.style.display     = ''
  el.innerHTML         = msg
  el.style.background  = ok ? 'rgba(52,199,89,.12)' : 'rgba(255,59,48,.12)'
  el.style.color       = ok ? 'var(--green)' : 'var(--red)'
  el.style.border      = `1px solid ${ok ? 'rgba(52,199,89,.25)' : 'rgba(255,59,48,.25)'}`
}

// ── CSS tambahan: bg-swatch & responsive layout ───────────────────────────────
const style = document.createElement('style')
style.textContent = `
.bg-swatch {
  width: 32px; height: 32px; border-radius: 8px;
  cursor: pointer; border: 2px solid transparent;
  transition: transform .15s, border-color .15s;
  flex-shrink: 0;
}
.bg-swatch:hover { transform: scale(1.15); }
.bg-swatch.active { border-color: #fff; box-shadow: 0 0 0 2px var(--blue); }

@media (max-width: 860px) {
  #story-layout { grid-template-columns: 1fr !important; }
}
`
document.head.appendChild(style)

// ── Init ──────────────────────────────────────────────────────────────────────
updatePreview()
loadGroups()
