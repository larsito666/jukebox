// Procedurele texturen (canvas) voor de realistische jukebox.
// Alles wordt in de browser gegenereerd: geen afbeeldingsbestanden nodig.
import * as THREE from 'three'

function canvas(w, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')]
}

function tex(c, { srgb = true, repeat, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = aniso
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  t.needsUpdate = true
  return t
}

// Eenvoudige deterministische ruis
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
function noise1(x) {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return hash(i) * (1 - u) + hash(i + 1) * u
}
function noise2(x, y) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const h = (a, b) => hash(a * 57 + b * 131)
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v
}
function fbm(x, y) {
  let a = 0.5
  let s = 0
  for (let o = 0; o < 4; o++) {
    s += a * noise2(x, y)
    x *= 2.03
    y *= 2.03
    a *= 0.5
  }
  return s
}

// ───────────────────────── Vinyl ─────────────────────────
// Verhoudingen (straal 0..1): groot 45-toerengat, label, dode groef, muziekgroeven met
// trackpauzes, inloopgroef en verhoogde rand.
export const VINYL = {
  hole: 0.214,
  label: 0.49,
  deadWax: 0.575,
  groovesEnd: 0.952,
  leadIn: 0.972,
  gaps: [0.7, 0.835],
}

/** Straal (0..1) ↔ v-coördinaat van het vinyloppervlak (polaire uv: u = hoek, v = straal). */
export const vinylV = (r) => (r - VINYL.label) / (1 - VINYL.label)

/**
 * Polaire texturen voor het vinyloppervlak: smalle, hoge kaarten (hoek × straal).
 * Doordat de groeven langs u lopen, blijven ze haarscherp tot dichtbij en kost het
 * nauwelijks geheugen. De anisotrope glans volgt vanzelf de groefrichting (u).
 */
export function vinylTextures(H = 2048, W = 64) {
  const [c, g] = canvas(W, H)
  const [rc, rg] = canvas(W, H)
  const [nc, ng] = canvas(8, H)
  const img = g.createImageData(W, H)
  const rimg = rg.createImageData(W, H)
  const nimg = ng.createImageData(8, H)
  // 1D-hoogteprofiel langs de straal (muziekmodulatie → banden met wisselende glans)
  const h = new Float32Array(H)
  const lum = new Float32Array(H)
  const rough = new Float32Array(H)
  let seed = 11
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  let walk = 0
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H
    const r = VINYL.label + v * (1 - VINYL.label)
    walk = walk * 0.92 + (rnd() - 0.5) * 0.6
    const loud = noise1(r * 140) * 0.55 + noise1(r * 37 + 3) * 0.45 // luide/zachte passages
    let zone = 'groove'
    if (r < VINYL.deadWax) zone = 'dead'
    else if (r > VINYL.leadIn) zone = 'rim'
    else if (r > VINYL.groovesEnd) zone = 'leadin'
    else for (const gp of VINYL.gaps) if (Math.abs(r - gp) < 0.0055) zone = 'gap'
    if (zone === 'groove') {
      h[y] = Math.sin(y * (1.7 + loud * 1.3)) * (0.35 + loud * 0.65) + walk * 0.5
      lum[y] = 9 + loud * 5 + rnd() * 2
      rough[y] = 0.17 + loud * 0.1
    } else if (zone === 'gap') {
      h[y] = 0
      lum[y] = 6
      rough[y] = 0.07
    } else if (zone === 'dead') {
      // uitloopgroef: een paar wijde spiraalringen in glad vinyl
      const k = (VINYL.deadWax - r) / (VINYL.deadWax - VINYL.label)
      const ringy = k > 0.15 && k < 0.85 && Math.sin(k * 60) > 0.92
      h[y] = ringy ? 1 : 0
      lum[y] = ringy ? 12 : 7.5
      rough[y] = ringy ? 0.2 : 0.08
    } else if (zone === 'leadin') {
      h[y] = Math.sin(y * 0.45) * 0.8
      lum[y] = 10
      rough[y] = 0.22
    } else {
      h[y] = 0
      lum[y] = 9
      rough[y] = 0.16
    }
  }
  for (let y = 0; y < H; y++) {
    const dh = (h[Math.min(H - 1, y + 1)] - h[Math.max(0, y - 1)]) * 0.5
    // tangentruimte: x langs de groef (u), y dwars (v); kleine helling → fijne ringen
    const ny = -dh * 0.22
    const nz = 1
    const len = Math.hypot(ny, nz)
    for (let x = 0; x < 8; x++) {
      const i = (y * 8 + x) * 4
      nimg.data[i] = 128
      nimg.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255)
      nimg.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
      nimg.data[i + 3] = 255
    }
    for (let x = 0; x < W; x++) {
      // lichte variatie langs de omtrek, zodat je de plaat ziet draaien
      const ang = (x / W) * Math.PI * 2
      const around = Math.sin(ang * 2 + y * 0.002) * 0.5 + noise1(x * 0.35 + y * 0.004) * 0.6
      const i = (y * W + x) * 4
      const l = lum[y] + around * 1.2
      img.data[i] = l
      img.data[i + 1] = l
      img.data[i + 2] = l + 1
      img.data[i + 3] = 255
      const rv = Math.round(Math.min(1, rough[y] + around * 0.03) * 255)
      rimg.data[i] = rv
      rimg.data[i + 1] = rv
      rimg.data[i + 2] = rv
      rimg.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  rg.putImageData(rimg, 0, 0)
  ng.putImageData(nimg, 0, 0)
  const opts = { aniso: 16 }
  const map = tex(c, opts)
  const roughnessMap = tex(rc, { ...opts, srgb: false })
  const normalMap = tex(nc, { ...opts, srgb: false })
  for (const t of [map, roughnessMap, normalMap]) t.wrapS = THREE.RepeatWrapping
  return { map, roughnessMap, normalMap }
}

