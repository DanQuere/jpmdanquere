/**
 * top4top.js — Menggunakan VyDrive Cloud API (https://vydrive.zone.id)
 * Menggantikan top4top lama untuk seluruh kebutuhan upload media
 */

import { uploadToVyDrive } from './vydrive.js'

/**
 * @param {Buffer} buffer   - isi file
 * @param {string} filename - nama file termasuk ekstensi
 * @returns {{ ok: boolean, url?: string, deleteUrl?: string, error?: string }}
 */
export async function uploadToTop4top(buffer, filename) {
  const result = await uploadToVyDrive(buffer, filename)
  if (!result.ok) {
    return { ok: false, error: result.error }
  }
  return {
    ok: true,
    url: result.url,
    directUrl: result.directUrl,
    deleteUrl: null,
  }
}

export { uploadToVyDrive }
export default uploadToTop4top
