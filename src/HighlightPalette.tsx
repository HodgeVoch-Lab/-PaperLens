import { Check } from 'lucide-react'
import { highlightColors } from './annotations'
import type { HighlightColor } from './types'

export default function HighlightPalette({ color, select, menu = false }: {
  color: HighlightColor
  select: (color: HighlightColor) => void
  menu?: boolean
}) {
  return <div className="highlight-palette" role="group" aria-label="高亮颜色">
    {highlightColors.map(({ id, name, ink }) => <button type="button" key={id} className="highlight-swatch"
      role={menu ? 'menuitemradio' : undefined} tabIndex={menu ? -1 : undefined}
      aria-checked={menu ? color === id : undefined} aria-pressed={menu ? undefined : color === id}
      aria-label={`${name}高亮`} title={`${name}高亮`} onClick={() => select(id)}>
      <span style={{ backgroundColor: ink }}>{color === id && <Check size={12} />}</span>
    </button>)}
  </div>
}