/**
 * Papieren platenlabel (rond het grote 45-toerengat). Artiest in een boog boven het gat,
 * titel in een boog eronder, zodat beide leesbaar blijven. Met `image` wordt de
 * albumhoes als label gebruikt.
 */
export function labelTexture({ base = '#5e0f1b', ink = '#e8c77a', code = 'A1', artist = '', title = '', image = null } = {}, size = 1024) {
  const [c, g] = canvas(size)
  const R = size / 2
  const holeR = R * (VINYL.hole / VINYL.label)
  g.translate(R, R)
  // Papier met lichte vlekkerigheid en vezels
  const grad = g.createRadialGradient(-R * 0.25, -R * 0.3, R * 0.1, 0, 0, R)
  grad.addColorStop(0, shade(base, 16))
  grad.addColorStop(1, shade(base, -14))
  g.fillStyle = grad
  g.beginPath()
  g.arc(0, 0, R, 0, Math.PI * 2)
  g.fill()
  for (let k = 0; k < 2600; k++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.035})`
    g.fillRect((Math.random() - 0.5) * size, (Math.random() - 0.5) * size, 1 + Math.random() * 3, 1)
  }
  if (image) {
    g.save()
    g.beginPath()
    g.arc(0, 0, R * 0.985, 0, Math.PI * 2)
    g.clip()
    const s = Math.max(size / image.width, size / image.height)
    g.drawImage(image, (-image.width * s) / 2, (-image.height * s) / 2, image.width * s, image.height * s)
    // vernis-glans en drukrand
    g.globalCompositeOperation = 'multiply'
    g.fillStyle = 'rgba(235,225,205,1)'
    g.fillRect(-R, -R, size, size)
    g.restore()
  } else {
    g.strokeStyle = ink
    g.fillStyle = ink
    g.globalAlpha = 0.85
    g.lineWidth = size * 0.006
    ring(g, R * 0.94)
    g.lineWidth = size * 0.0022
    ring(g, R * 0.9)
    ring(g, holeR + R * 0.06)
    g.globalAlpha = 1
    const fontS = (w, s, fam) => `${w} ${size * s}px ${fam}`
    if (artist || title) {
      arcText(g, artist.toUpperCase(), R * 0.72, -Math.PI / 2, fontS(600, 0.085, '"Josefin Sans", sans-serif'), Math.min(0.15, 2.5 / Math.max(6, artist.length)))
      arcText(g, title, R * 0.7, Math.PI / 2, fontS('italic 400', 0.092, '"Playfair Display", serif'), Math.min(0.13, 2.4 / Math.max(6, title.length)), true)
    } else {
      arcText(g, 'JUKEBOX  RECORDS', R * 0.74, -Math.PI / 2, fontS(600, 0.07, '"Josefin Sans", sans-serif'), 0.115)
      arcText(g, `${code}  ·  45 RPM`, R * 0.72, Math.PI / 2, fontS('italic 400', 0.078, '"Playfair Display", serif'), 0.1, true)
    }
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = fontS(600, 0.045, '"Josefin Sans", sans-serif')
    g.fillText('45', -R * 0.71, 0)
    g.fillText(code, R * 0.71, 0)
  }
  // licht verkleurde rand rond het gat (slijtage van de spil)
  const wear = g.createRadialGradient(0, 0, holeR, 0, 0, holeR + R * 0.08)
  wear.addColorStop(0, 'rgba(0,0,0,0.35)')
  wear.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = wear
  g.beginPath()
  g.arc(0, 0, holeR + R * 0.08, 0, Math.PI * 2)
  g.fill()
  return tex(c, { aniso: 16 })
}


function ring(g, r) {
  g.beginPath()
  g.arc(0, 0, r, 0, Math.PI * 2)
  g.stroke()
}
function fitText(g, text, x, y, maxW) {
  const w = g.measureText(text).width
  if (w > maxW) {
    g.save()
    g.translate(x, y)
    g.scale(maxW / w, 1)
    g.fillText(text, 0, 0)
    g.restore()
  } else g.fillText(text, x, y)
}
function arcText(g, text, r, center, font, spacing, bottom = false) {
  g.save()
  g.font = font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const chars = [...text]
  const step = bottom ? -spacing : spacing
  const start = center - ((chars.length - 1) * step) / 2
  chars.forEach((ch, i) => {
    const a = start + i * step
    g.save()
    if (bottom) {
      g.rotate(a - Math.PI / 2)
      g.fillText(ch, 0, r)
    } else {
      g.rotate(a + Math.PI / 2)
      g.fillText(ch, 0, -r)
    }
    g.restore()
  })
  g.restore()
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16)
  const cl = (v) => Math.max(0, Math.min(255, v))
  const r = cl((n >> 16) + amt)
  const gg = cl(((n >> 8) & 255) + amt)
  const b = cl((n & 255) + amt)
  return `rgb(${r},${gg},${b})`
}

// ───────────────────────── Hout ─────────────────────────
export function woodTexture(size = 1024) {
  const [c, g] = canvas(size)
  const img = g.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      // Golvende jaarringen langs de verticale nerf
      const warp = fbm(u * 3, v * 0.8) * 2.2
      const gr = Math.sin((u * 38 + warp * 6) * Math.PI)
      const fine = noise2(u * 400, v * 8)
      const fig = fbm(u * 10, v * 40)
      const t = 0.45 + gr * 0.18 + fine * 0.12 + fig * 0.25
      const i = (y * size + x) * 4
      img.data[i] = 26 + t * 46
      img.data[i + 1] = 11 + t * 22
      img.data[i + 2] = 5 + t * 10
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return tex(c, { repeat: [1, 1] })
}

/** Zachte radiale gloed (voor achtergrondlicht in stof, vloer, enz.). */
export function glowTexture(inner = 'rgba(255,170,90,1)', outer = 'rgba(255,90,60,0)', size = 256) {
  const [c, g] = canvas(size)
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gr.addColorStop(0, inner)
  gr.addColorStop(1, outer)
  g.fillStyle = gr
  g.fillRect(0, 0, size, size)
  return tex(c)
}

// ───────────────────────── Titelkaartjes ─────────────────────────
export function stripsTexture(strips, active = -1, w = 1024, h = 360) {
  const [c, g] = canvas(w, h)
  g.fillStyle = '#120806'
  g.fillRect(0, 0, w, h)
  const cols = 2
  const rows = Math.ceil(strips.length / cols)
  const pad = 14
  const cw = (w - pad * (cols + 1)) / cols
  const ch = (h - pad * (rows + 1)) / rows
  strips.forEach((s, i) => {
    const col = Math.floor(i / rows)
    const row = i % rows
    const x = pad + col * (cw + pad)
    const y = pad + row * (ch + pad)
    const on = i === active
    g.fillStyle = on ? '#fff3d6' : s.done ? '#b9ad92' : '#e9dcbc'
    g.fillRect(x, y, cw, ch)
    g.fillStyle = '#9e1c1c'
    g.fillRect(x, y, cw, Math.max(3, ch * 0.08))
    g.fillRect(x, y + ch - Math.max(3, ch * 0.08), cw, Math.max(3, ch * 0.08))
    g.fillStyle = '#8a1616'
    g.font = `700 ${ch * 0.42}px "Playfair Display", serif`
    g.textBaseline = 'middle'
    g.fillText(s.code, x + 10, y + ch / 2 + 1)
    const textX = Math.max(x + ch * 1.25, x + 10 + g.measureText(s.code).width + ch * 0.3)
    g.fillStyle = '#2b1d10'
    g.font = `${ch * 0.34}px "Special Elite", monospace`
    g.fillText(s.text || '· · · · · · · ·', textX, y + ch / 2 + 1)
  })
  return tex(c)
}

// ───────────────────────── Toetsen ─────────────────────────
export function keyTexture(letter, size = 128) {
  const [c, g] = canvas(size)
  const gr = g.createLinearGradient(0, 0, 0, size)
  gr.addColorStop(0, '#fbf5e6')
  gr.addColorStop(1, '#d9ceb4')
  g.fillStyle = gr
  g.fillRect(0, 0, size, size)
  g.fillStyle = '#6b1212'
  g.font = `700 ${size * 0.5}px "Playfair Display", serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(letter, size / 2, size / 2 + 4)
  return tex(c)
}

