import { useState } from 'react'
export default function ImpactPdfButton({ sectionId, disabled = false }: { sectionId: string; disabled?: boolean }) {
  const [error, setError] = useState('')
  function exportPdf() {
    setError('')
    const source = document.getElementById(sectionId)
    if (!source) { setError('The report is not available to export.'); return }
    const frame = document.createElement('iframe'); frame.title = 'Impact PDF export'; frame.style.cssText = 'position:fixed;width:1200px;height:900px;left:-10000px;top:0;border:0'
    document.body.appendChild(frame)
    const target = frame.contentDocument, view = frame.contentWindow
    if (!target || !view) { frame.remove(); setError('The browser could not open the PDF export.'); return }
    const clone = source.cloneNode(true) as HTMLElement
    const sourceSelects = source.querySelectorAll('select')
    clone.querySelectorAll('select').forEach((select, index) => { [...select.options].forEach((option, optionIndex) => { option.selected = !!sourceSelects[index]?.options[optionIndex]?.selected }) })
    clone.querySelectorAll('[data-export-hide], [role="dialog"], .impact-dialog-backdrop, .impact-staff-filter').forEach((element) => element.remove())
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((style) => target.head.appendChild(style.cloneNode(true)))
    const printStyle = target.createElement('style'); printStyle.textContent = '@page{size:landscape;margin:12mm}body{background:white!important;color:#222!important;padding:0!important} .impact-section{display:block!important;margin:0!important} .impact-chart-card,.impact-kpi{break-inside:avoid;box-shadow:none!important}button{cursor:default} .impact-summary-tabs{display:none!important} .impact-summary-card{break-inside:avoid} .impact-charts{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important} .impact-wide-chart{grid-column:1/-1;break-inside:auto} .division-impact-bar{break-inside:avoid} .division-impact-charts,.impact-demographic-charts{grid-template-columns:repeat(3,minmax(0,1fr))!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}'; target.head.appendChild(printStyle)
    target.body.className = 'impact-management'; target.title = source.querySelector('h2')?.textContent || 'Impact report'; target.body.appendChild(clone)
    let finished = false
    const cleanup = () => { if (!finished) { finished = true; frame.remove() } }
    view.addEventListener('afterprint', cleanup, { once: true })
    void Promise.all([...target.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.sheet ? Promise.resolve() : new Promise<void>((resolve) => { link.onload = () => resolve(); link.onerror = () => resolve(); setTimeout(resolve, 3000) }))).then(() => { view.focus(); view.print(); setTimeout(cleanup, 60000) }).catch(() => { cleanup(); setError('PDF export could not be opened. Please try again.') })
  }
  return <span data-export-hide><button type="button" className="secondary" disabled={disabled} onClick={exportPdf}>Print to PDF</button>{error ? <span role="alert" className="error">{error}</span> : null}</span>
}
