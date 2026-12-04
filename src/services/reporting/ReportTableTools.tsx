import { useEffect, useRef, useState } from 'react'
import { fitReportWidths, resetReportWidths } from './reportTableWidths'

export default function ReportTableTools() {
  const ref = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  function table() { return ref.current?.parentElement?.querySelector('table') || null }
  useEffect(() => {
    const element = table(), container = element?.parentElement
    if (!element || !container) return
    const update = () => setOverflow(container.scrollWidth > container.clientWidth + 1)
    const observer = new ResizeObserver(update)
    observer.observe(element)
    observer.observe(container)
    update()
    return () => observer.disconnect()
  })
  return <div className="report-table-tools" ref={ref}>
    <button type="button" className="secondary" onClick={() => { const target = table(); if (target) fitReportWidths(target) }}>Fit columns</button>
    <button type="button" className="secondary" onClick={() => { const target = table(); if (target) resetReportWidths(target) }}>Reset widths</button>
    {overflow && <span className="hint">Scroll horizontally to see more columns</span>}
  </div>
}