// ───────────────────────── Display ─────────────────────────
export function displayTexture(text, w = 256, h = 96) {
  const [c, g] = canvas(w, h)
  g.fillStyle = '#0b0503'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#ffb347'
  g.shadowColor = '#ff8a1e'
  g.shadowBlur = 14
  g.font = `700 ${h * 0.7}px "Playfair Display", serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, w / 2, h / 2 + 4)
  return tex(c)
}

// ───────────────────────── Lichtzuil (geanimeerd) ─────────────────────────
export function columnTexture(size = 256) {
  const [c, g] = canvas(64, size)
  for (let y = 0; y < size; y++) {
    const t = y / size
    const band = Math.sin(t * Math.PI * 6) * 0.5 + 0.5
    const r = 255
    const gg = Math.round(120 + band * 90)
    const b = Math.round(40 + band * 40)
    g.fillStyle = `rgb(${r},${gg},${b})`
    g.fillRect(0, y, 64, 1)
  }
  // ribbels van geprofileerd glas
  for (let x = 0; x < 64; x += 8) {
    const lg = g.createLinearGradient(x, 0, x + 8, 0)
    lg.addColorStop(0, 'rgba(0,0,0,0.35)')
    lg.addColorStop(0.5, 'rgba(255,255,255,0.15)')
    lg.addColorStop(1, 'rgba(0,0,0,0.35)')
    g.fillStyle = lg
    g.fillRect(x, 0, 8, size)
  }
  const t = tex(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

// ───────────────────────── Rubber mat ─────────────────────────
export function matTexture(size = 512) {
  const [c, g] = canvas(size)
  const R = size / 2
  g.fillStyle = '#121212'
  g.fillRect(0, 0, size, size)
  g.translate(R, R)
  for (let r = R * 0.18; r < R; r += 6) {
    g.strokeStyle = 'rgba(255,255,255,0.05)'
    g.lineWidth = 2
    ring(g, r)
  }
  return tex(c)
}

// ───────────────────────── Stof van de luidspreker ─────────────────────────
/** Geweven luidsprekerstof: donker brons met goudkleurige draad (geen effen rood). */
export function fabricTexture(size = 512) {
  const [c, g] = canvas(size)
  g.fillStyle = '#24160d'
  g.fillRect(0, 0, size, size)
  for (let y = 0; y < size; y += 2) {
    g.fillStyle = `rgba(0,0,0,${0.22 + Math.random() * 0.12})`
    g.fillRect(0, y, size, 1)
  }
  for (let x = 0; x < size; x += 2) {
    g.fillStyle = `rgba(214,170,98,${0.05 + Math.random() * 0.05})`
    g.fillRect(x, 0, 1, size)
  }
  // af en toe een glanzende metaaldraad
  for (let x = 0; x < size; x += 16) {
    g.fillStyle = 'rgba(240,200,130,0.12)'
    g.fillRect(x, 0, 1, size)
  }
  return tex(c, { repeat: [4, 4] })
}

/** Geborsteld metaal: fijne horizontale slijplijnen (voor anisotrope glans). */
export function brushedTexture(size = 512) {
  const [c, g] = canvas(size)
  g.fillStyle = '#9a9a9a'
  g.fillRect(0, 0, size, size)
  for (let k = 0; k < size * 3; k++) {
    const y = Math.random() * size
    const l = 120 + Math.random() * 110
    g.fillStyle = `rgba(${l},${l},${l},${0.08 + Math.random() * 0.15})`
    g.fillRect(0, y, size, 0.6 + Math.random())
  }
  return tex(c, { srgb: false, repeat: [1, 1], aniso: 16 })
}

/** Gelakte art-deco achterwand in de koepel: geborstelde gouden stralen op donker lak. */
export function sunburstTexture(size = 1024) {
  const [c, g] = canvas(size)
  const gr = g.createRadialGradient(size / 2, size, 0, size / 2, size, size)
  gr.addColorStop(0, '#4a2c14')
  gr.addColorStop(0.55, '#1d120b')
  gr.addColorStop(1, '#0d0907')
  g.fillStyle = gr
  g.fillRect(0, 0, size, size)
  g.save()
  g.translate(size / 2, size)
  for (let k = 0; k < 28; k++) {
    const a = -Math.PI + (k + 0.5) * (Math.PI / 28)
    g.save()
    g.rotate(a + Math.PI / 2)
    const lg = g.createLinearGradient(0, 0, 0, -size)
    lg.addColorStop(0, 'rgba(225,180,105,0.0)')
    lg.addColorStop(0.28, 'rgba(225,180,105,0.5)')
    lg.addColorStop(1, 'rgba(225,180,105,0.12)')
    g.fillStyle = lg
    g.beginPath()
    g.moveTo(-1, 0)
    g.lineTo(-7, -size)
    g.lineTo(7, -size)
    g.lineTo(1, 0)
    g.fill()
    g.restore()
  }
  g.restore()
  return tex(c)
}

/**
 * Muur van een stijlvolle muziekbar: donkere notenhouten lambrisering, messing lijst,
 * flessengroen damastbehang en twee warme lichtbundels van wandlampen.
 */
export function wallTexture(w = 1024, h = 768, { width = 4, height = 3, wainscot = 0.92 } = {}) {
  const [c, g] = canvas(w, h)
  const px = (m) => (m / height) * h // meters → pixels (verticaal)
  const yW = h - px(wainscot) // bovenkant lambrisering
  // Behang: diep flessengroen met verloop
  const bg = g.createLinearGradient(0, 0, 0, yW)
  bg.addColorStop(0, '#0c1c17')
  bg.addColorStop(1, '#1b3d31')
  g.fillStyle = bg
  g.fillRect(0, 0, w, yW)
  // Damastmotief (subtiel, glanzend t.o.v. mat)
  const step = 64
  for (let y = -step; y < yW; y += step) {
    for (let x = -step; x < w + step; x += step) {
      const ox = x + ((y / step) % 2) * (step / 2)
      g.save()
      g.translate(ox, y)
      g.strokeStyle = 'rgba(150,190,160,0.035)'
      g.fillStyle = 'rgba(150,190,160,0.018)'
      g.lineWidth = 1.4
      g.beginPath()
      g.ellipse(0, 0, 9, 20, 0, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      for (const s of [-1, 1]) {
        g.beginPath()
        g.moveTo(0, 18)
        g.quadraticCurveTo(s * 22, 10, s * 16, -10)
        g.quadraticCurveTo(s * 10, -22, s * 4, -26)
        g.stroke()
      }
      g.restore()
    }
  }
  // Lichtbundels van wandlampen (zachte boog naar boven en beneden)
  for (const sx of [-0.68, 0.68]) {
    const cx = w / 2 + (sx / width) * w
    const cy = px(height - 1.82)
    const pool = g.createRadialGradient(cx, cy, 4, cx, cy, w * 0.2)
    pool.addColorStop(0, 'rgba(255,205,140,0.55)')
    pool.addColorStop(0.35, 'rgba(255,170,90,0.18)')
    pool.addColorStop(1, 'rgba(255,150,70,0)')
    g.fillStyle = pool
    g.fillRect(0, 0, w, yW)
  }
  // Lambrisering met panelen
  const wg = g.createLinearGradient(0, yW, 0, h)
  wg.addColorStop(0, '#2a160c')
  wg.addColorStop(1, '#170b06')
  g.fillStyle = wg
  g.fillRect(0, yW, w, h - yW)
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,50,25' : '0,0,0'},${Math.random() * 0.12})`
    g.fillRect(Math.random() * w, yW + Math.random() * (h - yW), 1, 6 + Math.random() * 30)
  }
  const pw = (0.62 / width) * w
  const top = yW + px(0.1)
  const bot = h - px(0.2)
  for (let x = -pw / 2 + (w / 2) % pw; x < w; x += pw) {
    const x0 = x + 8
    const x1 = x + pw - 8
    g.strokeStyle = 'rgba(0,0,0,0.55)'
    g.lineWidth = 3
    g.strokeRect(x0, top, x1 - x0, bot - top)
    g.strokeStyle = 'rgba(200,140,80,0.16)'
    g.lineWidth = 1.5
    g.strokeRect(x0 + 3, top + 3, x1 - x0 - 6, bot - top - 6)
  }
  // Messing lijst op de lambrisering
  const rail = g.createLinearGradient(0, yW - 6, 0, yW + 8)
  rail.addColorStop(0, '#5a3d18')
  rail.addColorStop(0.4, '#d9b46a')
  rail.addColorStop(0.7, '#8a6328')
  rail.addColorStop(1, '#2a1a08')
  g.fillStyle = rail
  g.fillRect(0, yW - 6, w, 14)
  // Plint
  g.fillStyle = '#0c0604'
  g.fillRect(0, h - px(0.12), w, px(0.12))
  // Bovenaan donkerder (plafondschaduw)
  const vg = g.createLinearGradient(0, 0, 0, h * 0.4)
  vg.addColorStop(0, 'rgba(0,0,0,0.7)')
  vg.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = vg
  g.fillRect(0, 0, w, h * 0.4)
  return tex(c)
}

