/**
 * Danquere WhatsApp Group Finder Client
 */

let _currentSearchQuery = ''
let _isSearching = false

const searchInput = document.getElementById('finder-search-input')
const countrySelect = document.getElementById('finder-country-select')
const limitSelect = document.getElementById('finder-limit-select')
const btnSearch   = document.getElementById('btn-finder-search')
const btnRandom   = document.getElementById('btn-finder-random')
const grid        = document.getElementById('finder-grid')
const emptyState  = document.getElementById('finder-empty-state')
const loadingEl   = document.getElementById('finder-loading')
const resultsHeader = document.getElementById('results-header')
const queryLabel  = document.getElementById('results-query-label')
const countryBadge = document.getElementById('results-country-badge')
const countBadge  = document.getElementById('results-count-badge')

// Event listeners
btnSearch?.addEventListener('click', () => {
  const q = searchInput?.value.trim()
  if (!q) {
    Toast.warning('Masukkan kata kunci pencarian terlebih dahulu')
    searchInput?.focus()
    return
  }
  performSearch(q)
})

searchInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    btnSearch?.click()
  }
})

btnRandom?.addEventListener('click', () => {
  const q = searchInput?.value.trim() || 'komunitas'
  performSearch(q, true)
})

function setCountryFilter(country) {
  const hiddenInput = document.getElementById('finder-country-select')
  if (hiddenInput) hiddenInput.value = country

  const tabId = document.getElementById('tab-country-id')
  const tabGlobal = document.getElementById('tab-country-global')

  if (country === 'id') {
    if (tabId) {
      tabId.classList.add('active')
      tabId.removeAttribute('style')
    }
    if (tabGlobal) {
      tabGlobal.classList.remove('active')
      tabGlobal.removeAttribute('style')
    }
  } else {
    if (tabGlobal) {
      tabGlobal.classList.add('active')
      tabGlobal.removeAttribute('style')
    }
    if (tabId) {
      tabId.classList.remove('active')
      tabId.removeAttribute('style')
    }
  }

  const curQ = searchInput?.value.trim()
  if (curQ) {
    performSearch(curQ)
  }
}
window.setCountryFilter = setCountryFilter

function quickSearch(keyword) {
  if (searchInput) searchInput.value = keyword
  performSearch(keyword)
}

async function performSearch(q, isRandom = false) {
  if (_isSearching) return
  _isSearching = true
  _currentSearchQuery = q

  // UI state
  if (emptyState) emptyState.style.display = 'none'
  if (grid) grid.innerHTML = ''
  if (resultsHeader) resultsHeader.style.display = 'none'
  if (loadingEl) loadingEl.style.display = 'block'
  if (btnSearch) btnSearch.disabled = true
  if (btnRandom) btnRandom.disabled = true

  const limit = limitSelect?.value || 24
  const country = countrySelect?.value || 'id'
  const endpoint = isRandom
    ? `/api/group-finder/random?q=${encodeURIComponent(q)}&count=${limit}&country=${encodeURIComponent(country)}`
    : `/api/group-finder/search?q=${encodeURIComponent(q)}&limit=${limit}&country=${encodeURIComponent(country)}`

  try {
    const res = await fetch(endpoint)
    const data = await res.json()

    if (loadingEl) loadingEl.style.display = 'none'
    if (btnSearch) btnSearch.disabled = false
    if (btnRandom) btnRandom.disabled = false
    _isSearching = false

    if (!data.ok) {
      if (data.quotaExceeded) {
        Toast.warning(data.message || 'Batas kuota pencarian hari ini sudah habis')
        updateQuotaDisplay(data.quota)
        renderQuotaExceededState(data.message)
        return
      }
      Toast.error(data.message || 'Gagal mencari grup')
      renderEmptyState('Pencarian Gagal', data.message || 'Terjadi kesalahan saat memuat data grup.')
      return
    }

    if (data.quota) {
      updateQuotaDisplay(data.quota)
    }

    const groups = data.groups || []
    if (groups.length === 0) {
      renderEmptyState('Tidak Ada Grup Ditemukan', `Tidak ditemukan grup untuk kata kunci "${escapeHtml(q)}". Coba kata kunci lain atau ubah filter negara.`)
      return
    }

    // Render results
    if (resultsHeader) {
      resultsHeader.style.display = 'flex'
      if (queryLabel) queryLabel.textContent = `"${q}"`
      if (countryBadge) {
        countryBadge.textContent = country === 'global' ? 'Global' : 'Only Indo'
      }
      if (countBadge) countBadge.textContent = `${groups.length} Grup Ditemukan`
    }

    renderGroupsList(groups, country)

  } catch (err) {
    if (loadingEl) loadingEl.style.display = 'none'
    if (btnSearch) btnSearch.disabled = false
    if (btnRandom) btnRandom.disabled = false
    _isSearching = false
    Toast.error('Gagal menghubungi server: ' + err.message)
    renderEmptyState('Koneksi Gagal', 'Gagal menghubungi server pencarian. Pastikan koneksi internet aktif.')
  }
}

