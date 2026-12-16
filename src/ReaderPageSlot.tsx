import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import PdfPage from './PdfPage'

type Props = Omit<ComponentProps<typeof PdfPage>, 'estimatedRatio'> & { visible: boolean }

export default function ReaderPageSlot({ visible, width, ...page }: Props) {
  const slot = useRef<HTMLDivElement>(null)
  const measured = useRef({ ratio: 1.31, extra: 0 })

  useLayoutEffect(() => {
    const spread = slot.current?.querySelector<HTMLElement>('.page-spread')
    if (!visible || !spread) return
    const observer = new ResizeObserver(() => {
      const sheet = spread.querySelector<HTMLElement>('[data-rendered="true"]')
      const source = sheet?.querySelector<HTMLCanvasElement>('.pdf-source')
      if (!source) return
      const originalHeight = parseFloat(source.style.height)
      measured.current = { ratio: originalHeight / width, extra: Math.max(0, spread.offsetHeight - originalHeight) }
    })
    observer.observe(spread)
    return () => observer.disconnect()
  }, [visible, width])

  const { ratio, extra } = measured.current
  return <section className="page-slot" data-page-number={page.number} ref={slot}>
    {visible ? <PdfPage {...page} width={width} estimatedRatio={ratio} /> :
      <div className="page-placeholder" aria-hidden="true" style={{ width, height: width * ratio + extra }} />}
  </section>
}
