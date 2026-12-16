// Small dependency-free SVG/HTML charts. Single-series bars use one hue; status series use the
// reserved status colors with a legend and text labels (never color alone). Hover shows exact values.

export function HBarChart({ data, valueLabel = "" }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-2" role="table" aria-label="Bar chart">
      {data.map((d) => (
        <div key={d.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm" role="row" title={`${d.label}: ${d.value} ${valueLabel}`}>
          <span className="truncate text-slate-600" role="rowheader">
            {d.label}
          </span>
          <div className="h-3 rounded-full bg-slate-100">
            <div className="h-3 rounded-r-full bg-brand-600" style={{ width: `${(d.value / max) * 100}%`, minWidth: d.value ? 4 : 0 }} />
          </div>
          <span className="text-right tabular-nums text-slate-800" role="cell">
            {d.value}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Stacked daily columns: confirmed (green) / pending (amber) / failed (red). */
export function DailyTxChart({ rows }) {
  const days = [...new Set(rows.map((r) => r.day))].sort();
  if (!days.length) return <p className="py-8 text-center text-sm text-slate-500">No transactions in the last 14 days.</p>;
  const series = [
    ["CONFIRMED", "#059669", "Confirmed"],
    ["PENDING", "#d97706", "Pending"],
    ["FAILED", "#dc2626", "Failed"],
  ];
  const val = (day, s) => rows.find((r) => r.day === day && r.status === s)?.count || 0;
  const max = Math.max(1, ...days.map((d) => series.reduce((a, [s]) => a + val(d, s), 0)));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
        {series.map(([s, c, l]) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} /> {l}
          </span>
        ))}
      </div>
      <div className="flex h-40 items-end gap-1.5 border-b border-slate-200">
        {days.map((d) => {
          const total = series.reduce((a, [s]) => a + val(d, s), 0);
          return (
            <div key={d} className="group relative flex h-full max-w-12 flex-1 flex-col justify-end gap-[2px]" title={`${d}: ${series.map(([s, , l]) => `${l} ${val(d, s)}`).join(", ")}`}>
              {series.map(([s, c]) => {
                const v = val(d, s);
                return v ? <div key={s} style={{ height: `${(v / max) * 100}%`, background: c }} className="w-full first:rounded-t" /> : null;
              })}
              <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 text-xs font-medium text-slate-700 group-hover:block">{total}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1.5 text-[10px] text-slate-500">
        {days.map((d) => (
          <span key={d} className="max-w-12 flex-1 truncate text-center">
            {d.slice(5)}
          </span>
        ))}
      </div>
    </div>
  );
}
