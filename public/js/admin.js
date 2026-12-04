/* ============================================
   ADMIN PANEL — Client-side JavaScript
   ============================================ */

// ── Toast notifications ──────────────────────
const toastContainer = document.getElementById('admin-toast-container')

function showToast(message, type = 'success') {
  if (!toastContainer) return
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  }
  const toast = document.createElement('div')
  toast.className = `admin-toast toast-${type}`
  toast.innerHTML = `${icons[type] || icons.info} <span>${message}</span>`
  toastContainer.appendChild(toast)
  setTimeout(() => {
    toast.style.transition = 'all 0.3s ease'
    toast.style.opacity = '0'
    toast.style.transform = 'translateX(20px)'
    setTimeout(() => toast.remove(), 300)
  }, 3500)
}

// ── Modal helpers ────────────────────────────
function openModal(id) {
  const m = document.getElementById(id)
  if (m) m.classList.add('open')
  document.body.style.overflow = 'hidden'
}
function closeModal(id) {
  const m = document.getElementById(id)
  if (m) m.classList.remove('open')
  document.body.style.overflow = ''
}
function closeAllModals() {
  document.querySelectorAll('.admin-modal-backdrop').forEach(m => m.classList.remove('open'))
  document.body.style.overflow = ''
}

// Click outside modal to close
document.addEventListener('click', e => {
  if (e.target.classList.contains('admin-modal-backdrop')) closeAllModals()
})

// ESC to close modals & mobile sidebar
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeAllModals()
    adminSidebar?.classList.remove('open')
    adminOverlay?.classList.remove('open')
  }
})

// ── Sidebar toggle ───────────────────────────
const adminSidebar = document.getElementById('admin-sidebar')
const adminOverlay = document.getElementById('admin-overlay')
const adminMenuBtn = document.getElementById('admin-menu-btn')

if (adminMenuBtn) {
  adminMenuBtn.addEventListener('click', () => {
    adminSidebar?.classList.toggle('open')
    adminOverlay?.classList.toggle('open')
  })
}
if (adminOverlay) {
  adminOverlay.addEventListener('click', () => {
    adminSidebar?.classList.remove('open')
    adminOverlay.classList.remove('open')
  })
}

// ── API helper ──────────────────────────────
async function api(method, url, data) {
  const opts = {
    method: method.toUpperCase(),
    headers: { 'Content-Type': 'application/json' },
  }
  if (data && method !== 'GET') opts.body = JSON.stringify(data)
  const res = await fetch(url, opts)
  return res.json()
}

// ── Confirm dialog ──────────────────────────
function showConfirm({ title, desc, type = 'danger', confirmLabel = 'Hapus', onConfirm }) {
  const modalId = '__confirm_modal__'
  let modal = document.getElementById(modalId)
  if (!modal) {
    modal = document.createElement('div')
    modal.id = modalId
    modal.className = 'admin-modal-backdrop'
    modal.innerHTML = `
      <div class="admin-modal admin-modal-sm">
        <div class="admin-modal-body" style="padding:28px 24px 20px; text-align:center">
          <div class="confirm-icon ${type}" id="${modalId}_icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </div>
          <div class="confirm-title" id="${modalId}_title"></div>
          <div class="confirm-desc" id="${modalId}_desc"></div>
        </div>
        <div class="admin-modal-footer">
          <button class="admin-btn admin-btn-ghost" onclick="closeAllModals()">Batal</button>
          <button class="admin-btn admin-btn-danger" id="${modalId}_confirm"></button>
        </div>
      </div>`
    document.body.appendChild(modal)
  }
  document.getElementById(`${modalId}_title`).textContent = title
  document.getElementById(`${modalId}_desc`).textContent = desc
  document.getElementById(`${modalId}_confirm`).textContent = confirmLabel
  const btn = document.getElementById(`${modalId}_confirm`)
  btn.className = `admin-btn admin-btn-${type === 'warning' ? 'warning' : 'danger'}`
  const newBtn = btn.cloneNode(true)
  newBtn.textContent = confirmLabel
  btn.parentNode.replaceChild(newBtn, btn)
  newBtn.addEventListener('click', () => {
    closeAllModals()
    onConfirm && onConfirm()
  })
  openModal(modalId)
}

// ── Search / filter table ────────────────────
function filterTable(inputId, tableId) {
  const input = document.getElementById(inputId)
  const table = document.getElementById(tableId)
  if (!input || !table) return

  // Clear any browser-autofilled value on page load
  input.value = ''

  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim()
    const rows = table.querySelectorAll('tbody tr:not(.table-empty-row):not(.table-noresult-row)')
    let visible = 0
    rows.forEach(row => {
      const text = row.textContent.toLowerCase()
      const show = !q || text.includes(q)
      row.style.display = show ? '' : 'none'
      if (show) visible++
    })
    const noResult = table.querySelector('.table-noresult-row')
    if (noResult) noResult.style.display = (visible === 0 && q) ? '' : 'none'
    const empty = table.querySelector('.table-empty-row')
    if (empty) empty.style.display = rows.length === 0 ? '' : 'none'
  })
}

// ─────────────────────────────────────────────
// PAGE: USERS
// ─────────────────────────────────────────────
// PAGE: USERS & USER DETAIL
// ─────────────────────────────────────────────
let editingUserId = null

