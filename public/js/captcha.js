/**
 * DanQuere Click-to-Verify Captcha Client Widget
 * Anti-Bypass with cryptographic token proof
 * Optimized for speed, reliability & double-submit prevention
 */

(function () {
  async function safeFetchJson(url, options = {}) {
    const res = await fetch(url, options)
    const ct = res.headers.get('content-type') || ''
    if (!res.ok) {
      let msg = `Server merespon ${res.status}`
      if (ct.includes('application/json')) {
        try {
          const j = await res.json()
          if (j && j.message) msg = j.message
        } catch (_) {}
      }
      throw new Error(msg)
    }
    if (!ct.includes('application/json')) {
      throw new Error('Respon server bukan format JSON yang valid')
    }
    return await res.json()
  }

  function initCaptcha(el) {
    if (!el || el.dataset.captchaInited) return
    el.dataset.captchaInited = 'true'

    const form = el.closest('form')
    let isVerifying = false
    let isVerified = false

    el.innerHTML = `
      <div class="dq-captcha-box" role="button" tabindex="0" aria-label="Verifikasi Keamanan" style="display:flex;align-items:center;justify-content:space-between;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px 16px;cursor:pointer;transition:border-color .2s,background .2s,box-shadow .2s;user-select:none">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="dq-captcha-checkbox" style="width:24px;height:24px;border:2px solid rgba(255,255,255,0.3);border-radius:6px;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.2);transition:all .2s;flex-shrink:0">
            <span class="dq-captcha-icon" style="display:flex;align-items:center;justify-content:center"></span>
          </div>
          <div>
            <div class="dq-captcha-label" style="font-size:13.5px;font-weight:600;color:var(--text, #ffffff)">Verifikasi Keamanan</div>
            <div class="dq-captcha-sub" style="font-size:11.5px;color:rgba(255,255,255,0.45)">Klik untuk konfirmasi Anda bukan robot</div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px;opacity:0.75;flex-shrink:0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--blue,#007aff)"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span style="font-size:9px;letter-spacing:0.05em;text-transform:uppercase;color:rgba(255,255,255,0.6);font-weight:600">DanQuere Guard</span>
        </div>
      </div>
      <input type="hidden" name="captcha_proof" class="dq-captcha-proof-input" value="" autocomplete="off" />
      <div class="dq-captcha-error" style="display:none;color:#ff453a;font-size:11.5px;margin-top:6px;padding-left:4px;font-weight:500"></div>
    `

    const box = el.querySelector('.dq-captcha-box')
    const chk = el.querySelector('.dq-captcha-checkbox')
    const icon = el.querySelector('.dq-captcha-icon')
    const label = el.querySelector('.dq-captcha-label')
    const sub = el.querySelector('.dq-captcha-sub')
    const proofInput = el.querySelector('.dq-captcha-proof-input')
    const errEl = el.querySelector('.dq-captcha-error')

    // Selalu kosongkan token lama saat inisialisasi (anti-bfcache / autofill)
    proofInput.value = ''

    let isSubmitting = false

    function resetCaptchaUI() {
      isVerifying = false
      isVerified = false
      isSubmitting = false
      proofInput.value = ''
      chk.style.borderColor = 'rgba(255,255,255,0.3)'
      chk.style.background = 'rgba(0,0,0,0.2)'
      chk.style.color = 'inherit'
      icon.innerHTML = ''
      box.style.borderColor = 'rgba(255,255,255,0.12)'
      box.style.background = 'rgba(255,255,255,0.03)'
      box.style.boxShadow = 'none'
      label.textContent = 'Verifikasi Keamanan'
      label.style.color = 'var(--text, #ffffff)'
      sub.textContent = 'Klik untuk konfirmasi Anda bukan robot'
    }

    async function handleVerifyClick() {
      if (isVerifying || isVerified) return
      isVerifying = true
      errEl.style.display = 'none'

      // Loading state
      chk.style.borderColor = 'var(--blue, #007aff)'
      chk.style.background = 'rgba(0,122,255,0.1)'
      icon.innerHTML = '<span class="spinner" style="width:13px;height:13px;border-width:2px;display:inline-block"></span>'
      label.textContent = 'Memverifikasi...'
      sub.textContent = 'Memeriksa keamanan perangkat'

      try {
        // 1. Ambil challenge dari server
        let chalData
        try {
          chalData = await safeFetchJson('/captcha/challenge')
        } catch (_) {
          chalData = await safeFetchJson('/auth/captcha/challenge')
        }

        if (!chalData || !chalData.ok || !chalData.token) {
          throw new Error(chalData?.message || 'Gagal memulai verifikasi keamanan')
        }

        // Delay interaksi minimum yang wajar & responsif (120ms)
        await new Promise(r => setTimeout(r, 120))

        // 2. Kirim konfirmasi klik ke server
        let verifyData
        try {
          verifyData = await safeFetchJson('/captcha/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: chalData.token })
          })
        } catch (_) {
          verifyData = await safeFetchJson('/auth/captcha/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: chalData.token })
          })
        }

        if (!verifyData || !verifyData.ok || !verifyData.proofToken) {
          throw new Error(verifyData?.message || 'Verifikasi keamanan gagal')
        }

        // Sukses
        isVerified = true
        isVerifying = false
        proofInput.value = verifyData.proofToken

        box.style.borderColor = 'rgba(52, 199, 89, 0.5)'
        box.style.background = 'rgba(52, 199, 89, 0.08)'
        chk.style.background = '#34c759'
        chk.style.borderColor = '#34c759'
        chk.style.color = '#ffffff'
        icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3" style="width:14px;height:14px"><polyline points="20 6 9 17 4 12"/></svg>'
        label.textContent = 'Verifikasi Berhasil'
        label.style.color = '#34c759'
        sub.textContent = 'Terverifikasi secara aman'

      } catch (err) {
        isVerifying = false
        isVerified = false
        proofInput.value = ''

        chk.style.borderColor = '#ff453a'
        chk.style.background = 'rgba(255,69,58,0.1)'
        icon.innerHTML = ''
        label.textContent = 'Verifikasi Gagal'
        label.style.color = '#ff453a'
        sub.textContent = 'Klik untuk mencoba kembali'
        errEl.textContent = err.message || 'Verifikasi keamanan gagal. Silakan klik kembali.'
        errEl.style.display = 'block'
      }
    }

    box.addEventListener('click', handleVerifyClick)
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        handleVerifyClick()
      }
    })

    // Cegah double submit dan validasi centang
    if (form) {
      form.addEventListener('submit', (e) => {
        if (isSubmitting) {
          e.preventDefault()
          return false
        }

        if (!proofInput.value || !isVerified) {
          e.preventDefault()
          box.style.borderColor = '#ff453a'
          box.style.boxShadow = '0 0 0 3px rgba(255, 69, 58, 0.2)'
          errEl.textContent = 'Harap klik verifikasi keamanan sebelum melanjutkan'
          errEl.style.display = 'block'
          box.scrollIntoView({ behavior: 'smooth', block: 'center' })
          return false
        }

        isSubmitting = true

        // Kunci tombol submit agar tidak terjadi double-click / double-request
        const submitBtn = form.querySelector('button[type="submit"]')
        if (submitBtn) {
          if (!submitBtn.dataset.origHtml) submitBtn.dataset.origHtml = submitBtn.innerHTML
          submitBtn.disabled = true
          submitBtn.style.opacity = '0.85'
          submitBtn.style.cursor = 'not-allowed'
          submitBtn.innerHTML = `
            <span class="spinner spinner-sm" style="display:inline-block;vertical-align:middle;margin-right:6px"></span>
            Memproses...
          `
          // Safety timeout jika server tidak redirect / respon lama
          setTimeout(() => {
            isSubmitting = false
            resetCaptchaUI()
            if (submitBtn) {
              submitBtn.disabled = false
              submitBtn.style.opacity = '1'
              submitBtn.style.cursor = 'pointer'
              if (submitBtn.dataset.origHtml) submitBtn.innerHTML = submitBtn.dataset.origHtml
            }
          }, 15000)
        }
      })
    }

    // Reset jika halaman dibuka kembali via tombol Back browser (bfcache)
    window.addEventListener('pageshow', () => {
      resetCaptchaUI()
      const submitBtn = form?.querySelector('button[type="submit"]')
      if (submitBtn) {
        submitBtn.disabled = false
        submitBtn.style.opacity = '1'
        submitBtn.style.cursor = 'pointer'
        if (submitBtn.dataset.origHtml) submitBtn.innerHTML = submitBtn.dataset.origHtml
      }
    })
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.dq-captcha').forEach(initCaptcha)
  })

  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    document.querySelectorAll('.dq-captcha').forEach(initCaptcha)
  }
})()
