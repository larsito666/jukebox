// Controle vóór elke commit/publicatie: komt er iets in Git of in de online build dat daar niet
// hoort? Gekochte muziek, quiz-back-ups, sleutels, grote bestanden en (lokaal) de echte titels.
//
//   npm run check:publiek            bestanden die in Git terecht zouden komen
//   npm run check:publiek -- --dist  de productiebuild (dist/)
//
// De echte titels/artiesten staan alleen lokaal in geheime-titels.local (niet in Git). Ontbreekt
// dat bestand (bijv. op GitHub), dan wordt die controle overgeslagen.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const distMode = process.argv.includes('--dist')
const MEDIA = /\.(m4a|mp3|wav|aac|flac|aif|aiff|ogg|opus|jbq)$/i
const ALLOWED_MEDIA = new Set(['test-fixtures/testmelodie.wav']) // zelf gegenereerde testtonen
const TEXT = /\.(js|jsx|mjs|cjs|ts|json|md|html|css|sql|yml|yaml|txt|svg|example)$/i
const MAX_SIZE = 2 * 1024 * 1024
const SECRET = [/sb_secret_[A-Za-z0-9_-]{8,}/, /eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/]

const rel = (p) => relative(root, p).split(sep).join('/')
function walk(dir, skip, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    const r = rel(p)
    if (skip(r, e.isDirectory())) continue
    if (e.isDirectory()) walk(p, skip, out)
    else out.push(r)
  }
  return out
}

/** Wat Git zou meenemen: met een repository via git zelf, anders volgens dezelfde regels als .gitignore. */
function gitFiles() {
  if (existsSync(join(root, '.git'))) {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  }
  const ignored = (r, dir) => {
    const name = r.split('/').pop()
    if (dir) return ['node_modules', 'dist', '.git', 'Songs'].includes(name)
    if (/\.local$/.test(name) || /^\.env($|\.)/.test(name) && name !== '.env.example') return true
    if (MEDIA.test(name) && !/^test-fixtures\/[^/]+\.wav$/.test(r)) return true
    return false
  }
  return walk(root, ignored)
}

const files = distMode ? (existsSync(join(root, 'dist')) ? walk(join(root, 'dist'), () => false) : null) : gitFiles()
if (!files) {
  console.error('Geen dist/ gevonden: eerst npm run build')
  process.exit(1)
}

const titlesFile = join(root, 'geheime-titels.local')
const titles = existsSync(titlesFile)
  ? readFileSync(titlesFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.toLowerCase())
  : null

const problems = []
for (const f of files) {
  const p = join(root, f)
  if (!existsSync(p)) continue
  if (f === 'geheime-titels.local') {
    problems.push(`${f}: lokaal bestand met de echte titels hoort niet in Git`)
    continue
  }
  const size = statSync(p).size
  if (MEDIA.test(f) && !ALLOWED_MEDIA.has(f)) problems.push(`${f}: muziek- of back-upbestand`)
  if (/^Songs\//i.test(f)) problems.push(`${f}: map Songs (gekochte muziek)`)
  if (/(^|\/)\.env($|\.)/.test(f) && !f.endsWith('.env.example')) problems.push(`${f}: omgevingsbestand`)
  if (size > MAX_SIZE && f !== 'package-lock.json' && !ALLOWED_MEDIA.has(f)) problems.push(`${f}: groot bestand (${(size / 1048576).toFixed(1)} MB)`)
  if (!TEXT.test(f) || size > 8 * 1024 * 1024) continue
  const text = readFileSync(p, 'utf8')
  for (const re of SECRET) if (re.test(text)) problems.push(`${f}: lijkt een geheime sleutel te bevatten (${re.source.slice(0, 18)}…)`)
  if (titles) {
    const low = text.toLowerCase()
    const hit = titles.find((t) => low.includes(t))
    if (hit) problems.push(`${f}: bevat een echte titel/artiest uit de quiz ("${hit}")`)
  }
}
if (distMode) {
  const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
  if (/(src|href)="\/(?!\/)/.test(html)) problems.push('dist/index.html: absolute paden (werkt niet in een submap van GitHub Pages)')
}

const what = distMode ? 'productiebuild (dist/)' : 'bestanden voor Git'
console.log(`Gecontroleerd: ${files.length} ${what}${titles ? `, ${titles.length} geheime zoektermen` : ' (geen geheime-titels.local: titelcontrole overgeslagen)'}`)
if (problems.length) {
  console.error(`\nNIET publiceren, ${problems.length} probleem/problemen:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log('In orde: geen muziek, back-ups, sleutels of quizgegevens gevonden.')