function toDatetimeLocal(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function copyToClipboard(text, label = 'Teks') {
  if (!navigator.clipboard) {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  } else {
    navigator.clipboard.writeText(text)
  }
  showToast(`${label} berhasil disalin`, 'success')
}

// ── Open User Detail Modal ──
function openUserDetail(userId) {
  editingUserId = userId
  const subEl = document.getElementById('ud-subtitle')
  const bodyEl = document.getElementById('ud-content-body')
  const leftActEl = document.getElementById('ud-left-actions')

  if (subEl) subEl.textContent = 'Memuat data user...'
  if (bodyEl) {
    bodyEl.innerHTML = `
      <div style="text-align:center; padding:48px 0; color:var(--text-3)">
        <div class="spinner" style="margin:0 auto 12px; width:28px; height:28px"></div>
        Memuat detail user...
      </div>`
  }
  if (leftActEl) leftActEl.innerHTML = ''

  openModal('modal-user-detail')

  api('GET', `/admin/api/users/${userId}/detail`).then(r => {
    if (!r.ok || !r.user) {
      if (bodyEl) bodyEl.innerHTML = '<div style="color:#FF3B30; text-align:center; padding:32px">Gagal memuat detail user</div>'
      return
    }

    const u = r.user
    const p = r.plan || {}
    const s = r.stats || {}
    const b = r.bots || []
    const isAdm = (u.role === 'admin' || u.isAdmin === true)

    if (subEl) subEl.textContent = `${u.username} (${u.email})`

    const initial = (u.username || 'U').charAt(0).toUpperCase()
    const colorA = ['#007AFF','#5E5CE6','#34C759','#FF9500','#FF3B30'][u.username.charCodeAt(0)%5]
    const colorB = ['#5E5CE6','#AF52DE','#007AFF','#FF6B35','#FF9F0A'][u.email.charCodeAt(0)%5]

    // Expiry status UI
    let expiryBadgeHtml = ''
    let expiryInfoText = ''
    if (p.expiresAt) {
      if (p.isExpired) {
        expiryBadgeHtml = `<span class="badge-plan-exp expired">EXPIRED</span>`
        expiryInfoText = `<span style="color:#FF3B30; font-weight:700">Telah Kedaluwarsa</span> sejak <strong>${p.expiresFormatted || p.expiresAt}</strong>`
      } else {
        expiryBadgeHtml = `<span class="badge-plan-exp active">Aktif (${p.daysRemaining} hari lagi)</span>`
        expiryInfoText = `<span style="color:var(--green); font-weight:700">Aktif</span> sampai <strong>${p.expiresFormatted || p.expiresAt}</strong> <span style="color:var(--text-3)">(sisa ${p.daysRemaining} hari)</span>`
      }
    } else if (p.key === 'basic' || p.key === 'pro' || p.key === 'business' || p.key === 'premium') {
      expiryBadgeHtml = `<span class="badge-plan-exp lifetime">LIFETIME</span>`
      expiryInfoText = `<span style="color:var(--blue); font-weight:700">Masa Aktif Permanen / Lifetime</span> (Tanpa Batas Tanggal Expired)`
    } else {
      expiryBadgeHtml = `<span class="badge-plan-exp free">GRATIS</span>`
      expiryInfoText = `Paket Free Default (Tanpa batas waktu)`
    }

    const currentIsoForInput = toDatetimeLocal(p.expiresAt || '')

    // Bots List HTML
    let botsHtml = ''
    if (b.length === 0) {
      botsHtml = '<div style="text-align:center; padding:16px; font-size:12.5px; color:var(--text-3)">Belum ada bot WhatsApp yang dihubungkan</div>'
    } else {
      botsHtml = b.map(bot => `
        <div class="user-bot-item" style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 14px; border-radius:10px; background:var(--bg); border:1px solid var(--border); margin-bottom:8px">
          <div style="flex:1; min-width:0">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap">
              <span style="font-weight:700; font-size:13.5px; color:var(--text)">+${bot.phone || 'Nomor Tidak Diketahui'}</span>
              <span class="status-badge ${bot.status}" style="font-size:10.5px">${bot.status === 'connected' ? 'Connected' : bot.status === 'connecting' ? 'Connecting' : 'Stopped'}</span>
            </div>
            <div style="font-size:11px; color:var(--text-3); margin-top:2px; font-family:monospace">
              ID Sesi: ${bot.sessionId.slice(0, 10)}… ${bot.connectedAt ? '&bull; Terkoneksi: ' + new Date(bot.connectedAt).toLocaleDateString('id-ID') : ''}
            </div>
          </div>
          <button class="action-btn danger" style="flex-shrink:0" title="Putuskan Sesi Bot Ini" onclick="deleteSingleSessionFromDetail('${userId}','${bot.sessionId}','${bot.phone||''}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>
      `).join('')
    }

    if (bodyEl) {
      bodyEl.innerHTML = `
        <div class="user-detail-container">
          
          <!-- Top Profile Banner -->
          <div class="ud-profile-card">
            <div class="ud-avatar" style="background:linear-gradient(135deg, ${colorA}, ${colorB})">${initial}</div>
            <div class="ud-profile-info">
              <div class="ud-name-row">
                <h3 class="ud-username">${u.username}</h3>
                ${isAdm ? '<span class="role-badge admin">Administrator</span>' : '<span class="role-badge user">User Biasa</span>'}
                <span class="plan-badge ${p.key}">${p.key.toUpperCase()}</span>
                ${expiryBadgeHtml}
              </div>
              <div class="ud-meta-row">
                <span class="ud-meta-item">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                  ${u.email}
                </span>
                ${u.phone ? `
                  <a href="https://wa.me/${u.phone}" target="_blank" class="ud-meta-item ud-wa-link" title="Chat via WhatsApp">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                    +${u.phone} ↗
                  </a>` : '<span class="ud-meta-item" style="color:var(--text-4)">Belum ada no WA</span>'}
                <span class="ud-meta-item">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  Gabung: ${new Date(u.created_at).toLocaleDateString('id-ID', {day:'numeric',month:'short',year:'numeric'})}
                </span>
              </div>
              <div class="ud-id-copy" onclick="copyToClipboard('${u.id}', 'ID User')">
                <span>ID: <code>${u.id}</code></span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </div>
            </div>
          </div>

          <!-- Plan & Expiry Management Box -->
          <div class="ud-section-box">
            <div class="ud-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              Masa Aktif & Kontrol Paket Plan
            </div>
            <div class="ud-expiry-details">
              <div class="ud-expiry-status-text">
                ${expiryInfoText}
              </div>
              
              <!-- Quick Extend Toolbar -->
              <div style="margin-top:12px">
                <div style="font-size:11.5px; font-weight:700; color:var(--text-3); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:8px">
                  Perpanjang / Atur Cepat Masa Aktif:
                </div>
                <div class="expiry-btn-group">
                  <button class="expiry-pill-btn" onclick="quickExtendExpiry('${userId}', 7)">+7 Hari</button>
                  <button class="expiry-pill-btn highlight" onclick="quickExtendExpiry('${userId}', 30)">+30 Hari (1 Bln)</button>
                  <button class="expiry-pill-btn" onclick="quickExtendExpiry('${userId}', 90)">+90 Hari (3 Bln)</button>
                  <button class="expiry-pill-btn" onclick="quickExtendExpiry('${userId}', 365)">+1 Tahun</button>
                  <button class="expiry-pill-btn success" onclick="setExpiryLifetime('${userId}')">Lifetime</button>
                  <button class="expiry-pill-btn danger" onclick="setExpireNow('${userId}')">Expire Sekarang</button>
                </div>
              </div>

              <!-- Custom Expiry Date Picker -->
              <div style="display:flex; align-items:center; gap:8px; margin-top:14px; padding-top:12px; border-top:1px solid var(--border); flex-wrap:wrap">
                <div style="font-size:12px; color:var(--text-2); font-weight:600">Pilih Tanggal Kustom:</div>
                <input type="datetime-local" class="admin-input" id="ud-custom-date" value="${currentIsoForInput}" style="height:34px; font-size:12px; max-width:230px; padding:0 10px" />
                <button class="admin-btn admin-btn-primary admin-btn-sm" onclick="saveCustomExpiry('${userId}')">
                  Simpan Tanggal
                </button>
              </div>
            </div>
          </div>

          <!-- Usage & Resources Grid -->
          <div class="ud-section-box">
            <div class="ud-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
              Penggunaan Kuota & Data User
            </div>
            <div class="ud-stats-grid">
              <div class="ud-stat-card">
                <div class="ud-stat-icon blue" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.connectedBots || 0} / ${s.maxBots || 1}</div>
                  <div class="ud-stat-lbl">Bot WA Terhubung</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon green" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.todayMsgs || 0} <span style="font-size:12px;font-weight:500;color:var(--text-3)">/ ${s.maxMsgsPerDay === -1 ? '∞' : s.maxMsgsPerDay}</span></div>
                  <div class="ud-stat-lbl">Pesan Hari Ini</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon purple" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.todaySearches || 0}</div>
                  <div class="ud-stat-lbl">Cari Grup Hari Ini</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon orange" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.contactsCount || 0}</div>
                  <div class="ud-stat-lbl">Kontak Tersimpan</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon blue" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.templatesCount || 0}</div>
                  <div class="ud-stat-lbl">Template Pesan</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon purple" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.broadcastHistoryCount || 0}</div>
                  <div class="ud-stat-lbl">Riwayat Broadcast</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon red" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.blacklistCount || 0}</div>
                  <div class="ud-stat-lbl">Blacklist</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon orange" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.scheduledPendingCount || 0} <span style="font-size:12px;font-weight:500;color:var(--text-3)">(${s.scheduledCount || 0} total)</span></div>
                  <div class="ud-stat-lbl">Jadwal Pending</div>
                </div>
              </div>
              <div class="ud-stat-card">
                <div class="ud-stat-icon green" style="display:flex;align-items:center;justify-content:center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
                </div>
                <div class="ud-stat-info">
                  <div class="ud-stat-val">${s.paymentsCount || (r.payments || []).length || 0}</div>
                  <div class="ud-stat-lbl">Transaksi Bayar</div>
                </div>
              </div>
            </div>
          </div>

          <!-- User Transactions List if any -->
          ${(r.payments && r.payments.length > 0) ? `
          <div class="ud-section-box">
            <div class="ud-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
              Riwayat Pembayaran User (${r.payments.length})
            </div>
            <div style="display:flex; flex-direction:column; gap:8px; margin-top:8px">
              ${r.payments.map(pay => `
                <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:var(--bg); border:1px solid var(--border); border-radius:8px; font-size:12px">
                  <div>
                    <span style="font-family:monospace; font-weight:700; color:var(--text)">${pay.invoiceNumber || pay.depositId}</span>
                    <span style="color:var(--text-3); font-size:11px; margin-left:6px">${new Date(pay.createdAt).toLocaleDateString('id-ID')}</span>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px">
                    <span style="font-weight:700">Rp ${(pay.total || pay.amount || 0).toLocaleString('id-ID')}</span>
                    <span class="pay-status-badge ${pay.status === 'success' || pay.status === 'paid' ? 'success' : pay.status === 'pending' ? 'pending' : 'failed'}" style="font-size:10px; padding:2px 7px">
                      ${(pay.status || 'unknown').toUpperCase()}
                    </span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>` : ''}

          <!-- Connected Bot Sessions List -->
          <div class="ud-section-box">
            <div class="ud-section-title" style="display:flex; justify-content:space-between; align-items:center">
              <span style="display:flex; align-items:center; gap:6px">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                Daftar Sesi Bot WhatsApp (${b.length})
              </span>
              <button class="admin-btn admin-btn-ghost admin-btn-sm" style="font-size:11.5px; padding:3px 8px" onclick="openManageSessions('${userId}', '${u.username.replace(/'/g,"\\'")}')">
                Kelola Semua Sesi
              </button>
            </div>
            <div style="margin-top:10px">
              ${botsHtml}
            </div>
          </div>

        </div>
      `
    }

    if (leftActEl) {
      leftActEl.innerHTML = `
        <button class="admin-btn admin-btn-warning admin-btn-sm" onclick="resetUserLimit('${userId}','${u.username.replace(/'/g,"\\\\'")}');" title="Reset hitungan pesan & pencarian harian ke 0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
          Reset Limit
        </button>
        <button class="admin-btn admin-btn-primary admin-btn-sm" onclick="closeModal('modal-user-detail'); openEditUser('${userId}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Edit Data User
        </button>
        <button class="admin-btn admin-btn-ghost admin-btn-sm" onclick="closeModal('modal-user-detail'); openSetPlan('${userId}','${u.username.replace(/'/g,"\\\\'")}','${p.key}','${p.expiresAt||""}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          Ubah Plan
        </button>
        <button class="admin-btn admin-btn-warning admin-btn-sm" onclick="closeModal('modal-user-detail'); openResetPassword('${userId}','${u.username.replace(/'/g,"\\\\'")}');">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          Reset Password
        </button>
        <button class="admin-btn admin-btn-danger admin-btn-sm" onclick="closeModal('modal-user-detail'); deleteUser('${userId}','${u.username.replace(/'/g,"\\\\'")}');">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          Hapus User
        </button>
      `
    }

  }).catch(err => {
    console.error(err)
    if (bodyEl) bodyEl.innerHTML = '<div style="color:#FF3B30; text-align:center; padding:32px">Terjadi kesalahan saat memuat detail user</div>'
  })
}

// ── Quick Extend Expiry ──
function quickExtendExpiry(userId, days) {
  api('POST', `/admin/api/users/${userId}/expiry`, { addDays: days })
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal memperpanjang masa aktif', 'error')
      showToast(`Masa aktif berhasil diperpanjang +${days} hari`, 'success')
      openUserDetail(userId)
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

// ── Set Expiry Lifetime ──
function setExpiryLifetime(userId) {
  api('POST', `/admin/api/users/${userId}/expiry`, { lifetime: true })
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal mengubah masa aktif', 'error')
      showToast('Plan berhasil diatur menjadi Lifetime (Permanen)', 'success')
      openUserDetail(userId)
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

// ── Set Expire Now ──
function setExpireNow(userId) {
  showConfirm({
    title: 'Expirekan Plan User Sekarang?',
    desc: 'Status plan user akan langsung ditandai sebagai expired dan bot yang sedang aktif akan dihentikan.',
    type: 'danger',
    confirmLabel: 'Ya, Expirekan',
    onConfirm: () => {
      api('POST', `/admin/api/users/${userId}/expiry`, { expireNow: true })
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal mengexpirekan plan', 'error')
          showToast('Plan user berhasil di-expirekan', 'warning')
          openUserDetail(userId)
        }).catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

// ── Save Custom Expiry from User Detail ──
function saveCustomExpiry(userId) {
  const val = document.getElementById('ud-custom-date')?.value
  if (!val) return showToast('Pilih tanggal dan waktu expired terlebih dahulu', 'warning')

  api('POST', `/admin/api/users/${userId}/expiry`, { customExpiresAt: val })
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal menyimpan tanggal expired', 'error')
      showToast('Tanggal expired berhasil diperbarui', 'success')
      openUserDetail(userId)
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

// ── Delete single bot session directly from user detail modal ──
function deleteSingleSessionFromDetail(userId, sessionId, phone) {
  showConfirm({
    title: 'Hapus Sesi Bot Ini?',
    desc: `Sesi bot +${phone || 'unknown'} (${sessionId.slice(0,8)}…) akan diputuskan dan dihapus.`,
    type: 'danger',
    confirmLabel: 'Ya, Hapus',
    onConfirm: () => {
      api('DELETE', `/admin/api/users/${userId}/sessions/${sessionId}`)
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal menghapus sesi', 'error')
          showToast('Sesi bot berhasil dihapus', 'success')
          openUserDetail(userId)
        }).catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

let editingUserOriginalPlan = null
let editingUserOriginalExpires = null

function openEditUser(userId) {
  editingUserId = userId
  api('GET', `/admin/api/users/${userId}`).then(r => {
    if (!r.ok) return showToast('Gagal memuat data user', 'error')
    const u = r.user
    editingUserOriginalPlan = u.plan || 'free'
    editingUserOriginalExpires = u.plan_expires_at || ''
    document.getElementById('edit-username').value = u.username || ''
    document.getElementById('edit-email').value = u.email || ''
    if (document.getElementById('edit-phone')) {
      document.getElementById('edit-phone').value = u.phone || ''
    }
    const planSelect = document.getElementById('edit-plan')
    if (planSelect) {
      planSelect.value = u.plan || 'free'
      planSelect.onchange = function() {
        const pVal = this.value
        const expInput = document.getElementById('edit-plan-expires')
        if (!expInput) return
        const planDurations = { free: 1, basic: 3, lite: 7, pro: 15, business: 30, premium: 60 }
        const days = planDurations[pVal] || 0
        if (days > 0) {
          const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
          expInput.value = toDatetimeLocal(d.toISOString())
        } else {
          expInput.value = ''
        }
      }
    }
    if (document.getElementById('edit-role')) {
      document.getElementById('edit-role').value = (u.role === 'admin' || u.isAdmin === true) ? 'admin' : 'user'
    }
    if (document.getElementById('edit-plan-expires')) {
      document.getElementById('edit-plan-expires').value = toDatetimeLocal(u.plan_expires_at || '')
    }
    document.getElementById('edit-user-name-display').textContent = u.username
    openModal('modal-edit-user')
  }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

function saveEditUser() {
  const username = document.getElementById('edit-username')?.value?.trim()
  const email    = document.getElementById('edit-email')?.value?.trim()
  const phone    = document.getElementById('edit-phone')?.value?.trim() || ''
  const plan     = document.getElementById('edit-plan')?.value
  const role     = document.getElementById('edit-role')?.value || 'user'
  const expiresVal = document.getElementById('edit-plan-expires')?.value || null

  if (!username || !email) return showToast('Username dan email wajib diisi', 'warning')

  const payload = {
    username,
    email,
    phone,
    plan,
    role
  }

  const isUntouchedPrefill = (plan !== editingUserOriginalPlan) && (expiresVal === toDatetimeLocal(editingUserOriginalExpires))
  if (!isUntouchedPrefill) {
    payload.plan_expires_at = expiresVal
  }

  api('PATCH', `/admin/api/users/${editingUserId}`, payload)
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal update user', 'error')
      showToast('User berhasil diupdate')
      closeAllModals()
      setTimeout(() => location.reload(), 500)
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

function openResetPassword(userId, username) {
  editingUserId = userId
  document.getElementById('reset-user-name-display').textContent = username
  document.getElementById('new-password-input').value = ''
  document.getElementById('new-password-confirm').value = ''
  openModal('modal-reset-password')
}

function saveResetPassword() {
  const np  = document.getElementById('new-password-input')?.value
  const cnf = document.getElementById('new-password-confirm')?.value

  if (!np || np.length < 6) return showToast('Password minimal 6 karakter', 'warning')
  if (np !== cnf) return showToast('Konfirmasi password tidak cocok', 'warning')

  api('POST', `/admin/api/users/${editingUserId}/reset-password`, { newPassword: np })
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal reset password', 'error')
      showToast('Password berhasil direset')
      closeAllModals()
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

function togglePlanDurationOptions() {
  const dur = document.getElementById('set-plan-duration')?.value
  const group = document.getElementById('group-custom-expiry')
  if (group) {
    group.style.display = dur === 'custom' ? 'block' : 'none'
  }
}

function openSetPlan(userId, username, currentPlan, currentExpires = '') {
  editingUserId = userId
  document.getElementById('set-plan-user-display').textContent = username
  document.getElementById('set-plan-select').value = currentPlan || 'free'
  
  const durSelect = document.getElementById('set-plan-duration')
  if (durSelect) durSelect.value = 'default'
  
  const customDateInput = document.getElementById('set-plan-custom-date')
  if (customDateInput) customDateInput.value = toDatetimeLocal(currentExpires)
  
  togglePlanDurationOptions()
  openModal('modal-set-plan')
}

function saveSetPlan() {
  const plan = document.getElementById('set-plan-select')?.value
  const duration = document.getElementById('set-plan-duration')?.value || 'default'
  const customDate = document.getElementById('set-plan-custom-date')?.value

  const payload = { plan }
  if (duration === 'lifetime') {
    payload.lifetime = true
  } else if (duration === 'custom') {
    payload.customExpiresAt = customDate
  } else if (duration !== 'default') {
    payload.durationDays = parseInt(duration, 10)
  }

  api('POST', `/admin/api/users/${editingUserId}/plan`, payload)
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal set plan', 'error')
      showToast('Plan dan masa aktif berhasil diterapkan', 'success')
      closeAllModals()
      setTimeout(() => location.reload(), 500)
    }).catch(() => showToast('Terjadi kesalahan', 'error'))
}

function deleteUser(userId, username) {
  showConfirm({
    title: `Hapus User "${username}"?`,
    desc: 'Semua data user ini (kontak, template, history, blacklist, jadwal) akan ikut terhapus. Tindakan ini tidak dapat dibatalkan.',
    type: 'danger',
    confirmLabel: 'Ya, Hapus',
    onConfirm: () => {
      api('DELETE', `/admin/api/users/${userId}`)
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal hapus user', 'error')
          showToast(`User "${username}" berhasil dihapus`)
          const row = document.getElementById(`user-row-${userId}`)
          if (row) row.remove()
          _usersPagination.offset = Math.max(0, _usersPagination.offset - 1)
          _usersPagination.total = Math.max(0, _usersPagination.total - 1)
          const totalEl = document.getElementById('users-total-count')
          if (totalEl) totalEl.textContent = Math.max(0, (parseInt(totalEl.textContent, 10) || 1) - 1)
          _updateUsersPaginationUI()
        }).catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

// ── Server-side Paginated Users (Load More + Search/Filter) ──
const _usersPagination = {
  offset: 0,
  limit: 25,
  total: 0,
  hasMore: false,
  loading: false,
  debounceTimer: null
}

function _initUsersPagination() {
  const wrap = document.getElementById('users-loadmore-wrap')
  if (!wrap) return
  _usersPagination.offset = parseInt(wrap.dataset.offset, 10) || 0
  _usersPagination.limit = parseInt(wrap.dataset.limit, 10) || 25
  _usersPagination.total = parseInt(wrap.dataset.total, 10) || 0
  _usersPagination.hasMore = wrap.dataset.hasMore === 'true'
  _updateUsersPaginationUI()
}

function _updateUsersPaginationUI() {
  const loadedEl = document.getElementById('users-loaded-count')
  const filteredEl = document.getElementById('users-filtered-count')
  const btn = document.getElementById('btn-load-more-users')
  if (loadedEl) loadedEl.textContent = _usersPagination.offset
  if (filteredEl) filteredEl.textContent = _usersPagination.total
  if (btn) {
    const remaining = Math.max(0, _usersPagination.total - _usersPagination.offset)
    if (_usersPagination.hasMore && remaining > 0) {
      btn.style.display = ''
      btn.disabled = _usersPagination.loading
      btn.textContent = _usersPagination.loading
        ? 'Memuat...'
        : `Muat Lebih Banyak (+${Math.min(_usersPagination.limit, remaining)} dari ${remaining} tersisa)`
    } else {
      btn.style.display = 'none'
    }
  }
}

function _escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function _escJsStr(str) {
  return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function _renderUserRowHtml(u) {
  const isAdminUser = u.role === 'admin' || u.isAdmin === true
  const bots = Array.isArray(u.bots) ? u.bots : []
  const anyBot = bots.find(b => ['connected', 'connecting', 'stopped'].includes(b.status))
  const now = new Date()
  const expDate = u.plan_expires_at ? new Date(u.plan_expires_at) : null
  const isExpired = expDate ? (now > expDate) : false
  const diffDays = expDate ? Math.ceil((expDate - now) / (1000 * 60 * 60 * 24)) : null

  const uname = u.username || 'user'
  const uemail = u.email || ''
  const c1 = ['#007AFF', '#5E5CE6', '#34C759', '#FF9500', '#FF3B30'][uname.charCodeAt(0) % 5]
  const c2 = ['#5E5CE6', '#AF52DE', '#007AFF', '#FF6B35', '#FF9F0A'][(uemail || 'a').charCodeAt(0) % 5]
  const planKey = u.plan || 'free'

  let expiryHtml = '<span class="badge-plan-exp free">Gratis</span>'
  if (expDate) {
    const titleStr = expDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
    if (isExpired) {
      expiryHtml = `<span class="badge-plan-exp expired" title="Expired pada ${titleStr}">Expired (${expDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', timeZone: 'Asia/Jakarta' })})</span>`
    } else {
      expiryHtml = `<span class="badge-plan-exp active" title="Berakhir pada ${titleStr}">Sisa ${diffDays} hari</span>`
    }
  } else if (u.plan && u.plan !== 'free') {
    expiryHtml = '<span class="badge-plan-exp lifetime">Lifetime</span>'
  }

  const botStatusHtml = anyBot
    ? `<span class="status-badge ${anyBot.status}">${anyBot.status === 'connected' ? 'Connected' : anyBot.status === 'connecting' ? 'Connecting' : 'Stopped'}</span>`
    : '<span style="font-size:12px; color:var(--text-4)">—</span>'

  const joinedStr = new Date(u.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })
  const jsUname = _escJsStr(uname)
  const jsId = _escJsStr(u.id)

  return `<tr id="user-row-${_escHtml(u.id)}" data-plan="${_escHtml(planKey)}" data-role="${isAdminUser ? 'admin' : 'user'}">
    <td>
      <div class="table-user-cell" style="cursor:pointer" onclick="openUserDetail('${jsId}')" title="Klik untuk lihat detail user">
        <div class="table-avatar" style="background:linear-gradient(135deg,${c1},${c2})">${_escHtml(uname.charAt(0).toUpperCase())}</div>
        <div class="table-user-info">
          <div class="table-user-name" style="display:flex;align-items:center;gap:6px">
            <span>${_escHtml(uname)}</span>
            ${isAdminUser ? '<span style="font-size:10px;padding:1px 5px;background:rgba(0,122,255,0.15);color:var(--blue);border-radius:4px;font-weight:700">ADMIN</span>' : ''}
          </div>
          <div class="table-user-email">
            ${_escHtml(uemail)}${u.phone ? ` &bull; <span style="color:var(--text-3);font-family:monospace">+${_escHtml(u.phone)}</span>` : ''}
          </div>
        </div>
      </div>
    </td>
    <td>${isAdminUser ? '<span class="role-badge admin">Admin</span>' : '<span class="role-badge user">User</span>'}</td>
    <td>
      <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start">
        <span class="plan-badge ${_escHtml(planKey)}">${_escHtml(planKey.toUpperCase())}</span>
        ${expiryHtml}
      </div>
    </td>
    <td style="font-size:13px; color:var(--text-2)">${bots.length}</td>
    <td>${botStatusHtml}</td>
    <td style="font-size:12px; color:var(--text-3); white-space:nowrap">${joinedStr}</td>
    <td>
      <div class="user-action-group">
        <button type="button" class="action-btn-pill primary" title="Lihat & Kelola Detail User" onclick="openUserDetail('${jsId}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          <span>Detail</span>
        </button>
        <button type="button" class="action-btn-pill warning" title="Ubah Plan & Durasi" onclick="openSetPlan('${jsId}','${jsUname}','${_escJsStr(planKey)}','${_escJsStr(u.plan_expires_at || '')}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>Plan</span>
        </button>
        <div class="user-dropdown-wrap">
          <button type="button" class="action-btn-pill ghost dropdown-toggle" onclick="toggleUserDropdown(event, '${jsId}')" title="Menu Aksi Lainnya">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="14" height="14"><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
          </button>
          <div class="user-dropdown-menu" id="dropdown-${_escHtml(u.id)}">
            <button type="button" class="dropdown-item highlight" onclick="resetUserLimit('${jsId}', '${jsUname}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
              <span>Reset Limit Harian</span>
            </button>
            <button type="button" class="dropdown-item" onclick="openEditUser('${jsId}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              <span>Edit Profil</span>
            </button>
            <button type="button" class="dropdown-item" onclick="openResetPassword('${jsId}','${jsUname}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              <span>Reset Password</span>
            </button>
            <button type="button" class="dropdown-item" onclick="openManageSessions('${jsId}','${jsUname}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
              <span>Kelola Sesi Bot</span>
            </button>
            <div class="dropdown-divider"></div>
            <button type="button" class="dropdown-item danger" onclick="deleteUser('${jsId}','${jsUname}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
              <span>Hapus User</span>
            </button>
          </div>
        </div>
      </div>
    </td>
  </tr>`
}

