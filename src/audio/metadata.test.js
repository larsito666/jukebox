import { describe, expect, it } from 'vitest'
import { findMp4Cover, sniffImageType } from './metadata.js'

function atom(name, payload) {
  const b = new Uint8Array(8 + payload.length)
  new DataView(b.buffer).setUint32(0, b.length)
  b.set([...name].map((c) => c.charCodeAt(0)), 4)
  b.set(payload, 8)
  return b
}

describe('albumhoes uit M4A', () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6])

  for (const type of [0, 13, 27]) {
    it(`vindt de hoes bij datatype ${type}`, () => {
      const head = new Uint8Array(8)
      new DataView(head.buffer).setUint32(0, type)
      const data = atom('data', Uint8Array.from([...head, ...jpeg]))
      const covr = atom('covr', data)
      const file = Uint8Array.from([...new Uint8Array(50), ...covr, ...new Uint8Array(30)])
      const found = findMp4Cover(file)
      expect(found.format).toBe('image/jpeg')
      expect(Array.from(found.data)).toEqual(Array.from(jpeg))
      expect(found.declaredType).toBe(type)
    })
  }

  it('geeft null zonder hoes', () => {
    expect(findMp4Cover(new Uint8Array(200))).toBeNull()
  })

  it('herkent PNG', () => {
    expect(sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png')
  })
})
