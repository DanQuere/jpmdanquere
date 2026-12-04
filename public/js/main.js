/* =============================================
   MAIN.JS — Global utilities
   ============================================= */

// ── Theme management ──
const ThemeManager = {
  KEY: 'dq-theme',

  get() {
    return localStorage.getItem(this.KEY) || 'dark'
  },

  set(theme) {
    localStorage.setItem(this.KEY, theme)
    document.documentElement.setAttribute('data-theme', theme)
    this._updateToggles(theme)
  },

  toggle() {
    const next = this.get() === 'light' ? 'dark' : 'light'
    this.set(next)
    return next
  },

  init() {
    const t = this.get()
    document.documentElement.setAttribute('data-theme', t)
    this._updateToggles(t)
  },

  _updateToggles(theme) {
    document.querySelectorAll('[data-theme-toggle]').forEach(el => {
      el.setAttribute('data-current-theme', theme)
    })
    // Update thumb icon
    document.querySelectorAll('.theme-toggle-thumb svg').forEach(svg => {
      if (theme === 'dark') {
        svg.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="currentColor" stroke="none"/>'
      } else {
        svg.innerHTML = '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/><line x1="12" y1="1" x2="12" y2="3" stroke="currentColor" stroke-width="2"/><line x1="12" y1="21" x2="12" y2="23" stroke="currentColor" stroke-width="2"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" stroke="currentColor" stroke-width="2"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" stroke="currentColor" stroke-width="2"/><line x1="1" y1="12" x2="3" y2="12" stroke="currentColor" stroke-width="2"/><line x1="21" y1="12" x2="23" y2="12" stroke="currentColor" stroke-width="2"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" stroke="currentColor" stroke-width="2"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" stroke="currentColor" stroke-width="2"/>'
      }
    })
  }
}

// ── Toast notifications ──
const Toast = {
  container: null,

  _getContainer() {
    if (!this.container) {
      this.container = document.createElement('div')
      this.container.id = 'toast-container'
      document.body.appendChild(this.container)
    }
    return this.container
  },

  show(msg, type = 'info', duration = 3500) {
    const icons = {
      success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
      error:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
    }
    const colors = {
      success: 'var(--green)',
      error:   'var(--red)',
      warning: 'var(--yellow)',
      info:    'var(--blue)'
    }

    const el = document.createElement('div')
    el.className = `toast toast-${type}`
    el.style.cssText = `color:${colors[type]};`
    el.innerHTML = `${icons[type] || icons.info}<span style="color:var(--text);flex:1">${msg}</span>`

    const container = this._getContainer()
    container.appendChild(el)

    const remove = () => {
      el.classList.add('hiding')
      el.addEventListener('animationend', () => el.remove(), { once: true })
    }

    el.addEventListener('click', remove)
    setTimeout(remove, duration)
    return el
  },

  success(msg, d) { return this.show(msg, 'success', d) },
  error(msg, d)   { return this.show(msg, 'error', d) },
  warning(msg, d) { return this.show(msg, 'warning', d) },
  info(msg, d)    { return this.show(msg, 'info', d) }
}

// ── Mobile sidebar toggle ──
function initMobileSidebar() {
  const sidebar  = document.getElementById('main-sidebar')
  const overlay  = document.getElementById('sidebar-overlay')
  const menuBtn  = document.querySelector('.topbar-menu-btn')

  if (!sidebar) return

  function open() {
    sidebar.classList.add('mobile-open')
    overlay.classList.add('visible')
    document.body.style.overflow = 'hidden'
  }

  function close() {
    sidebar.classList.remove('mobile-open')
    overlay.classList.remove('visible')
    document.body.style.overflow = ''
  }

  menuBtn?.addEventListener('click', open)
  overlay?.addEventListener('click', close)
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
}

// ── Form loading state ──
document.querySelectorAll('form').forEach(form => {
  if (form.querySelector('.dq-captcha')) return
  form.addEventListener('submit', (e) => {
    if (e.defaultPrevented) return
    const btn = form.querySelector('button[type="submit"]')
    if (btn && !btn.disabled) {
      btn.disabled = true
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML
      btn.innerHTML = '<span class="spinner spinner-sm"></span> Memproses...'
      setTimeout(() => {
        btn.disabled = false
        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml
      }, 8000)
    }
  })
})

window.addEventListener('pageshow', () => {
  document.querySelectorAll('form button[type="submit"][data-orig-html]').forEach(btn => {
    btn.disabled = false
    btn.innerHTML = btn.dataset.origHtml
  })
})

// ── Init on DOM ready ──
document.addEventListener('DOMContentLoaded', () => {
  ThemeManager.init()
  initMobileSidebar()
  if (typeof lucide !== 'undefined') lucide.createIcons()
})