async function _fetchUsersPage({ append = false } = {}) {
  const table = document.getElementById('users-table')
  if (!table || _usersPagination.loading) return

  const q       = (document.getElementById('search-users')?.value || '').trim()
  const planSel = document.getElementById('filter-plan')?.value || ''
  const roleSel = document.getElementById('filter-role')?.value || ''
  const offset  = append ? _usersPagination.offset : 0

  _usersPagination.loading = true
  _updateUsersPaginationUI()

  try {
    const params = new URLSearchParams({
      offset: String(offset),
      limit: String(_usersPagination.limit),
      q,
      role: roleSel,
      plan: planSel
    })
    const res = await api('GET', `/admin/api/users?${params.toString()}`)
    if (!res.ok) {
      showToast(res.message || 'Gagal memuat daftar user', 'error')
      return
    }

    const tbody = table.querySelector('tbody')
    const noResult = table.querySelector('.table-noresult-row')
    const emptyRow = table.querySelector('.table-empty-row')

    if (!append) {
      tbody.querySelectorAll('tr:not(.table-empty-row):not(.table-noresult-row)').forEach(tr => tr.remove())
      _usersPagination.offset = 0
    }

    const html = (res.users || []).map(_renderUserRowHtml).join('')
    if (html) {
      const anchor = noResult || emptyRow || null
      if (anchor) anchor.insertAdjacentHTML('beforebegin', html)
      else tbody.insertAdjacentHTML('beforeend', html)
    }

    _usersPagination.offset = offset + (res.users ? res.users.length : 0)
    _usersPagination.total = typeof res.total === 'number' ? res.total : _usersPagination.offset
    _usersPagination.hasMore = Boolean(res.hasMore)

    if (noResult) {
      const hasFilter = Boolean(q || planSel || roleSel)
      noResult.style.display = (_usersPagination.total === 0 && hasFilter) ? '' : 'none'
    }
    if (emptyRow) {
      const hasFilter = Boolean(q || planSel || roleSel)
      emptyRow.style.display = (_usersPagination.total === 0 && !hasFilter) ? '' : 'none'
    }
  } catch {
    showToast('Gagal terhubung ke server', 'error')
  } finally {
    _usersPagination.loading = false
    _updateUsersPaginationUI()
  }
}

