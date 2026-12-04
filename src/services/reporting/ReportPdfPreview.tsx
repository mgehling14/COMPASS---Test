import ReportActionIcon from './ReportActionIcon'
import { useEffect, useRef, useState } from 'react'
import { getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist'
// Register the bundled renderer locally. The hosted app cannot rely on a public worker URL.
import 'pdfjs-dist/build/pdf.worker.min.mjs'
import './ReportPdfPreview.css'

type PreviewProps = { blob: Blob | null; filename: string; error: string; onClose: () => void }

function pdfPageImage(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(image => {
    if (image) resolve(image)
    else reject(new Error('The print page could not be prepared.'))
  }, 'image/png'))
}

async function printPages(pdf: PDFDocumentProxy, filename: string, signal: AbortSignal, progress: (page: number) => void) {
  const frame = document.createElement('iframe')
  frame.className = 'report-pdf-print-frame'
  frame.title = 'Printable report'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  document.body.append(frame)
  const urls: string[] = []
  const dispose = () => {
    frame.remove()
    urls.forEach(url => URL.revokeObjectURL(url))
    urls.length = 0
  }
  signal.addEventListener('abort', dispose, { once: true })
  try {
    const sheet = frame.contentDocument
    const printWindow = frame.contentWindow
    if (!sheet || !printWindow) throw new Error('Printing is unavailable in this browser.')
    sheet.title = filename.replace(/\.pdf$/i, '')
    const style = sheet.createElement('style')
    style.textContent = '* { box-sizing: border-box } html, body { margin: 0; padding: 0 } img { display: block; max-width: 100%; break-inside: avoid } section { break-after: page } section:last-child { break-after: auto }'
    sheet.head.append(style)
    const sizes = new Map<string, string>()
    for (let index = 1; index <= pdf.numPages; index++) {
      signal.throwIfAborted()
      progress(index)
      const page = await pdf.getPage(index)
      signal.throwIfAborted()
      const paper = page.getViewport({ scale: 1 })
      const size = paper.width + 'pt ' + paper.height + 'pt'
      let pageName = sizes.get(size)
      if (!pageName) {
        pageName = 'report-sheet-' + sizes.size
        sizes.set(size, pageName)
        style.append(sheet.createTextNode('@page ' + pageName + ' { size: ' + size + '; margin: 0 }'))
      }
      const canvas = document.createElement('canvas')
      const view = page.getViewport({ scale: 2 })
      canvas.width = Math.ceil(view.width)
      canvas.height = Math.ceil(view.height)
      const drawing = page.render({ canvas, viewport: view, intent: 'print', background: '#ffffff' })
      const cancel = () => drawing.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      let imageBlob: Blob
      try {
        await drawing.promise
        imageBlob = await pdfPageImage(canvas)
      } finally {
        signal.removeEventListener('abort', cancel)
        canvas.width = canvas.height = 0
      }
      signal.throwIfAborted()
      const url = URL.createObjectURL(imageBlob)
      urls.push(url)
      const image = sheet.createElement('img')
      image.alt = 'Page ' + index
      image.style.width = paper.width + 'pt'
      image.src = url
      const section = sheet.createElement('section')
      section.style.page = pageName
      section.append(image)
      sheet.body.append(section)
      await image.decode()
    }
    signal.throwIfAborted()
    printWindow.addEventListener('afterprint', dispose, { once: true })
    printWindow.focus()
    printWindow.print()
  } catch (failure) {
    dispose()
    throw failure
  }
}

