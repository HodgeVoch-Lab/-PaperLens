import type { PageRect, TranslationBlock } from './types'

type Part = TranslationBlock & { index: number; original: string }
export type TranslationSection = TranslationBlock & { index: number; equation?: boolean }

const equationNumber = /^\s*[(（]\s*\d+(?:\.\d+)+[a-z]?\s*[)）]?\s*$/i
const mathOperators = /[=∂∫∑∏√±≈≤≥≠∈∞∝]/

function isEquation(text: string) {
  if (/^(?:\$\$[\s\S]+\$\$|\\\[[\s\S]+\\\])$/.test(text.trim())) return true
  const symbols = text.replace(/\\[a-z]+/gi, '')
  const words = symbols.match(/\b[A-Za-z]{3,}\b/g) ?? []
  return mathOperators.test(symbols) && !/\p{Script=Han}/u.test(symbols) &&
    words.every((word) => /^(?:cos|sin|tan|log|exp|min|max|lim|det|mod)$/i.test(word))
}

function isFragment(text: string) {
  return /^[a-zα-ω](?:\s+[a-zα-ω]){0,2}$/iu.test(text) ||
    (text.length <= 14 && !/\p{Script=Han}|[a-z]{3,}/iu.test(text) && /[()+\-*/,;=0-9α-ω∂]/iu.test(text))
}

function union(a: PageRect, b: PageRect): PageRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

function gap(first: number, length: number, second: number, otherLength: number) {
  return Math.max(first - second - otherLength, second - first - length, 0)
}

function equationCrop(rect: PageRect): PageRect {
  const x = Math.max(0, rect.x - .004)
  const y = Math.max(0, rect.y - .004)
  return { x, y, width: Math.min(1, rect.x + rect.width + .004) - x,
    height: Math.min(1, rect.y + rect.height + .004) - y }
}

function matchOriginal(block: TranslationBlock, index: number, originals: TranslationBlock[]) {
  function matches(source: TranslationBlock | undefined) {
    return source && Math.abs(source.rect.x - block.rect.x) < .005 && Math.abs(source.rect.y - block.rect.y) < .005 &&
      Math.abs(source.rect.width - block.rect.width) < .01 && Math.abs(source.rect.height - block.rect.height) < .007
  }
  return (matches(originals[index]) ? originals[index] : originals.find(matches))?.text ?? block.text
}

export function translationSections(blocks: TranslationBlock[], originals: TranslationBlock[] = []): TranslationSection[] {
  const parts: Part[] = blocks.map((block, index) => ({ ...block, index, original: matchOriginal(block, index, originals) }))
  const equations: { rect: PageRect; fontHeight: number; index: number; parts: Part[] }[] = []
  const consumed = new Set<number>()

  for (const part of parts.filter(({ original }) => isEquation(original))) {
    const nearest = equations.find(({ rect }) =>
      gap(rect.y, rect.height, part.rect.y, part.rect.height) <= part.fontHeight * .7 &&
      gap(rect.x, rect.width, part.rect.x, part.rect.width) <= .045)
    if (nearest) {
      nearest.rect = union(nearest.rect, part.rect)
      nearest.parts.push(part)
    } else equations.push({ rect: part.rect, fontHeight: part.fontHeight, index: part.index, parts: [part] })
    consumed.add(part.index)
  }

  for (const part of parts) {
    if (consumed.has(part.index)) continue
    const numbered = equationNumber.test(part.original)
    if (!numbered && !isFragment(part.original.trim())) continue
    const candidates = equations.flatMap((equation) => {
      const { rect } = equation
      const vertical = gap(rect.y, rect.height, part.rect.y, part.rect.height)
      const horizontal = gap(rect.x, rect.width, part.rect.x, part.rect.width)
      if (vertical > part.fontHeight * .65 || (numbered ? part.rect.x < rect.x : horizontal > .055)) return []
      if (numbered && parts.some(({ original, rect: between }) =>
        between.x > rect.x + rect.width && between.x < part.rect.x && between.width > .1 &&
        gap(between.y, between.height, part.rect.y, part.rect.height) === 0 &&
        !isEquation(original) && !equationNumber.test(original))) return []
      return [{ equation, distance: vertical * 2 + horizontal }]
    }).sort((a, b) => a.distance - b.distance)
    const target = candidates[0]?.equation
    if (!target) continue
    target.rect = union(target.rect, part.rect)
    target.parts.push(part)
    consumed.add(part.index)
  }

  return [
    ...parts.filter(({ index }) => !consumed.has(index)),
    ...equations.map(({ rect, index, fontHeight, parts: fragments }) => ({
      // Render the actual equation layout, including fraction bars and subscripts, from the source PDF.
      equation: true, rect: equationCrop(rect), index, fontHeight, text: fragments.map(({ original }) => original).join(' '),
    })),
  ].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
}

export function paragraphPositions(
  sections: TranslationSection[],
  heights: number[],
  pageWidth: number,
  pageHeight: number,
  position: (y: number) => number,
) {
  const placed: { top: number; bottom: number; left: number; right: number }[] = []
  for (const [index, { rect }] of sections.entries()) {
    let top = position(rect.y * pageHeight)
    const left = rect.x * pageWidth
    const right = left + rect.width * pageWidth
    for (const previous of placed) {
      if (previous.right > left + .5 && previous.left < right - .5) top = Math.max(top, previous.bottom + 4)
    }
    placed.push({ top, bottom: top + heights[index], left, right })
  }
  return placed
}