function loadMoreUsers() {
  _fetchUsersPage({ append: true })
}

// Multi-criteria filter users (server-side search + plan + role)
function filterUsers() {
  clearTimeout(_usersPagination.debounceTimer)
  _usersPagination.debounceTimer = setTimeout(() => {
    _fetchUsersPage({ append: false })
  }, 220)
}

function filterByPlan() {
  filterUsers()
}

// ─────────────────────────────────────────────
// PAGE: DATA
// ─────────────────────────────────────────────

function clearTable(table, label) {
  showConfirm({
    title: `Kosongkan "${label}"?`,
    desc: 'Semua data di tabel ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.',
    type: 'danger',
    confirmLabel: 'Ya, Kosongkan',
    onConfirm: () => {
      api('DELETE', `/admin/api/data/${table}`)
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal mengosongkan tabel', 'error')
          showToast(`Tabel "${label}" berhasil dikosongkan`)
          // Update count display
          const el = document.getElementById(`count-${table}`)
          if (el) el.textContent = '0'
        }).catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

function downloadBackup(type = 'full') {
  const url = type === 'users' ? '/admin/api/backup/users' : '/admin/api/backup'
  const a = document.createElement('a')
  a.href = url
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
  showToast('Backup sedang diunduh...', 'info')
}

function setupRestoreUpload() {
  const zone = document.getElementById('restore-drop-zone')
  const fileInput = document.getElementById('restore-file-input')
  if (!zone || !fileInput) return

  zone.addEventListener('click', () => fileInput.click())
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over') })
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'))
  zone.addEventListener('drop', e => {
    e.preventDefault()
    zone.classList.remove('drag-over')
    const file = e.dataTransfer.files[0]
    if (file) handleRestoreFile(file)
  })
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) handleRestoreFile(fileInput.files[0])
  })
}