// ───────────────────────── Vloer ─────────────────────────
/** Donker eiken visgraatparket met nerf en lakglans. */
export function floorTexture(size = 1024) {
  const [c, g] = canvas(size)
  g.fillStyle = '#100805'
  g.fillRect(0, 0, size, size)
  const pw = size / 14
  const ph = pw * 4
  let seed = 3
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let y = -ph; y < size + ph; y += pw) {
    for (let x = -ph * 2; x < size + ph; x += pw * 2) {
      const l = 30 + rnd() * 18
      g.save()
      g.translate(x + ((y / pw) % 2) * pw, y)
      g.rotate(((y / pw) % 2 ? -1 : 1) * Math.PI / 4)
      const pg = g.createLinearGradient(0, 0, ph, 0)
      pg.addColorStop(0, `rgb(${l + 6},${l * 0.6},${l * 0.34})`)
      pg.addColorStop(1, `rgb(${l - 4},${l * 0.52},${l * 0.28})`)
      g.fillStyle = pg
      g.fillRect(0, 0, ph, pw - 2)
      for (let k = 0; k < 6; k++) {
        g.fillStyle = `rgba(0,0,0,${0.08 + rnd() * 0.1})`
        g.fillRect(0, rnd() * (pw - 2), ph, 1)
      }
      g.restore()
    }
  }
  return tex(c, { repeat: [3, 3] })
}
