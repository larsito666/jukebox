// Metadata (tags + albumhoes) lokaal uitlezen met music-metadata.
// Ondersteunt o.a. MP4/M4A (iTunes-atoms), MP3 (ID3v1/v2) en WAV (RIFF INFO / ID3-chunk).
import { parseBlob, selectCover } from 'music-metadata'

/** Afbeeldingstype bepalen aan de hand van de eerste bytes. */
export function sniffImageType(bytes) {
  if (bytes.length < 4) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  return null
}

const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0

/**
 * Terugvaloptie voor M4A: zoek het 'covr'-atom zelf op en lees de afbeelding uit het
 * 'data'-atom, ongeacht het opgegeven datatype. music-metadata slaat hoezen over als het
 * datatype niet 13 (JPEG) of 14 (PNG) is, bijvoorbeeld 0 ('impliciet') of 27 (BMP).
 */
export function findMp4Cover(bytes) {
  for (let i = 4; i < bytes.length - 24; i++) {
    // 'covr' gevolgd door een 'data'-atom
    if (bytes[i] !== 0x63 || bytes[i + 1] !== 0x6f || bytes[i + 2] !== 0x76 || bytes[i + 3] !== 0x72) continue
    if (bytes[i + 8] !== 0x64 || bytes[i + 9] !== 0x61 || bytes[i + 10] !== 0x74 || bytes[i + 11] !== 0x61) continue
    const dataSize = u32(bytes, i + 4)
    const start = i + 20 // size(4) 'data'(4) type(4) locale(4)
    const end = Math.min(bytes.length, i + 4 + dataSize)
    if (dataSize < 20 || end <= start) continue
    const img = bytes.subarray(start, end)
    const type = sniffImageType(img)
    if (type) return { data: img, format: type, declaredType: u32(bytes, i + 12) & 0xffffff }
  }
  return null
}

export async function readMetadata(file) {
  const t0 = performance.now()
  const meta = await parseBlob(file, { duration: false, skipCovers: false })
  const { common, format } = meta
  let cover = selectCover(common.picture)
  let coverSource = cover ? 'tags' : null
  const notes = (meta.quality?.warnings ?? []).map((w) => w.message)

  if (!cover && /m4a|mp4|m4b/i.test(file.name + ' ' + (format.container ?? ''))) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const found = findMp4Cover(bytes)
    if (found) {
      cover = found
      coverSource = `eigen M4A-scan (datatype ${found.declaredType})`
    } else {
      notes.push("Geen 'covr'-atom met afbeelding in het bestand gevonden")
    }
  }

  let coverUrl = null
  if (cover) {
    const type = sniffImageType(cover.data) ?? cover.format
    coverUrl = URL.createObjectURL(new Blob([cover.data], { type }))
  }
  return {
    title: common.title ?? null,
    artist: common.artist ?? null,
    album: common.album ?? null,
    year: common.year ?? (common.date ? String(common.date).slice(0, 4) : null),
    coverUrl,
    coverType: cover ? (sniffImageType(cover.data) ?? cover.format) : null,
    coverSource,
    notes,
    container: format.container ?? null,
    codec: format.codec ?? null,
    bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : null,
    sampleRate: format.sampleRate ?? null,
    channels: format.numberOfChannels ?? null,
    lossless: format.lossless ?? null,
    metaDuration: format.duration ?? null,
    parseMs: Math.round(performance.now() - t0),
  }
}
