/**
 * vydrive.js — Upload file buffer / binary ke VyDrive (https://vydrive.zone.id)
 * Menggunakan Resumable Stream REST API endpoint /upload
 * Built-in Node fetch & FormData
 */

/**
 * Upload file buffer ke VyDrive Cloud Uploader
 * @param {Buffer} buffer       - Buffer isi file
 * @param {string} filename     - Nama file termasuk ekstensi (e.g. foto.jpg, video.mp4)
 * @param {string} [mimetype]   - MIME type file (optional)
 * @param {string} [expiry]     - Masa aktif ('permanent', '24h', '7d', '30d', default 'permanent')
 * @returns {Promise<{ ok: boolean, url?: string, directUrl?: string, downloadUrl?: string, shortId?: string, fileId?: string, name?: string, size?: number, error?: string }>}
 */
export async function uploadToVyDrive(buffer, filename = 'file', mimetype = 'application/octet-stream', expiry = 'permanent') {
  try {
    if (!buffer || !Buffer.isBuffer(buffer)) {
      return { ok: false, error: 'Buffer file tidak valid' }
    }

    const form = new FormData()
    const blob = new Blob([buffer], { type: mimetype })
    form.append('file', blob, filename)
    form.append('expiry', expiry || 'permanent')

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 60000) // 60 detik timeout

    const res = await fetch('https://vydrive.zone.id/upload', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) DanQuereCloud/1.0',
        'Accept': 'application/json',
      },
      body: form,
      signal: controller.signal
    }).finally(() => clearTimeout(timeoutId))

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      return { ok: false, error: `VyDrive HTTP ${res.status}: ${errText || res.statusText}` }
    }

    const data = await res.json()
    if (!data.success && !data.url) {
      return { ok: false, error: data.error || 'Gagal mengupload file ke VyDrive' }
    }

    const finalUrl = data.directUrl || data.url
    return {
      ok: true,
      url: finalUrl,
      directUrl: finalUrl,
      downloadUrl: data.downloadUrl || finalUrl,
      shortId: data.shortId,
      fileId: data.fileId,
      name: data.name || filename,
      size: data.size || buffer.length,
    }
  } catch (err) {
    console.error('[VyDrive] Upload error:', err.message)
    return { ok: false, error: err.name === 'AbortError' ? 'Timeout saat mengunggah ke VyDrive (60s)' : err.message }
  }
}

export default {
  uploadToVyDrive,
}
