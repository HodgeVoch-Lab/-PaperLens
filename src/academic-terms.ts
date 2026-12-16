import type { AcademicTerm } from './types'

export function termKey(text: string) {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function matchedTerms(text: string, terms: AcademicTerm[]) {
  const normalized = termKey(text)
  return terms.filter((term) => {
    const phrase = term.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${phrase}(?=$|[^\\p{L}\\p{N}])`, 'u').test(normalized)
  }).sort((a, b) => b.id.length - a.id.length).slice(0, 24)
    .map(({ english, chinese }) => ({ english, chinese }))
}
