// EFIKO — tiny dependency-free SVG bar chart (brand green). Low-data friendly: no chart library,
// pure SVG. Expects data = [{ label, net }, …] oldest→newest. `format` renders the value label.
export default function MiniBarChart({ data = [], format = (n) => String(n), title }) {
  if (!data.length) return null;
  const W = 560, H = 160, padX = 28, padT = 18, padB = 26;
  const max = Math.max(1, ...data.map((d) => d.net));
  const n = data.length;
  const bw = (W - padX * 2) / n;
  const barW = Math.min(44, bw * 0.62);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const total = data.reduce((s, d) => s + d.net, 0);
  return (
    <div className="cs-chart">
      {title && <div className="cs-chart-top"><span>{title}</span><span className="cs-chart-total">{format(total)} total</span></div>}
      <svg viewBox={`0 0 ${W} ${H}`} className="cs-chart-svg" role="img" aria-label={title || 'Revenue trend'}>
        <line x1={padX} y1={H - padB} x2={W - padX} y2={H - padB} className="cs-chart-axis" />
        {data.map((d, i) => {
          const cx = padX + bw * i + bw / 2;
          const top = y(d.net);
          return (
            <g key={i}>
              {d.net > 0 && <rect x={cx - barW / 2} y={top} width={barW} height={H - padB - top} rx="4" className="cs-chart-bar" />}
              {d.net > 0 && <text x={cx} y={top - 5} textAnchor="middle" className="cs-chart-val">{format(d.net)}</text>}
              <text x={cx} y={H - padB + 15} textAnchor="middle" className="cs-chart-lbl">{d.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