function handleRestoreFile(file) {
  if (!file.name.endsWith('.json')) return showToast('File harus berformat JSON', 'warning')
  document.getElementById('restore-filename').textContent = file.name
  document.getElementById('restore-file-info').style.display = 'flex'
  document.getElementById('restore-confirm-btn').dataset.file = 'ready'
  // Store file for upload
  window._restoreFile = file
}

function doRestore() {
  if (!window._restoreFile) return showToast('Pilih file backup terlebih dahulu', 'warning')

  showConfirm({
    title: 'Restore Backup?',
    desc: 'User dari backup akan digabung dengan database saat ini. User yang sudah ada tidak akan ditimpa.',
    type: 'warning',
    confirmLabel: 'Ya, Restore',
    onConfirm: () => {
      const formData = new FormData()
      formData.append('backup', window._restoreFile)
      fetch('/admin/api/restore', { method: 'POST', body: formData })
        .then(r => r.json())
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Restore gagal', 'error')
          showToast(`Restore berhasil: ${r.message}`)
          setTimeout(() => location.reload(), 1500)
        }).catch(() => showToast('Terjadi kesalahan saat restore', 'error'))
    }
  })
}

// ─────────────────────────────────────────────
// PAGE: CONFIG
// ─────────────────────────────────────────────

