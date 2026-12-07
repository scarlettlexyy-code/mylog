'use client';

import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { BottomNav } from '@/components/BottomNav';
import { formatDecimal, formatRupiah } from '@/lib/calculations';
import { CACHE_KEYS, readClientCache, writeClientCache } from '@/lib/clientCache';

interface DailyEntry {
  date: string;
  electricityConsumption: number;
  electricityCost: number;
  waterConsumption: number;
  waterCost: number;
  gasConsumption: number;
  gasCost: number;
  fuelLiters: number;
  fuelCost: number;
  opexAmount: number;
  energySubtotal: number;
  grandTotal: number;
}

const monthsList = [
  { value: '2026-09', label: 'September 2026' },
  { value: '2026-10', label: 'Oktober 2026' },
  { value: '2026-11', label: 'November 2026' },
  { value: '2026-12', label: 'Desember 2026' },
  { value: '2027-01', label: 'Januari 2027' },
  { value: '2027-02', label: 'Februari 2027' },
  { value: '2027-03', label: 'Maret 2027' },
];

function getCurrentMonthWita() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' })
      .format(new Date())
      .substring(0, 7);
  } catch {
    return new Date().toISOString().substring(0, 7);
  }
}

function formatShortDate(dateStr: string) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

function getDayNumber(dateStr: string) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  return parts.length === 3 ? String(parseInt(parts[2], 10)) : dateStr;
}

/**
 * Compute simple linear regression y = slope * x + intercept
 */
function computeLinearTrend(values: number[]) {
  const n = values.length;
  if (n < 2) {
    const v = values[0] ?? 0;
    return { startY: v, endY: v, slope: 0, direction: 'Stabil' as const };
  }
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  const startY = intercept;
  const endY = slope * (n - 1) + intercept;

  const avg = sumY / n || 1;
  const relSlope = ((endY - startY) / Math.max(avg, 1)) * 100;
  const direction =
    relSlope > 3 ? ('Naik' as const) : relSlope < -3 ? ('Turun' as const) : ('Stabil' as const);

  return { startY, endY, slope, direction };
}

interface TrendlineCardProps {
  id: string;
  title: string;
  categoryName: string;
  subtitle: string;
  unit: string;
  isCurrency?: boolean;
  strokeColor: string;
  brightTipColor: string;
  fillColor: string;
  badgeBg: string;
  cardBgClass: string;
  data: { date: string; value: number; cost?: number }[];
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}

