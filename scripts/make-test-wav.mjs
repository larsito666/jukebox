// Genereert test-fixtures/testmelodie.wav: 20 s stereo, elke seconde een hogere noot,
// met RIFF INFO-tags (titel, artiest, album, jaar). Zo zijn positie, omkeren en
// toonhoogte goed te horen zonder auteursrechtelijk beschermde muziek.
import { writeFileSync } from 'node:fs'

const SR = 44100
const SECONDS = 20
const n = SR * SECONDS
const pcm = Buffer.alloc(n * 4) // 16-bit stereo
for (let i = 0; i < n; i++) {
  const sec = Math.floor(i / SR)
  const f = 220 * Math.pow(2, sec / 12) // chromatisch oplopend vanaf A3
  const t = (i % SR) / SR
  const env = Math.min(1, t * 50) * Math.min(1, (1 - t) * 20) // klikvrij
  const v = 0.4 * env * Math.sin((2 * Math.PI * f * i) / SR)
  const s = Math.round(v * 32767)
  pcm.writeInt16LE(s, i * 4)
  pcm.writeInt16LE(s, i * 4 + 2)
}

function infoChunk(tags) {
  const parts = Object.entries(tags).map(([id, val]) => {
    let data = Buffer.from(val + '\0', 'latin1')
    if (data.length % 2) data = Buffer.concat([data, Buffer.alloc(1)])
    const h = Buffer.alloc(8)
    h.write(id, 0, 'ascii')
    h.writeUInt32LE(val.length + 1, 4)
    return Buffer.concat([h, data])
  })
  const body = Buffer.concat([Buffer.from('INFO'), ...parts])
  const h = Buffer.alloc(8)
  h.write('LIST', 0, 'ascii')
  h.writeUInt32LE(body.length, 4)
  return Buffer.concat([h, body])
}

const fmt = Buffer.alloc(24)
fmt.write('fmt ', 0, 'ascii')
fmt.writeUInt32LE(16, 4)
fmt.writeUInt16LE(1, 8) // PCM
fmt.writeUInt16LE(2, 10)
fmt.writeUInt32LE(SR, 12)
fmt.writeUInt32LE(SR * 4, 16)
fmt.writeUInt16LE(4, 20)
fmt.writeUInt16LE(16, 22)

const dataHdr = Buffer.alloc(8)
dataHdr.write('data', 0, 'ascii')
dataHdr.writeUInt32LE(pcm.length, 4)

const info = infoChunk({ INAM: 'Testmelodie', IART: 'Jukebox Testband', IPRD: 'Proof of Concept', ICRD: '2026' })
const body = Buffer.concat([Buffer.from('WAVE'), fmt, info, dataHdr, pcm])
const riff = Buffer.alloc(8)
riff.write('RIFF', 0, 'ascii')
riff.writeUInt32LE(body.length, 4)
writeFileSync(new URL('../test-fixtures/testmelodie.wav', import.meta.url), Buffer.concat([riff, body]))
console.log('test-fixtures/testmelodie.wav geschreven')