function saveAppConfig() {
  const btn = document.getElementById('save-app-config-btn')
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...' }

  const fields = {
    siteName:         document.getElementById('cfg-site-name')?.value?.trim(),
    siteTagline:      document.getElementById('cfg-site-tagline')?.value?.trim(),
    registrationOpen: document.getElementById('cfg-reg-open')?.checked ?? true,
    maintenanceMode:  document.getElementById('cfg-maintenance')?.checked ?? false,
    maxFileUploadMB:  parseInt(document.getElementById('cfg-max-upload')?.value, 10) || 50,
  }

  api('PATCH', '/admin/api/config/app', fields)
    .then(r => {
      if (!r.ok) return showToast('Gagal menyimpan konfigurasi', 'error')
      showToast('Konfigurasi berhasil disimpan')
    })
    .catch(() => showToast('Terjadi kesalahan', 'error'))
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Konfigurasi' }
    })
}

function savePlanConfig(planKey) {
  const btn = document.getElementById(`save-plan-${planKey}-btn`)
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...' }

  const featuresEl = document.getElementById(`plan-${planKey}-features`)
  const featuresVal = featuresEl?.value?.trim() || ''
  const features = featuresVal ? featuresVal.split(',').map(s => s.trim()).filter(Boolean) : []

  const fields = {
    name:         document.getElementById(`plan-${planKey}-name`)?.value?.trim(),
    price:        parseInt(document.getElementById(`plan-${planKey}-price`)?.value, 10) || 0,
    maxBots:      parseInt(document.getElementById(`plan-${planKey}-maxbots`)?.value, 10) || 1,
    maxMsgsPerDay: parseInt(document.getElementById(`plan-${planKey}-maxmsgs`)?.value, 10) || 1000,
    features,
  }

  api('PATCH', `/admin/api/config/plans/${planKey}`, fields)
    .then(r => {
      if (!r.ok) return showToast('Gagal menyimpan konfigurasi plan', 'error')
      showToast(`Plan "${planKey}" berhasil diupdate`)
    })
    .catch(() => showToast('Terjadi kesalahan', 'error'))
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan' }
    })
}

