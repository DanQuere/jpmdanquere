/**
 * DanQuere PWA Install Handler
 * Floating install button & modal guide
 */

(function () {
  let deferredPrompt = null
  const floatBtn = document.getElementById('pwa-float-btn')
  const modal = document.getElementById('pwa-install-modal')
  const closeBtn = document.getElementById('pwa-close-btn')
  const tabChrome = document.getElementById('pwa-tab-chrome')
  const tabSafari = document.getElementById('pwa-tab-safari')
  const stepsChrome = document.getElementById('pwa-steps-chrome')
  const stepsSafari = document.getElementById('pwa-steps-safari')
  const nativeRow = document.getElementById('pwa-native-install-row')
  const nativeBtn = document.getElementById('pwa-native-install-btn')

  // Detect iOS
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream

  // Listen for beforeinstallprompt (Chrome / Android / Edge)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e
    if (nativeRow) nativeRow.style.display = 'block'
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    if (floatBtn) floatBtn.style.display = 'none'
    if (modal) modal.style.display = 'none'
  })

  // Open modal / trigger prompt
  function handleInstallClick() {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      deferredPrompt.userChoice.then((choice) => {
        if (choice.outcome === 'accepted') {
          deferredPrompt = null
        }
      })
    } else {
      openModal()
    }
  }

  function openModal() {
    if (!modal) return
    modal.style.display = 'flex'

    if (isIos) {
      showTab('safari')
    } else {
      showTab('chrome')
    }
  }

  function closeModal() {
    if (!modal) return
    modal.style.display = 'none'
  }

  function showTab(tab) {
    if (tab === 'safari') {
      if (stepsSafari) stepsSafari.style.display = 'block'
      if (stepsChrome) stepsChrome.style.display = 'none'
      if (tabSafari) {
        tabSafari.style.background = '#ffffff'
        tabSafari.style.color = '#0f172a'
        tabSafari.style.fontWeight = '700'
        tabSafari.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)'
      }
      if (tabChrome) {
        tabChrome.style.background = 'transparent'
        tabChrome.style.color = '#64748b'
        tabChrome.style.fontWeight = '600'
        tabChrome.style.boxShadow = 'none'
      }
    } else {
      if (stepsChrome) stepsChrome.style.display = 'block'
      if (stepsSafari) stepsSafari.style.display = 'none'
      if (tabChrome) {
        tabChrome.style.background = '#ffffff'
        tabChrome.style.color = '#0f172a'
        tabChrome.style.fontWeight = '700'
        tabChrome.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)'
      }
      if (tabSafari) {
        tabSafari.style.background = 'transparent'
        tabSafari.style.color = '#64748b'
        tabSafari.style.fontWeight = '600'
        tabSafari.style.boxShadow = 'none'
      }
    }
  }

  floatBtn?.addEventListener('click', handleInstallClick)
  closeBtn?.addEventListener('click', closeModal)
  tabChrome?.addEventListener('click', () => showTab('chrome'))
  tabSafari?.addEventListener('click', () => showTab('safari'))

  nativeBtn?.addEventListener('click', () => {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      deferredPrompt.userChoice.then((choice) => {
        if (choice.outcome === 'accepted') {
          closeModal()
          deferredPrompt = null
        }
      })
    }
  })

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal()
  })
})()
