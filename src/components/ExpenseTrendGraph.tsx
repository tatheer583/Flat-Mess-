import { useEffect, useMemo, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import { motion } from 'motion/react';
import {
  buildExpenseChartSeries,
  type ExpenseChartPoint,
  type ExpenseGraphGranularity,
  type ExpenseGraphStyle,
} from '../lib/expenseChart';
import { formatMonthLabel } from '../lib/dates';
import { formatCurrency } from '../lib/expenses';
import type { Expense } from '../lib/types';

interface ExpenseTrendGraphProps {
  expenses: Expense[];
  currency: string;
  referenceMonth: string;
  todayIso: string;
  initialGranularity?: ExpenseGraphGranularity;
  onLogExpense?: () => void;
}

const GRANULARITY_OPTIONS: { id: ExpenseGraphGranularity; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0) return 1000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let niceFactor = 1;
  if (normalized <= 1) niceFactor = 1;
  else if (normalized <= 1.5) niceFactor = 1.5;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 3) niceFactor = 3;
  else if (normalized <= 5) niceFactor = 5;
  else if (normalized <= 7.5) niceFactor = 7.5;
  else niceFactor = 10;
  return Math.ceil(niceFactor * magnitude);
}

function buildLinePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  return coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

export function ExpenseTrendGraph({
  expenses,
  currency,
  referenceMonth,
  todayIso,
  initialGranularity = 'daily',
  onLogExpense,
}: ExpenseTrendGraphProps) {
  const [granularity, setGranularity] =
    useState<ExpenseGraphGranularity>(initialGranularity);
  const [chartStyle, setChartStyle] = useState<ExpenseGraphStyle>('bar');
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const series = useMemo(
    () =>
      buildExpenseChartSeries({
        expenses,
        granularity,
        referenceMonth,
        todayIso,
      }),
    [expenses, granularity, referenceMonth, todayIso],
  );

  // Default inspected bucket: current bucket if it has spend, else peak bucket, else current bucket
  const defaultFocusKey = useMemo(() => {
    const currentWithSpend = series.points.find((p) => p.isCurrent && p.total > 0);
    if (currentWithSpend) return currentWithSpend.key;
    if (series.peakPoint && series.peakPoint.total > 0) return series.peakPoint.key;
    const currentPt = series.points.find((p) => p.isCurrent);
    return currentPt?.key ?? series.points[series.points.length - 1]?.key ?? null;
  }, [series]);

  useEffect(() => {
    setActiveKey(defaultFocusKey);
  }, [defaultFocusKey, granularity, referenceMonth]);

  const activePoint: ExpenseChartPoint | null = useMemo(() => {
    if (!activeKey) return series.points[0] ?? null;
    return (
      series.points.find((p) => p.key === activeKey) ??
      series.points[0] ??
      null
    );
  }, [series.points, activeKey]);

  const subtitle =
    granularity === 'daily'
      ? `Day-by-day spending for ${formatMonthLabel(referenceMonth)}`
      : granularity === 'weekly'
        ? `Week-by-week spending across ${series.points.length} weeks`
        : `Month-by-month spending across ${series.points.length} months`;

  // SVG Layout Geometry (memoized independently of activeKey hover state)
  const svgWidth = 760;
  const svgHeight = 236;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;
  const baselineY = padTop + plotHeight;

  const geometry = useMemo(() => {
    const yMax = computeNiceMax(series.maxPointValue);
    const yTicks = [0, 0.5, 1].map((ratio) => ({
      ratio,
      value: Math.round(yMax * ratio),
      y: baselineY - plotHeight * ratio,
    }));

    const count = Math.max(1, series.points.length);
    const slotWidth = plotWidth / count;
    const barWidth =
      granularity === 'daily'
        ? Math.max(8, Math.min(16, slotWidth * 0.62))
        : granularity === 'weekly'
          ? Math.max(22, Math.min(44, slotWidth * 0.56))
          : Math.max(28, Math.min(54, slotWidth * 0.52));

    const lineCoords = series.points.map((pt, idx) => {
      const cx = padLeft + slotWidth * idx + slotWidth / 2;
      const ratio = yMax > 0 ? Math.min(1, Math.max(0, pt.total / yMax)) : 0;
      const cy = baselineY - plotHeight * ratio;
      return { x: cx, y: cy, point: pt };
    });

    const linePath = buildLinePath(lineCoords);
    const areaPath =
      lineCoords.length > 0
        ? `${linePath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${lineCoords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : '';

    return { yTicks, slotWidth, barWidth, lineCoords, linePath, areaPath };
  }, [series, granularity, baselineY, plotHeight, plotWidth]);

  const { yTicks, slotWidth, barWidth, lineCoords, linePath, areaPath } = geometry;

  const shouldShowXLabel = (idx: number, pt: ExpenseChartPoint) => {
    if (granularity !== 'daily') return true;
    const dayNum = idx + 1;
    return (
      dayNum === 1 ||
      dayNum === series.points.length ||
      dayNum % 5 === 0 ||
      pt.isCurrent
    );
  };

  return (
    <section
      aria-label="Expense Graph"
      className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Header & Interactive Controls */}
      <div className="px-6 py-4 border-b border-[#E7DEC9] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Expense Graph
          </h2>
          <p className="text-xs text-stone-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Daily / Weekly / Monthly Switcher */}
          <div
            role="group"
            aria-label="Expense graph timeframe"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9]"
          >
            {GRANULARITY_OPTIONS.map((opt) => {
              const selected = granularity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setGranularity(opt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[#1B4D3E] text-white shadow-xs'
                      : 'text-stone-700 hover:text-stone-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Bar / Line Style Switcher */}
          <div
            role="group"
            aria-label="Expense graph style"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9]"
          >
            <button
              type="button"
              aria-pressed={chartStyle === 'bar'}
              aria-label="Bar chart"
              onClick={() => setChartStyle('bar')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartStyle === 'bar'
                  ? 'bg-[#FFFDF9] text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
              <span>Bars</span>
            </button>
            <button
              type="button"
              aria-pressed={chartStyle === 'line'}
              aria-label="Line chart"
              onClick={() => setChartStyle('line')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartStyle === 'line'
                  ? 'bg-[#FFFDF9] text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
              <span>Line</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metrics & Active Selection Readout */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-[#E7DEC9] border-b border-[#E7DEC9]">
        <div className="px-6 py-3 bg-[#F5EFE1]/75 space-y-0.5">
          <span className="text-xs text-stone-500 block">
            {granularity === 'daily'
              ? 'Month window total'
              : granularity === 'weekly'
                ? 'Weekly window total'
                : '6-month window total'}
          </span>
          <span className="text-sm font-bold font-mono tabular-nums text-stone-900 block">
            {formatCurrency(series.totalSpent, currency)}
          </span>
        </div>

        <div className="px-6 py-3 bg-[#F5EFE1]/75 space-y-0.5">
          <span className="text-xs text-stone-500 block">
            {granularity === 'daily'
              ? 'Peak spending day'
              : granularity === 'weekly'
                ? 'Peak spending week'
                : 'Peak spending month'}
          </span>
          <span className="text-sm font-bold font-mono tabular-nums text-stone-900 block truncate">
            {series.peakPoint && series.peakPoint.total > 0
              ? `${series.peakPoint.label} · ${formatCurrency(series.peakPoint.total, currency)}`
              : 'No spend yet'}
          </span>
        </div>

        <div className="px-6 py-3 bg-[#F5EFE1]/75 space-y-0.5">
          <span className="text-xs text-stone-500 block">Selected period</span>
          {activePoint ? (
            <span className="text-sm font-semibold text-stone-900 block truncate">
              <span className="font-mono tabular-nums text-[#1B4D3E]">
                {formatCurrency(activePoint.total, currency)}
              </span>{' '}
              <span className="text-xs font-normal text-stone-600">
                on {activePoint.label}
                {activePoint.entryCount > 0
                  ? ` · ${activePoint.entryCount} ${activePoint.entryCount === 1 ? 'item' : 'items'}${activePoint.topCategory ? ` (${activePoint.topCategory})` : ''}`
                  : ' · No items'}
              </span>
            </span>
          ) : (
            <span className="text-sm text-stone-500 block">—</span>
          )}
        </div>
      </div>

      {/* Chart Area */}
      <div className="p-4 sm:p-6">
        {series.totalSpent === 0 ? (
          <div className="py-10 text-center space-y-3 bg-[#F5EFE1]/50 rounded-xl border border-[#E7DEC9]">
            <p className="text-sm font-medium text-stone-900">
              No expenses logged in this {granularity} window
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Switch between Daily, Weekly, or Monthly above, or log an expense to watch your spending curve update automatically.
            </p>
            {onLogExpense ? (
              <button
                type="button"
                onClick={onLogExpense}
                className="px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] cursor-pointer"
              >
                Log Expense
              </button>
            ) : null}
          </div>
        ) : (
          <div className="w-full">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label={`${granularity} expense ${chartStyle} graph`}
            >
                {/* Horizontal gridlines & Y-axis ticks */}
                {yTicks.map((tick) => (
                  <g key={tick.ratio}>
                    <line
                      x1={padLeft}
                      y1={tick.y}
                      x2={svgWidth - padRight}
                      y2={tick.y}
                      stroke="var(--fm-chart-grid)"
                      strokeDasharray={tick.ratio === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft - 8}
                      y={tick.y + 4}
                      textAnchor="end"
                      className="fill-stone-500 text-[10px] font-mono"
                    >
                      {tick.value === 0
                        ? `${currency} 0`
                        : `${currency} ${tick.value.toLocaleString('en-US')}`}
                    </text>
                  </g>
                ))}

                {/* Line + Area mode */}
                {chartStyle === 'line' ? (
                  <g>
                    <motion.path
                      key={`area-${granularity}-${referenceMonth}`}
                      d={areaPath}
                      fill="var(--fm-chart-accent)"
                      fillOpacity={0.14}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    />
                    <motion.path
                      key={`line-${granularity}-${referenceMonth}`}
                      d={linePath}
                      fill="none"
                      stroke="var(--fm-chart-accent)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </g>
                ) : null}

                {/* Bars / Points & Interactive Columns */}
                {lineCoords.map(({ x, y, point }, idx) => {
                  const isActive = activePoint?.key === point.key;
                  const barHeight = Math.max(0, baselineY - y);
                  const displayBarHeight = point.total > 0 ? Math.max(4, barHeight) : 2;
                  const barY = baselineY - displayBarHeight;
                  const barX = x - barWidth / 2;

                  return (
                    <g
                      key={point.key}
                      tabIndex={0}
                      role="button"
                      aria-label={`${point.label}: ${formatCurrency(point.total, currency)}`}
                      onPointerEnter={() => setActiveKey(point.key)}
                      onPointerDown={() => setActiveKey(point.key)}
                      onFocus={() => setActiveKey(point.key)}
                      onClick={() => setActiveKey(point.key)}
                      className="cursor-pointer focus:outline-none"
                    >
                      {/* Full-slot hover/focus highlight column */}
                      <rect
                        x={padLeft + slotWidth * idx}
                        y={padTop}
                        width={slotWidth}
                        height={plotHeight}
                        fill={isActive ? 'var(--fm-chart-accent)' : 'transparent'}
                        fillOpacity={isActive ? 0.08 : 0}
                        rx={4}
                      />

                      {chartStyle === 'bar' ? (
                        <motion.rect
                          key={`${granularity}-${point.key}`}
                          x={barX}
                          y={barY}
                          width={barWidth}
                          height={displayBarHeight}
                          rx={Math.min(4, barWidth / 3)}
                          style={{ transformOrigin: `${x}px ${baselineY}px` }}
                          initial={{ scaleY: 0 }}
                          animate={{ scaleY: 1 }}
                          transition={{
                            duration: 0.18,
                            delay: Math.min(0.08, idx * 0.003),
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          fill={
                            point.total === 0
                              ? 'var(--fm-chart-grid)'
                              : isActive
                                ? 'var(--fm-chart-accent-strong)'
                                : point.isCurrent
                                  ? 'var(--fm-chart-accent-current)'
                                  : 'var(--fm-chart-accent)'
                          }
                          fillOpacity={point.total === 0 ? 0.85 : isActive ? 1 : 0.88}
                        />
                      ) : (
                        <circle
                          cx={x}
                          cy={y}
                          r={isActive ? 5.5 : point.total > 0 ? 4 : 2.5}
                          fill={
                            isActive
                              ? 'var(--fm-chart-accent-strong)'
                              : point.total > 0
                                ? 'var(--fm-chart-accent)'
                                : 'var(--fm-chart-grid)'
                          }
                          stroke="var(--fm-chart-dot-stroke)"
                          strokeWidth={1.75}
                        />
                      )}

                      {/* X-axis tick label */}
                      {shouldShowXLabel(idx, point) ? (
                        <text
                          x={x}
                          y={baselineY + 18}
                          textAnchor="middle"
                          className={`text-[10px] font-mono ${
                            isActive || point.isCurrent
                              ? 'fill-[#1B4D3E] font-semibold'
                              : 'fill-stone-500'
                          }`}
                        >
                          {point.shortLabel}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </svg>
          </div>
        )}
      </div>
    </section>
  );
}