function saveAdminPassword() {
  const current = document.getElementById('admin-pw-current')?.value
  const newpw   = document.getElementById('admin-pw-new')?.value
  const confirm = document.getElementById('admin-pw-confirm')?.value
  const btn     = document.getElementById('save-admin-pw-btn')

  if (!current || !newpw || !confirm) return showToast('Semua field wajib diisi', 'warning')
  if (newpw !== confirm) return showToast('Konfirmasi password tidak cocok', 'warning')
  if (newpw.length < 8) return showToast('Password baru minimal 8 karakter', 'warning')

  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...' }

  api('POST', '/admin/api/config/admin-password', { currentPassword: current, newPassword: newpw })
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal ganti password', 'error')
      showToast('Password admin berhasil diubah')
      document.getElementById('admin-pw-current').value = ''
      document.getElementById('admin-pw-new').value = ''
      document.getElementById('admin-pw-confirm').value = ''
    })
    .catch(() => showToast('Terjadi kesalahan', 'error'))
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Ganti Password' }
    })
}

function toggleGatewayFields() {
  const qrisOn = document.getElementById('cfg-pay-qris-enabled')?.checked !== false
  const gw = document.getElementById('cfg-pay-gateway')?.value || 'paydisini'
  const pd = document.getElementById('panel-paydisini')
  const dq = document.getElementById('panel-dqpay')
  const leftWrap = document.getElementById('qris-gateway-left-wrap')
  const rightWrap = document.getElementById('qris-gateway-config-wrap')

  if (leftWrap) {
    leftWrap.style.opacity = qrisOn ? '1' : '0.45'
    leftWrap.style.pointerEvents = qrisOn ? 'auto' : 'none'
  }
  if (rightWrap) {
    rightWrap.style.opacity = qrisOn ? '1' : '0.45'
    rightWrap.style.pointerEvents = qrisOn ? 'auto' : 'none'
  }
  if (pd && dq) {
    pd.style.opacity = gw === 'paydisini' ? '1' : '0.6'
    dq.style.opacity = gw === 'dqpay' ? '1' : '0.6'
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('cfg-pay-qris-enabled')) toggleGatewayFields()
})

function savePaymentConfig() {
  const btn = document.getElementById('save-payment-config-btn')
  const waInput = document.getElementById('cfg-pay-wanumber')?.value?.trim() || ''
  if (!waInput) {
    return showToast('Nomor WhatsApp admin wajib diisi', 'warning')
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...' }

  const fields = {
    qrisEnabled: Boolean(document.getElementById('cfg-pay-qris-enabled')?.checked),
    activeGateway: document.getElementById('cfg-pay-gateway')?.value || 'paydisini',
    waNumber: waInput,
    paydisini: {
      apiId: document.getElementById('cfg-pd-apiid')?.value?.trim() || '3998',
      apiKey: document.getElementById('cfg-pd-apikey')?.value?.trim() || 'b30dc938b39a8cbca69139d8dde2edca',
      service: document.getElementById('cfg-pd-service')?.value?.trim() || '11',
      typeFee: parseInt(document.getElementById('cfg-pd-typefee')?.value, 10) || 1,
      validTime: 1800
    },
    dqpay: {
      apiUrl: document.getElementById('cfg-dq-apiurl')?.value?.trim() || 'https://dqpay.danquere.cloud',
      apiKey: document.getElementById('cfg-dq-apikey')?.value?.trim() || '',
      secretKey: document.getElementById('cfg-dq-secret')?.value?.trim() || ''
    }
  }

  api('PATCH', '/admin/api/config/payment', fields)
    .then(r => {
      if (!r.ok) return showToast(r.message || 'Gagal menyimpan konfigurasi pembayaran', 'error')
      const savedWa = r.config?.payment?.waNumber
      if (savedWa && document.getElementById('cfg-pay-wanumber')) {
        document.getElementById('cfg-pay-wanumber').value = savedWa
      }
      showToast('Konfigurasi pembayaran & WA admin berhasil disimpan')
    })
    .catch(() => showToast('Terjadi kesalahan', 'error'))
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Pembayaran' }
    })
}

// ─────────────────────────────────────────────
// PAGE: SESSIONS (Admin manage user bot sessions)
// ─────────────────────────────────────────────
let _sessionUserId = null