// ── Custom Dialog (replaces native browser alert / confirm / prompt) ──
const Dialog = {
  _overlay(inner) {
    const el = document.createElement('div')
    el.className = 'dq-dialog-overlay'
    el.innerHTML = `<div class="dq-dialog" role="dialog" aria-modal="true">${inner}</div>`
    document.body.appendChild(el)
    return el
  },

  alert(msg, { title = 'Informasi', type = 'info' } = {}) {
    return new Promise(resolve => {
      const icons = {
        info:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`,
        error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
        warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
      }
      const bg = { info:'var(--blue-dim)', success:'var(--green-dim)', error:'var(--red-dim)', warning:'rgba(255,159,10,.12)' }
      const fg = { info:'var(--blue)',     success:'var(--green)',     error:'var(--red)',     warning:'var(--yellow)' }
      const t  = icons[type] ? type : 'info'
      const ov = this._overlay(`
        <div class="dq-dialog-body">
          <div class="dq-dialog-icon" style="background:${bg[t]};color:${fg[t]}">${icons[t]}</div>
          <div class="dq-dialog-title">${title}</div>
          <div class="dq-dialog-msg">${msg}</div>
        </div>
        <div class="dq-dialog-actions">
          <button class="dq-dialog-btn-ok" data-dlg="ok">OK</button>
        </div>`)
      ov.querySelector('[data-dlg="ok"]').onclick = () => { ov.remove(); resolve() }
    })
  },

  confirm(msg, { title = 'Konfirmasi', okText = 'Ya', cancelText = 'Batal', danger = false } = {}) {
    return new Promise(resolve => {
      const iconHtml = danger
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
      const ov = this._overlay(`
        <div class="dq-dialog-body">
          <div class="dq-dialog-icon" style="background:${danger ? 'var(--red-dim)' : 'var(--blue-dim)'};color:${danger ? 'var(--red)' : 'var(--blue)'}">
            ${iconHtml}
          </div>
          <div class="dq-dialog-title">${title}</div>
          <div class="dq-dialog-msg">${msg}</div>
        </div>
        <div class="dq-dialog-actions">
          <button class="dq-dialog-btn-cancel" data-dlg="cancel">${cancelText}</button>
          <button class="${danger ? 'dq-dialog-btn-danger' : 'dq-dialog-btn-ok'}" data-dlg="ok">${okText}</button>
        </div>`)
      ov.querySelector('[data-dlg="cancel"]').onclick = () => { ov.remove(); resolve(false) }
      ov.querySelector('[data-dlg="ok"]').onclick     = () => { ov.remove(); resolve(true) }
      ov.addEventListener('click', e => { if (e.target === ov) { ov.remove(); resolve(false) } })
    })
  },

  prompt(msg, { title = 'Masukkan Teks', placeholder = '', defaultValue = '', okText = 'OK', cancelText = 'Batal' } = {}) {
    return new Promise(resolve => {
      const ov = this._overlay(`
        <div class="dq-dialog-body">
          <div class="dq-dialog-icon" style="background:var(--blue-dim);color:var(--blue)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          </div>
          <div class="dq-dialog-title">${title}</div>
          <div class="dq-dialog-msg">${msg}</div>
          <input id="dq-dlg-inp" class="form-input" type="text" value="${defaultValue}" placeholder="${placeholder}" style="margin-top:12px" />
        </div>
        <div class="dq-dialog-actions">
          <button class="dq-dialog-btn-cancel" data-dlg="cancel">${cancelText}</button>
          <button class="dq-dialog-btn-ok" data-dlg="ok">${okText}</button>
        </div>`)
      const inp    = ov.querySelector('#dq-dlg-inp')
      const submit = () => { const v = inp.value; ov.remove(); resolve(v || null) }
      ov.querySelector('[data-dlg="cancel"]').onclick = () => { ov.remove(); resolve(null) }
      ov.querySelector('[data-dlg="ok"]').onclick     = submit
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter')  submit()
        if (e.key === 'Escape') { ov.remove(); resolve(null) }
      })
      ov.addEventListener('click', e => { if (e.target === ov) { ov.remove(); resolve(null) } })
      setTimeout(() => { inp.focus(); inp.select() }, 40)
    })
  }
}

// ── Expose globals ──
window.Toast = Toast
window.ThemeManager = ThemeManager
window.Dialog = Dialog

// ── Bot disconnected interaction guard ──
document.addEventListener('click', e => {
  const locked = e.target.closest('.bot-disconnected-locked')
  if (!locked) return

  // Allow links to /connect to work
  if (e.target.closest('a[href*="/connect"]')) return

  // Allow accordion headers and modal close buttons to toggle so user can inspect panels
  if (e.target.closest('#autobc-hdr, #schedule-hdr, #import-toggle, #bc-toggle, #quick-toggle, #schedule-hdr-c, #history-hdr, #blacklist-hdr-c, .detail-overlay, .detail-drawer-header button, [onclick*="closeDetail"], [onclick*="closeTplModal"]')) {
    return
  }

  // Intercept any button, input, textarea, select, link, checkbox, label, swatch, etc.
  const interactive = e.target.closest('button, input, textarea, select, a, [onclick], .btn, .filter-tab, .bc-type-btn, .bg-swatch, label, [role="button"]')
  if (interactive) {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    Toast.warning('Bot Belum Terhubung. Hubungkan bot WhatsApp terlebih dahulu.')

    const banner = document.querySelector('.bot-warning-banner')
    if (banner) {
      banner.classList.remove('shake')
      void banner.offsetWidth // force reflow
      banner.classList.add('shake')
    }
  }
}, true)

document.addEventListener('focusin', e => {
  const locked = e.target.closest('.bot-disconnected-locked')
  if (!locked) return
  if (e.target.matches('input, textarea, select')) {
    e.target.blur()
    Toast.warning('Bot Belum Terhubung. Hubungkan bot WhatsApp terlebih dahulu.')
  }
}, true)

document.addEventListener('keydown', e => {
  const locked = e.target.closest('.bot-disconnected-locked')
  if (!locked) return
  if (e.target.matches('input, textarea, select, button')) {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    Toast.warning('Bot Belum Terhubung. Hubungkan bot WhatsApp terlebih dahulu.')
  }
}, true)

