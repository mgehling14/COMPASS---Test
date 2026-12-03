export type ImpactSlice = { label: string; value: number; color: string; detail?: string }
function describeArc(cx: number, cy: number, radius: number, start: number, end: number) {
  const point = (angle: number) => { const radians = (angle - 90) * Math.PI / 180; return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)] }
  const [x1, y1] = point(start), [x2, y2] = point(end)
  if (end - start >= 359.999) {
    const [xm, ym] = point(start + 180)
    return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 1 1 ${xm} ${ym} A ${radius} ${radius} 0 1 1 ${x1} ${y1} Z`
  }
  return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${x2} ${y2} Z`
}
export default function ImpactPie({ title, slices, total, valueLabel, onPick, totalLabel = 'total', limit = Infinity, description }: { title: string; slices: ImpactSlice[]; total: number; valueLabel: (value: number) => string; onPick: (label: string) => void; totalLabel?: string; limit?: number; description?: string }) {
  const ranked = slices.filter((slice) => slice.value > 0).sort((a, b) => b.value - a.value)
  const visible = ranked.slice(0, limit)
  if (ranked.length > limit) visible.push({ label: 'Other (view records)', value: ranked.slice(limit).reduce((sum, slice) => sum + slice.value, 0), color: '#999' })
  let angle = 0
  return <section className="impact-chart-card">
    <header><p className="eyebrow">Breakdown</p><h3 tabIndex={description ? 0 : undefined} data-tooltip={description} aria-description={description}>{title}</h3></header>
    {visible.length ? <div className="impact-chart-layout">
      <svg className="impact-pie" viewBox="0 0 200 200" role="img" aria-label={`${title} pie chart`}>
        {visible.map((slice) => {
          const start = angle, end = angle + slice.value / total * 360; angle = end
          const description = `${slice.label}: ${valueLabel(slice.value)}${slice.detail ? `, ${slice.detail}` : ''}`
          return <path key={slice.label} d={describeArc(100, 100, 94, start, end)} fill={slice.color} role="button" tabIndex={0} aria-label={`${description}. View records`} onClick={() => onPick(slice.label)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPick(slice.label) } }}><title>{description}</title></path>
        })}
        <circle cx="100" cy="100" r="49" className="impact-pie-hole" />
        <text x="100" y="96" className="impact-pie-total">{valueLabel(total)}</text><text x="100" y="116" className="impact-pie-caption">{totalLabel}</text>
      </svg>
      <div className="impact-chart-legend">{visible.map((slice) => <button key={slice.label} type="button" className="impact-legend-item" onClick={() => onPick(slice.label)}><span style={{ backgroundColor: slice.color }} /><span>{slice.label}{slice.detail ? <small className="impact-legend-detail">{slice.detail}</small> : null}</span><strong>{valueLabel(slice.value)}</strong></button>)}</div>
    </div> : <p className="hint">No records in this period.</p>}
  </section>
}