function renderGroupsList(groups, country = 'id') {
  if (!grid) return
  grid.innerHTML = ''

  const countryLabel = country === 'global' ? 'Global' : 'Indonesia'

  groups.forEach(g => {
    const cleanName = (g.name || 'Grup WhatsApp').trim()
    const cleanLink = (g.link || '').trim()

    const card = document.createElement('div')
    card.className = 'group-card'

    card.innerHTML = `
      <div class="group-card-top">
        <div class="group-avatar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <div class="group-meta">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px">
            <span style="font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--blue);background:rgba(0,122,255,0.12);padding:1px 6px;border-radius:6px;border:1px solid rgba(0,122,255,0.2)">${countryLabel}</span>
          </div>
          <div class="group-name" title="${escapeHtml(cleanName)}">${escapeHtml(cleanName)}</div>
          <div class="group-link-text">${escapeHtml(cleanLink)}</div>
        </div>
      </div>

      <div class="group-card-actions">
        <button class="btn btn-ghost btn-copy-link" title="Salin Tautan Grup" onclick="copyGroupLink('${escapeJs(cleanLink)}', this)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
        </button>
        <a href="${escapeHtml(cleanLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost" style="border:1px solid var(--border)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
            <polyline points="15 3 21 3 21 9"/>
            <line x1="10" y1="14" x2="21" y2="3"/>
          </svg>
          <span>Buka Link</span>
        </a>
        <button class="btn btn-primary" onclick="initiateJoinGroup('${escapeJs(cleanName)}', '${escapeJs(cleanLink)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13">
            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="8.5" cy="7" r="4"/>
            <line x1="20" y1="8" x2="20" y2="14"/>
            <line x1="23" y1="11" x2="17" y2="11"/>
          </svg>
          <span>Gabung via Bot</span>
        </button>
      </div>
    `
    grid.appendChild(card)
  })
}

function renderEmptyState(title, desc) {
  if (!grid) return
  grid.innerHTML = `
    <div class="empty-state" style="grid-column: 1 / -1">
      <div class="empty-state-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="24" height="24">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
      </div>
      <div class="empty-state-title">${escapeHtml(title)}</div>
      <div class="empty-state-desc">${escapeHtml(desc)}</div>
    </div>
  `
}

function renderQuotaExceededState(msg) {
  if (!grid) return
  grid.innerHTML = `
    <div class="empty-state" style="grid-column: 1 / -1; border-color: rgba(255,159,10,.3); background: rgba(255,159,10,.03)">
      <div class="empty-state-icon" style="background:rgba(255,159,10,.12);color:var(--yellow,#ff9f0a)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="24" height="24">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      </div>
      <div class="empty-state-title">Batas Kuota Pencarian Harian Tercapai</div>
      <div class="empty-state-desc">${escapeHtml(msg)}</div>
      <a href="/pricing" class="btn btn-primary btn-sm" style="display:inline-flex;margin-top:14px;padding:8px 18px">
        Tingkatkan Paket Akun &rarr;
      </a>
    </div>
  `
}