export default function ReportPdfPreview({ blob, filename, error, onClose }: PreviewProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pageContainer = useRef<HTMLDivElement>(null)
  const printJob = useRef<AbortController | null>(null)
  const [sections, setSections] = useState<{ title: string; page: number }[]>([])
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [url, setUrl] = useState('')
  const [page, setPage] = useState(1)
  const [fitWidth, setFitWidth] = useState(false)
  const [text, setText] = useState('')
  const [ready, setReady] = useState(false)
  const [viewerError, setViewerError] = useState('')
  const [printError, setPrintError] = useState('')
  const [printPage, setPrintPage] = useState(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); printJob.current?.abort() }
  }, [])
  useEffect(() => {
    if (!blob) return
    const href = URL.createObjectURL(blob)
    setUrl(href)
    return () => URL.revokeObjectURL(href)
  }, [blob])
  useEffect(() => {
    let active = true
    let task: PDFDocumentLoadingTask | undefined
    setPdf(null)
    setSections([])
    setViewerError('')
    setPage(1)
    if (blob) void blob.arrayBuffer().then(bytes => {
      if (!active) return
      task = getDocument({ data: bytes, useSystemFonts: true, useWasm: false, useWorkerFetch: false, verbosity: 0 })
      return task.promise.then(async doc => {
        if (active) setPdf(doc)
        const outline = await doc.getOutline()
        const entries: { title: string; page: number }[] = []
        for (const item of outline || []) {
          const destination = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
          if (destination?.[0]) {
            const number = typeof destination[0] === 'number' ? destination[0] : await doc.getPageIndex(destination[0])
            entries.push({ title: item.title, page: number + 1 })
          }
        }
        if (active) setSections(entries)
      })
    }).catch(() => { if (active) setViewerError('The preview could not be displayed. You can retry or download the PDF.') })
    return () => { active = false; printJob.current?.abort(); if (task) void task.destroy() }
  }, [blob, attempt])
  useEffect(() => {
    const container = pageContainer.current
    if (!pdf || !container) return
    let active = true
    let cancel: (() => void) | undefined
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    setReady(false)
    setText('')
    setViewerError('')
    void pdf.getPage(page).then(async sheet => {
      if (!active) return
      const viewport = sheet.getViewport({ scale: 1.75 })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const drawing = sheet.render({ canvas, viewport, background: '#fff' })
      cancel = () => drawing.cancel()
      await drawing.promise
      if (!active) return
      container.replaceChildren(canvas)
      container.parentElement?.scrollTo(0, 0)
      setReady(true)
      const content = await sheet.getTextContent()
      if (active) setText(content.items.map(item => 'str' in item ? item.str : '').join(' '))
    }).catch(() => { if (active) setViewerError('This page could not be displayed. Retry the preview or download the PDF.') })
    return () => { active = false; cancel?.(); canvas.remove() }
  }, [pdf, page])
  async function print() {
    if (!pdf || printPage) return
    printJob.current?.abort()
    const job = new AbortController()
    printJob.current = job
    setPrintPage(1)
    setPrintError('')
    try {
      await printPages(pdf, filename, job.signal, setPrintPage)
    } catch {
      if (!job.signal.aborted) setPrintError('The print dialog could not open. Try again or print from the downloaded PDF.')
    } finally {
      if (!job.signal.aborted) setPrintPage(0)
    }
  }
  const problem = error || viewerError
  return <dialog className="report-pdf-preview" ref={dialog} onCancel={onClose} aria-labelledby="report-pdf-title">
    <header className="report-pdf-toolbar"><h2 id="report-pdf-title">Print preview</h2><div className="report-pdf-actions">
      {url && <a className="report-action report-action-link" href={url} download={filename}><ReportActionIcon name="download" /><span>Download PDF</span></a>}
      <button type="button" className="report-action report-action-outline" disabled={!pdf || !!printPage} onClick={print}><ReportActionIcon name="print" /><span>Print PDF</span></button>
      <button type="button" className="report-close" aria-label="Close" title="Close preview" onClick={onClose} autoFocus><ReportActionIcon name="close" /></button>
    </div></header>
    {pdf && <nav className="report-pdf-pager" aria-label="PDF pages">
      {!!sections.length && <label>Section <select aria-label="Jump to report section" value="" onChange={event => { if (event.target.value) setPage(Number(event.target.value)) }}><option value="">Jump to a section</option>{sections.map((section, index) => <option key={index} value={section.page}>{section.title}</option>)}</select></label>}
      <button type="button" className="report-page-button" aria-label="Previous page" title="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ReportActionIcon name="back" /></button>
      <span aria-live="polite">Page {page} of {pdf.numPages}</span>
      <button type="button" className="report-page-button" aria-label="Next page" title="Next page" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}><ReportActionIcon name="next" /></button>
      <button type="button" className="report-action report-action-link" onClick={() => setFitWidth(value => !value)}><ReportActionIcon name="fit" /><span>{fitWidth ? 'Fit page' : 'Fit width'}</span></button>
    </nav>}
    {printPage > 0 && pdf && <div className="report-pdf-progress" role="status"><span>Preparing page {printPage} of {pdf.numPages} for printing</span><progress value={printPage} max={pdf.numPages} />
      <button type="button" className="report-action report-action-link" onClick={() => { printJob.current?.abort(); setPrintPage(0) }}>Cancel</button></div>}
    {printError && <p className="report-pdf-message" role="alert">{printError}</p>}
    {problem && <div className="report-pdf-message" role="alert">{problem} {blob && viewerError && <button type="button" className="report-action report-action-link" onClick={() => setAttempt(value => value + 1)}>Retry preview</button>}</div>}
    <div className={'report-pdf-stage' + (fitWidth ? ' report-pdf-fit-width' : '')} aria-busy={!ready && !problem}>
      {!ready && !problem && <progress aria-label="Preparing PDF preview" />}
      <div className="report-pdf-paper" ref={pageContainer} />
      <p className="report-pdf-readable">{text}</p>
    </div>
  </dialog>
}