function openManageSessions(userId, username) {
  _sessionUserId = userId
  const display = document.getElementById('sessions-user-display')
  if (display) display.textContent = username
  const list = document.getElementById('sessions-list')
  if (list) list.innerHTML = '<div style="text-align:center;padding:28px;color:var(--text-3)"><div class="spinner" style="margin:0 auto 10px;width:20px;height:20px"></div>Memuat data sesi...</div>'
  openModal('modal-manage-sessions')

  api('GET', `/admin/api/users/${userId}/sessions`)
    .then(r => {
      if (!r.ok) {
        if (list) list.innerHTML = '<div style="color:var(--red,#ef4444);text-align:center;padding:24px">Gagal memuat data sesi</div>'
        return
      }
      if (!r.bots || r.bots.length === 0) {
        if (list) list.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-3)">Tidak ada sesi bot untuk user ini</div>'
        return
      }
      _renderSessionsList(r.bots)
    })
    .catch(() => {
      if (list) list.innerHTML = '<div style="color:var(--red,#ef4444);text-align:center;padding:24px">Terjadi kesalahan saat memuat sesi</div>'
    })
}

function _renderSessionsList(bots) {
  const list = document.getElementById('sessions-list')
  if (!list) return
  const statusColors = {
    connected:    'var(--green, #34c759)',
    connecting:   'var(--blue, #007aff)',
    stopped:      'var(--yellow, #f59e0b)',
    disconnected: 'var(--text-3)',
  }
  const statusLabels = {
    connected:    '● Terhubung',
    connecting:   '◌ Menghubungkan',
    stopped:      'Stopped',
    disconnected: '○ Terputus',
  }

  list.innerHTML = bots.map(b => `
    <div class="session-item" id="si-${b.sessionId}">
      <div class="session-item-info" style="flex:1;min-width:0">
        <div class="session-phone">+${b.phone || 'Unknown'}</div>
        <div class="session-meta">
          <span style="color:${statusColors[b.status] || 'var(--text-3)'};font-size:12px;font-weight:500">${statusLabels[b.status] || b.status}</span>
          <span class="session-id-text">${b.sessionId.slice(0, 8)}…</span>
          ${b.connectedAt ? `<span style="font-size:11px;color:var(--text-3)">${new Date(b.connectedAt).toLocaleString('id-ID')}</span>` : ''}
        </div>
      </div>
      <button class="admin-btn admin-btn-sm admin-btn-danger" style="flex-shrink:0" onclick="deleteSingleSession('${b.sessionId}','${(b.phone||'').replace(/'/g,"\\'")}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" style="flex-shrink:0"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        Hapus
      </button>
    </div>`).join('')
}

function deleteSingleSession(sessionId, phone) {
  if (!_sessionUserId) return
  showConfirm({
    title: 'Hapus Sesi Bot?',
    desc: `Sesi bot +${phone || 'unknown'} (${sessionId.slice(0,8)}…) akan diputuskan dan dihapus permanen.`,
    type: 'danger',
    confirmLabel: 'Ya, Hapus',
    onConfirm: () => {
      api('DELETE', `/admin/api/users/${_sessionUserId}/sessions/${sessionId}`)
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal hapus sesi', 'error')
          showToast('Sesi berhasil dihapus')
          const el = document.getElementById(`si-${sessionId}`)
          if (el) el.remove()
          const list = document.getElementById('sessions-list')
          if (list && !list.querySelector('.session-item')) {
            list.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-3)">Tidak ada sesi bot untuk user ini</div>'
          }
        })
        .catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

function deleteAllSessions() {
  if (!_sessionUserId) return
  showConfirm({
    title: 'Hapus Semua Sesi Bot?',
    desc: 'Semua sesi bot user ini akan diputuskan dan dihapus permanen. Tindakan ini tidak dapat dibatalkan.',
    type: 'danger',
    confirmLabel: 'Ya, Hapus Semua',
    onConfirm: () => {
      api('DELETE', `/admin/api/users/${_sessionUserId}/sessions`)
        .then(r => {
          if (!r.ok) return showToast(r.message || 'Gagal hapus sesi', 'error')
          showToast('Semua sesi berhasil dihapus')
          const list = document.getElementById('sessions-list')
          if (list) list.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-3)">Tidak ada sesi bot untuk user ini</div>'
        })
        .catch(() => showToast('Terjadi kesalahan', 'error'))
    }
  })
}

// ── Init ────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  _initUsersPagination()
  // Bind search users if table exists
  const searchInput = document.getElementById('search-users')
  if (searchInput && document.getElementById('users-table')) {
    searchInput.value = ''
    searchInput.addEventListener('input', filterUsers)
    // Clear delayed browser/Chrome password manager autofill silently
    setTimeout(() => {
      if (document.activeElement !== searchInput && searchInput.value) {
        searchInput.value = ''
      }
    }, 120)
    setTimeout(() => {
      if (document.activeElement !== searchInput && searchInput.value) {
        searchInput.value = ''
      }
    }, 450)
  }
  // Init restore zone
  setupRestoreUpload()
})

// ── User Management Helpers & Manual Reset Limit ──
async function resetUserLimit(userId, username) {
  if (!confirm(`Reset kuota pesan & pencarian harian user "${username}" menjadi 0?`)) return
  try {
    const res = await api('POST', `/admin/api/users/${userId}/reset-limit`)
    if (res.ok) {
      showToast(res.message || 'Limit harian user berhasil direset', 'success')
      if (typeof editingUserId !== 'undefined' && editingUserId === userId && document.getElementById('modal-user-detail')?.classList.contains('active')) {
        openUserDetail(userId)
      }
    } else {
      showToast(res.message || 'Gagal mereset limit user', 'error')
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error')
  }
}

async function cleanDeadSessionsAdmin() {
  if (!confirm('Bersihkan semua sesi WhatsApp yang terputus > 7 hari dan folder yatim (orphaned) dari server?')) return
  try {
    showToast('Sedang membersihkan sesi mati & folder yatim...', 'info')
    const res = await api('POST', '/admin/api/sessions/clear-dead')
    if (res.ok) {
      alert(res.message || 'Pembersihan berhasil!')
      location.reload()
    } else {
      showToast(res.message || 'Gagal membersihkan sesi', 'error')
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error')
  }
}

function toggleUserDropdown(event, id) {
  if (event) {
    event.preventDefault()
    event.stopPropagation()
  }
  const menu = document.getElementById('dropdown-' + id)
  if (!menu) return
  const isShown = menu.classList.contains('show')
  document.querySelectorAll('.user-dropdown-menu.show').forEach(m => m.classList.remove('show'))
  if (!isShown) {
    menu.classList.add('show')
  }
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.user-dropdown-wrap')) {
    document.querySelectorAll('.user-dropdown-menu.show').forEach(m => m.classList.remove('show'))
  }
})