function updateQuotaDisplay(quota) {
  const pill = document.getElementById('quota-pill-val')
  const desc = document.getElementById('quota-desc-text')

  if (quota.limit === -1) {
    if (pill) {
      pill.className = 'quota-pill'
      pill.textContent = 'Tanpa Batas'
    }
    if (desc) desc.textContent = 'Akses tanpa batas pencarian aktif untuk akun Anda'
  } else {
    if (pill) {
      if (quota.remaining > 0) {
        pill.className = 'quota-pill limited'
        pill.textContent = `Sisa ${quota.remaining} / ${quota.limit}`
      } else {
        pill.className = 'quota-pill exhausted'
        pill.textContent = 'Kuota Habis'
      }
    }
    if (desc) {
      desc.textContent = `Tersisa ${quota.remaining} dari ${quota.limit} pencarian hari ini (Reset otomatis pukul 00:00)`
    }
  }
}

async function copyGroupLink(link, btn) {
  try {
    await navigator.clipboard.writeText(link)
    Toast.success('Tautan grup berhasil disalin')
    if (btn) {
      const orig = btn.innerHTML
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="14" height="14" style="color:var(--green)"><polyline points="20 6 9 17 4 12"/></svg>`
      setTimeout(() => { btn.innerHTML = orig }, 1500)
    }
  } catch {
    Toast.error('Gagal menyalin tautan')
  }
}

function initiateJoinGroup(name, link) {
  const botsCount = window._CONNECTED_BOTS_COUNT || 0

  if (botsCount === 0) {
    openJoinModal(name, link)
    return
  }

  if (botsCount === 1 && window._FIRST_BOT_SESSION) {
    executeJoinDirectly(window._FIRST_BOT_SESSION, link, name)
    return
  }

  // Multiple bots connected: show selection modal
  openJoinModal(name, link)
}

function openJoinModal(name, link) {
  const modal = document.getElementById('modal-join-bot')
  const nameEl = document.getElementById('modal-group-name')
  const linkEl = document.getElementById('modal-group-link')

  if (nameEl) nameEl.textContent = name || 'Grup WhatsApp'
  if (linkEl) linkEl.value = link || ''
  if (modal) {
    modal.classList.add('open')
    document.body.style.overflow = 'hidden'
  }
}

function closeJoinModal() {
  const modal = document.getElementById('modal-join-bot')
  if (modal) {
    modal.classList.remove('open')
    document.body.style.overflow = ''
  }
}
window.closeJoinModal = closeJoinModal

async function executeJoinDirectly(sessionId, link, groupName = '') {
  Toast.info('Mengirim permintaan bergabung ke grup...')

  try {
    const res = await fetch('/api/group-finder/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, link })
    })
    const data = await res.json()

    if (data.ok) {
      if (data.already) {
        Toast.info('Bot sudah berada di dalam grup ini')
      } else {
        Toast.success(data.message || `Bot berhasil bergabung ke grup "${data.subject || groupName}"`)
      }
    } else {
      if (data.invalid) {
        Toast.warning(data.message || 'Link grup tidak valid atau sudah kadaluarsa. Silakan cari grup yang lain.')
      } else {
        Toast.error(data.message || 'Gagal bergabung ke grup. Silakan coba link grup lainnya.')
      }
    }
  } catch (err) {
    Toast.error('Gagal menghubungi bot: ' + err.message)
  }
}

async function executeJoinGroup(sessionId) {
  const link = document.getElementById('modal-group-link')?.value
  const name = document.getElementById('modal-group-name')?.textContent || ''
  closeJoinModal()
  if (!link) return
  await executeJoinDirectly(sessionId, link, name)
}

function escapeHtml(str) {
  if (!str) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function escapeJs(str) {
  if (!str) return ''
  return String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"')
}