const TrendlineCard: React.FC<TrendlineCardProps> = ({
  id,
  title,
  categoryName,
  subtitle,
  unit,
  isCurrency = false,
  strokeColor,
  brightTipColor,
  fillColor,
  badgeBg,
  cardBgClass,
  data,
  selectedDate,
  onSelectDate,
}) => {
  const values = data.map((d) => d.value);
  const total = values.reduce((a, b) => a + b, 0);
  const nonZeroValues = values.filter((v) => v > 0);
  const avg = nonZeroValues.length > 0 ? total / nonZeroValues.length : 0;
  const maxVal = values.length > 0 ? Math.max(...values) : 0;
  const minVal = values.length > 0 ? Math.min(...values) : 0;

  const trend = useMemo(() => computeLinearTrend(values), [values]);

  // Identify highest peak date and top spike dates (up to top 3)
  const { peakPoint, topSpikePoints } = useMemo(() => {
    const valid = data.filter((d) => d.value > 0);
    if (valid.length === 0) {
      return {
        peakPoint: null as (typeof data)[0] | null,
        topSpikePoints: [] as typeof data,
      };
    }

    const sortedDesc = [...valid].sort((a, b) => b.value - a.value);
    const peak = sortedDesc[0];

    // Pick top 3 highest days (or those >= 110% of avg, capped at 3) sorted chronologically
    const threshold = avg * 1.1;
    let spikes = sortedDesc.filter((d, idx) => idx === 0 || d.value >= threshold).slice(0, 3);
    if (spikes.length === 1 && sortedDesc.length > 1) {
      spikes = sortedDesc.slice(0, Math.min(3, sortedDesc.length));
    }
    spikes.sort((a, b) => a.date.localeCompare(b.date));

    return {
      peakPoint: peak,
      topSpikePoints: spikes,
    };
  }, [data, avg]);

  const activePoint = useMemo(() => {
    if (!data.length) return null;
    if (selectedDate) {
      const found = data.find((d) => d.date === selectedDate);
      if (found) return found;
    }
    return peakPoint || data[data.length - 1];
  }, [data, selectedDate, peakPoint]);

  // SVG coordinate system
  const width = 340;
  const height = 136;
  const padX = 12;
  const padY = 18;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;

  const domainMax = Math.max(maxVal, trend.startY, trend.endY, 1);
  const domainMin = Math.min(0, minVal, trend.startY, trend.endY);
  const span = Math.max(domainMax - domainMin, 1);

  const getX = (idx: number) =>
    data.length <= 1 ? padX + chartW / 2 : padX + (idx / (data.length - 1)) * chartW;
  const getY = (val: number) => padY + chartH - ((val - domainMin) / span) * chartH;

  const points = data.map((d, i) => ({
    x: getX(i),
    y: getY(d.value),
    isSpike: d.value > 0 && (d.value >= avg * 1.15 || d.date === peakPoint?.date),
    isPeak: peakPoint?.date === d.date && d.value > 0,
    ...d,
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padY + chartH).toFixed(
          1
        )} L ${points[0].x.toFixed(1)} ${(padY + chartH).toFixed(1)} Z`
      : '';

  const trendX1 = getX(0);
  const trendY1 = getY(Math.max(0, trend.startY));
  const trendX2 = getX(Math.max(0, data.length - 1));
  const trendY2 = getY(Math.max(0, trend.endY));

  const formatVal = (v: number) =>
    isCurrency ? formatRupiah(v) : `${formatDecimal(v)} ${unit}`;

  const trendBadgeStyle =
    trend.direction === 'Naik'
      ? 'bg-rose-100/80 text-rose-700 border-rose-200'
      : trend.direction === 'Turun'
      ? 'bg-emerald-100/80 text-emerald-700 border-emerald-200'
      : 'bg-white/70 text-gray-600 border-gray-200';

  // Build X-axis labels: include start, peak (in RED), and end without overlap
  const xAxisItems = useMemo(() => {
    if (points.length === 0) return [];
    const indices = new Set<number>([0, points.length - 1]);
    const peakIdx = points.findIndex((p) => p.isPeak);
    if (peakIdx >= 0) indices.add(peakIdx);
    if (points.length > 4 && peakIdx < 0) {
      indices.add(Math.floor(points.length / 2));
    }
    return Array.from(indices)
      .sort((a, b) => a - b)
      .map((idx) => points[idx]);
  }, [points]);

  // Remark text
  const remarkText = useMemo(() => {
    if (!peakPoint || topSpikePoints.length === 0) {
      return `Belum ada data lonjakan pemakaian ${categoryName} pada periode ini.`;
    }
    const dateNums = topSpikePoints.map((p) => getDayNumber(p.date)).join(', ');
    return `Kenaikan ${categoryName} tertinggi ada di tanggal ${dateNums}`;
  }, [peakPoint, topSpikePoints, categoryName]);

  const peakPointCoord = points.find((p) => p.isPeak);
  const lastPoint = points[points.length - 1];
  const hasEndSpike =
    lastPoint && lastPoint.value > 0 && (lastPoint.isSpike || lastPoint.isPeak);

  return (
    <div className={`${cardBgClass} backdrop-blur-md rounded-2xl p-4 shadow-sm border text-gray-900`}>
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${badgeBg}`} />
            <h3 className="text-sm font-black text-gray-900">{title}</h3>
          </div>
          <p className="text-[11px] text-gray-500 font-medium mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border shrink-0 ${trendBadgeStyle}`}
        >
          {trend.direction === 'Naik'
            ? '↗ Tren Naik'
            : trend.direction === 'Turun'
            ? '↘ Tren Turun'
            : '→ Stabil'}
        </span>
      </div>

      {/* Active Point / Peak Callout */}
      {activePoint ? (
        <div className="flex items-center justify-between bg-white/65 backdrop-blur-sm rounded-xl px-3 py-2 mb-2.5 border border-white/80 shadow-xs">
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                peakPoint?.date === activePoint.date && activePoint.value > 0
                  ? 'bg-rose-600 text-white'
                  : 'bg-gray-100 text-gray-700'
              }`}
            >
              {formatShortDate(activePoint.date)}
              {peakPoint?.date === activePoint.date && activePoint.value > 0 ? ' • TERTINGGI' : ''}
            </span>
            <div className="text-sm font-black text-gray-900">{formatVal(activePoint.value)}</div>
          </div>
          {!isCurrency && activePoint.cost != null && (
            <div className="text-right">
              <div className="text-xs font-black text-blue-700">
                {formatRupiah(activePoint.cost)}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-gray-400 py-6 text-center">
          Belum ada data harian pada periode ini.
        </div>
      )}

      {/* SVG Trendline Chart (NO DOTS/CIRCLES — pure crisp line + bright tip on spikes) */}
      {points.length > 0 && (
        <div className="w-full bg-white/55 backdrop-blur-sm rounded-xl p-2 border border-white/80">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-36 select-none overflow-visible"
            role="img"
            aria-label={`Trendline ${title}`}
          >
            <defs>
              <linearGradient id={`area-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
              </linearGradient>
              <filter id={`glow-${id}`} x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle horizontal grid lines */}
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const gy = padY + chartH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={padX}
                  y1={gy}
                  x2={width - padX}
                  y2={gy}
                  stroke="rgba(148, 163, 184, 0.25)"
                  strokeWidth="1"
                />
              );
            })}

            {/* Area fill */}
            <path d={areaPath} fill={`url(#area-${id})`} />

            {/* Linear Regression Trendline (dashed) */}
            {points.length >= 2 && (
              <line
                x1={trendX1}
                y1={trendY1}
                x2={trendX2}
                y2={trendY2}
                stroke="rgba(100, 116, 139, 0.55)"
                strokeWidth="1.25"
                strokeDasharray="4 4"
              />
            )}

            {/* Red Vertical Marker at Highest Peak Date */}
            {peakPointCoord && (
              <line
                x1={peakPointCoord.x}
                y1={padY - 4}
                x2={peakPointCoord.x}
                y2={padY + chartH}
                stroke="#e11d48"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                opacity="0.85"
              />
            )}

            {/* Selected Date Hairline */}
            {activePoint && (
              <line
                x1={getX(points.findIndex((p) => p.date === activePoint.date))}
                y1={padY}
                x2={getX(points.findIndex((p) => p.date === activePoint.date))}
                y2={padY + chartH}
                stroke="rgba(51, 65, 85, 0.3)"
                strokeWidth="1"
              />
            )}

            {/* Main Daily Polyline (NO DOTS) */}
            {points.length >= 2 && (
              <path
                d={linePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Bright Glowing Tip on Spike Segments & Line End (NO CIRCLES) */}
            {points.length >= 2 &&
              points.map((p, idx) => {
                if (idx === 0) return null;
                const prev = points[idx - 1];
                if (p.isSpike && p.value > prev.value) {
                  const tipStartX = prev.x + (p.x - prev.x) * 0.55;
                  const tipStartY = prev.y + (p.y - prev.y) * 0.55;
                  return (
                    <line
                      key={`spike-tip-${p.date}`}
                      x1={tipStartX}
                      y1={tipStartY}
                      x2={p.x}
                      y2={p.y}
                      stroke={brightTipColor}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      filter={`url(#glow-${id})`}
                    />
                  );
                }
                return null;
              })}

            {/* If the very end of the line is a surge, brighten the final tip */}
            {hasEndSpike && points.length >= 2 && (
              <line
                x1={points[points.length - 2].x + (lastPoint.x - points[points.length - 2].x) * 0.5}
                y1={points[points.length - 2].y + (lastPoint.y - points[points.length - 2].y) * 0.5}
                x2={lastPoint.x}
                y2={lastPoint.y}
                stroke={brightTipColor}
                strokeWidth="3.8"
                strokeLinecap="round"
                filter={`url(#glow-${id})`}
              />
            )}

            {/* Invisible Tap/Click Columns for Date Inspection (No visible dots) */}
            {points.map((p) => {
              const sliceW = points.length > 1 ? chartW / (points.length - 1) : chartW;
              return (
                <rect
                  key={`hit-${p.date}`}
                  x={p.x - sliceW / 2}
                  y={0}
                  width={Math.max(sliceW, 12)}
                  height={height}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => onSelectDate(p.date)}
                />
              );
            })}
          </svg>

          {/* X-axis Date Strip with Highest Usage Date in RED */}
          <div className="flex items-center justify-between text-[10px] font-semibold px-1 mt-1.5 gap-1">
            {xAxisItems.map((pt) => {
              const isPeak = pt.isPeak;
              return (
                <button
                  key={`xlabel-${pt.date}`}
                  type="button"
                  onClick={() => onSelectDate(pt.date)}
                  className={`px-1.5 py-0.5 rounded transition ${
                    isPeak
                      ? 'bg-rose-600 text-white font-black shadow-sm'
                      : 'text-gray-500 hover:text-gray-900'
                  }`}
                >
                  {formatShortDate(pt.date)}
                  {isPeak ? ' ★' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Metrics */}
      {points.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-gray-200/60 text-center">
          <div>
            <div className="text-[10px] font-medium text-gray-500">Rata-rata/Hari</div>
            <div className="text-[11px] font-black text-gray-900 mt-0.5 truncate">
              {isCurrency ? formatRupiah(avg) : `${formatDecimal(avg)} ${unit}`}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-rose-600">Tertinggi</div>
            <div className="text-[11px] font-black text-rose-600 mt-0.5 truncate">
              {isCurrency ? formatRupiah(maxVal) : `${formatDecimal(maxVal)} ${unit}`}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-gray-500">Total Periode</div>
            <div className="text-[11px] font-black text-blue-700 mt-0.5 truncate">
              {isCurrency ? formatRupiah(total) : `${formatDecimal(total)} ${unit}`}
            </div>
          </div>
        </div>
      )}

      {/* REMARK SECTION directly below each daily dashboard card */}
      <div className="mt-3 rounded-xl bg-rose-50/85 border border-rose-200 px-3 py-2.5 flex items-start gap-2">
        <span className="text-rose-500 text-xs font-black mt-0.5 shrink-0">📌</span>
        <div className="text-[11px] leading-relaxed text-gray-700">
          <span className="font-black text-rose-700 uppercase tracking-wide mr-1">Remark:</span>
          <span className="font-semibold text-gray-800">{remarkText}</span>
          {peakPoint && (
            <span className="block text-[10px] text-rose-700 font-semibold mt-0.5">
              Puncak tertinggi:{' '}
              <span className="inline-block bg-rose-600 text-white font-black px-1.5 py-0.2 rounded">
                Tgl {getDayNumber(peakPoint.date)} ({formatShortDate(peakPoint.date)})
              </span>{' '}
              — {formatVal(peakPoint.value)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default function DailyDashboardPage() {
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthWita());
  const [range, setRange] = useState<'7d' | '14d' | 'month'>('month');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'electricity' | 'water' | 'gas' | 'fuel' | 'opex'
  >('all');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const cacheKey = `${CACHE_KEYS.DAILY_PREFIX}${selectedMonth}`;

  useLayoutEffect(() => {
    const cached = readClientCache<any>(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    let active = true;
    const hasCache = !!readClientCache(cacheKey);
    if (!hasCache) setLoading(true);
    setIsSyncing(true);

    fetch(`/api/dashboard?date=${selectedMonth}-28`)
      .then((r) => r.json())
      .then((j) => {
        if (!active) return;
        setData(j);
        setLoading(false);
        writeClientCache(cacheKey, j);
      })
      .catch((err) => {
        console.error('Error fetching daily dashboard:', err);
        if (active) setLoading(false);
      })
      .finally(() => {
        if (active) setIsSyncing(false);
      });

    return () => {
      active = false;
    };
  }, [selectedMonth, cacheKey]);

  const series: DailyEntry[] = useMemo(() => {
    const raw: DailyEntry[] = Array.isArray(data?.monthDailySeries)
      ? data.monthDailySeries
      : Array.isArray(data?.recentDailyExpenses)
      ? [...data.recentDailyExpenses].reverse()
      : [];

    if (range === '7d') return raw.slice(-7);
    if (range === '14d') return raw.slice(-14);
    return raw;
  }, [data, range]);

  const periodStats = useMemo(() => {
    if (series.length === 0) {
      return {
        days: 0,
        avgDailyCost: 0,
        peakDay: null as DailyEntry | null,
        latestDay: null as DailyEntry | null,
      };
    }
    const totalCost = series.reduce((s, d) => s + (d.grandTotal || 0), 0);
    const peakDay = series.reduce(
      (best, cur) => (cur.grandTotal > best.grandTotal ? cur : best),
      series[0]
    );
    return {
      days: series.length,
      avgDailyCost: totalCost / series.length,
      peakDay,
      latestDay: series[series.length - 1],
    };
  }, [series]);

  return (
    <div className="min-h-screen pb-28 bg-gray-50">
      <Header
        badge="Dashboard Harian"
        badgeColor="bg-indigo-100 text-indigo-700"
        title="Tren Pemakaian Harian"
        subtitle="Grafik trendline konsumsi & biaya harian — tanggal tertinggi ditandai merah."
        rightElement={
          <Link
            href="/"
            className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-1.5 rounded-xl border border-blue-100 hover:bg-blue-100 transition shrink-0"
          >
            ← Bulanan
          </Link>
        }
      />

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {/* Controls: Month Selector + Range Switcher */}
        <div className="bg-white/85 backdrop-blur-md rounded-2xl p-3 shadow-sm border border-gray-100 flex items-center justify-between gap-2">
          <select
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setSelectedDate(null);
            }}
            className="text-xs font-bold text-gray-900 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500"
          >
            {monthsList.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
            {(
              [
                { id: '7d', label: '7H' },
                { id: '14d', label: '14H' },
                { id: 'month', label: 'Bulan' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  range === r.id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hero Summary Card (Bright Translucent Gradient) */}
        <div className="bg-gradient-to-br from-sky-100/75 via-indigo-50/70 to-amber-100/70 backdrop-blur-md rounded-2xl p-4 text-gray-900 shadow-sm border border-indigo-200/70">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              Rata-rata Beban Harian ({periodStats.days} Hari)
            </span>
            {isSyncing && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-white/70 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                Sync...
              </span>
            )}
          </div>

          <div className="text-2xl font-black tracking-tight text-gray-900">
            {formatRupiah(periodStats.avgDailyCost)}
            <span className="text-xs font-semibold text-gray-500 ml-1">/ hari</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-indigo-200/50 text-xs">
            <div className="bg-rose-50/80 border border-rose-200 rounded-xl p-2.5">
              <div className="text-[10px] text-rose-700 font-semibold">Puncak Tertinggi</div>
              <div className="font-black text-rose-700 mt-0.5">
                {periodStats.peakDay ? formatRupiah(periodStats.peakDay.grandTotal) : '—'}
              </div>
              <div className="text-[10px] font-black text-white bg-rose-600 inline-block px-1.5 py-0.5 rounded mt-1">
                {periodStats.peakDay ? formatShortDate(periodStats.peakDay.date) : '—'}
              </div>
            </div>
            <div className="bg-white/70 border border-white/80 rounded-xl p-2.5">
              <div className="text-[10px] text-gray-500 font-semibold">Catatan Terakhir</div>
              <div className="font-black text-emerald-700 mt-0.5">
                {periodStats.latestDay ? formatRupiah(periodStats.latestDay.grandTotal) : '—'}
              </div>
              <div className="text-[10px] text-gray-500 mt-1">
                {periodStats.latestDay ? formatShortDate(periodStats.latestDay.date) : ''}
              </div>
            </div>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'electricity', label: 'Listrik' },
              { id: 'water', label: 'Air' },
              { id: 'gas', label: 'Gas' },
              { id: 'fuel', label: 'Fuel / Solar' },
              { id: 'opex', label: 'Operasional' },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition border ${
                categoryFilter === cat.id
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {loading && series.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-gray-100 shadow-sm">
            <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-xs font-semibold text-gray-500">Memuat grafik trendline harian...</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* 1. Total Biaya Harian */}
            {categoryFilter === 'all' && (
              <TrendlineCard
                id="total"
                title="Total Beban Harian (Gabungan)"
                categoryName="beban harian"
                subtitle="Akumulasi biaya listrik, air, gas, fuel & operasional per hari"
                unit="Rp"
                isCurrency={true}
                strokeColor="#2563eb"
                brightTipColor="#facc15"
                fillColor="#3b82f6"
                badgeBg="bg-blue-600"
                cardBgClass="bg-gradient-to-br from-blue-100/60 via-white/80 to-indigo-100/60 border-blue-200/70"
                data={series.map((d) => ({ date: d.date, value: d.grandTotal }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 2. Listrik */}
            {(categoryFilter === 'all' || categoryFilter === 'electricity') && (
              <TrendlineCard
                id="elec"
                title="Konsumsi Listrik Harian"
                categoryName="listrik"
                subtitle="Pemakaian kWh per hari & garis tren linear (dashed)"
                unit="kWh"
                strokeColor="#d97706"
                brightTipColor="#fbbf24"
                fillColor="#f59e0b"
                badgeBg="bg-amber-500"
                cardBgClass="bg-gradient-to-br from-amber-100/65 via-white/80 to-yellow-100/60 border-amber-200/70"
                data={series.map((d) => ({
                  date: d.date,
                  value: d.electricityConsumption,
                  cost: d.electricityCost,
                }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 3. Air */}
            {(categoryFilter === 'all' || categoryFilter === 'water') && (
              <TrendlineCard
                id="water"
                title="Konsumsi Air Harian"
                categoryName="air"
                subtitle="Pemakaian m³ per hari & garis tren linear (dashed)"
                unit="m³"
                strokeColor="#0284c7"
                brightTipColor="#22d3ee"
                fillColor="#0ea5e9"
                badgeBg="bg-sky-500"
                cardBgClass="bg-gradient-to-br from-sky-100/65 via-white/80 to-cyan-100/60 border-sky-200/70"
                data={series.map((d) => ({
                  date: d.date,
                  value: d.waterConsumption,
                  cost: d.waterCost,
                }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 4. Gas */}
            {(categoryFilter === 'all' || categoryFilter === 'gas') && (
              <TrendlineCard
                id="gas"
                title="Konsumsi Gas Harian"
                categoryName="gas"
                subtitle="Pemakaian m³ per hari & garis tren linear (dashed)"
                unit="m³"
                strokeColor="#4f46e5"
                brightTipColor="#a78bfa"
                fillColor="#6366f1"
                badgeBg="bg-indigo-500"
                cardBgClass="bg-gradient-to-br from-indigo-100/65 via-white/80 to-violet-100/60 border-indigo-200/70"
                data={series.map((d) => ({
                  date: d.date,
                  value: d.gasConsumption,
                  cost: d.gasCost,
                }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 5. Fuel / Solar */}
            {(categoryFilter === 'all' || categoryFilter === 'fuel') && (
              <TrendlineCard
                id="fuel"
                title="Konsumsi Fuel / Solar Harian"
                categoryName="solar genset"
                subtitle="Pemakaian solar genset (Liter/hari)"
                unit="Liter"
                strokeColor="#ea580c"
                brightTipColor="#fb923c"
                fillColor="#f97316"
                badgeBg="bg-orange-500"
                cardBgClass="bg-gradient-to-br from-orange-100/65 via-white/80 to-amber-100/60 border-orange-200/70"
                data={series.map((d) => ({
                  date: d.date,
                  value: d.fuelLiters,
                  cost: d.fuelCost,
                }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 6. Operasional / Kasir */}
            {(categoryFilter === 'all' || categoryFilter === 'opex') && (
              <TrendlineCard
                id="opex"
                title="Beban Operasional Harian (Kasir)"
                categoryName="operasional kasir"
                subtitle="Pengeluaran kasir operasional harian (Rp)"
                unit="Rp"
                isCurrency={true}
                strokeColor="#059669"
                brightTipColor="#34d399"
                fillColor="#10b981"
                badgeBg="bg-emerald-500"
                cardBgClass="bg-gradient-to-br from-emerald-100/65 via-white/80 to-teal-100/60 border-emerald-200/70"
                data={series.map((d) => ({
                  date: d.date,
                  value: d.opexAmount,
                }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
}
