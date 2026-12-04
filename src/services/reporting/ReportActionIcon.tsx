type Action = 'back' | 'next' | 'download' | 'print' | 'close' | 'columns' | 'run' | 'file' | 'fit'
const paths: Record<Action, string> = {
  back: 'm14 6-6 6 6 6', next: 'm10 6 6 6-6 6',
  download: 'M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4',
  print: 'M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7zM17 11h.01',
  close: 'm6 6 12 12M6 18 18 6', columns: 'M3 4h18v16H3zM9 4v16M15 4v16',
  run: 'm8 4 12 8-12 8z', file: 'M14 3H5v18h14V8zm0 0v5h5M8 12h8M8 16h8',
  fit: 'M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6',
}
export default function ReportActionIcon({ name }: { name: Action }) {
  return <svg className="report-action-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]} /></svg>
}
