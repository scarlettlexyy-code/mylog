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

/**
 * Compute simple linear regression y = slope * x + intercept
 * for rendering an analytical trendline over daily points.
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
  title: string;
  subtitle: string;
  unit: string;
  isCurrency?: boolean;
  strokeColor: string;
  fillColor: string;
  badgeBg: string;
  data: { date: string; value: number; cost?: number }[];
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}

const TrendlineCard: React.FC<TrendlineCardProps> = ({
  title,
  subtitle,
  unit,
  isCurrency = false,
  strokeColor,
  fillColor,
  badgeBg,
  data,
  selectedDate,
  onSelectDate,
}) => {
  const values = data.map((d) => d.value);
  const total = values.reduce((a, b) => a + b, 0);
  const avg = values.length > 0 ? total / values.length : 0;
  const maxVal = values.length > 0 ? Math.max(...values) : 0;
  const minVal = values.length > 0 ? Math.min(...values) : 0;

  const trend = useMemo(() => computeLinearTrend(values), [values]);

  const activePoint = useMemo(() => {
    if (!data.length) return null;
    if (selectedDate) {
      const found = data.find((d) => d.date === selectedDate);
      if (found) return found;
    }
    return data[data.length - 1];
  }, [data, selectedDate]);

  // SVG coordinate system
  const width = 340;
  const height = 128;
  const padX = 14;
  const padY = 16;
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
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : trend.direction === 'Turun'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-gray-100 text-gray-600 border-gray-200';

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${badgeBg}`} />
            <h3 className="text-sm font-black text-gray-900">{title}</h3>
          </div>
          <p className="text-[11px] text-gray-400 font-semibold mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`text-[10px] font-black px-2 py-0.5 rounded-full border shrink-0 ${trendBadgeStyle}`}
        >
          Tren {trend.direction === 'Naik' ? '↗ Naik' : trend.direction === 'Turun' ? '↘ Turun' : '→ Stabil'}
        </span>
      </div>

      {/* Active Point Callout */}
      {activePoint ? (
        <div className="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2 mb-2.5 border border-slate-100">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {formatShortDate(activePoint.date)}
            </span>
            <div className="text-sm font-black text-gray-900">
              {formatVal(activePoint.value)}
            </div>
          </div>
          {!isCurrency && activePoint.cost != null && (
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Biaya
              </span>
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

      {/* SVG Trendline Chart */}
      {points.length > 0 && (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-32 select-none"
            role="img"
            aria-label={`Trendline ${title}`}
          >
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
                  stroke="#f1f5f9"
                  strokeWidth="1"
                />
              );
            })}

            {/* Area fill */}
            <path d={areaPath} fill={fillColor} />

            {/* Linear Regression Trendline (dashed) */}
            {points.length >= 2 && (
              <line
                x1={trendX1}
                y1={trendY1}
                x2={trendX2}
                y2={trendY2}
                stroke="#64748b"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                opacity="0.7"
              />
            )}

            {/* Main Daily Polyline */}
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

            {/* Interactive Data Points */}
            {points.map((p) => {
              const isSelected = activePoint?.date === p.date;
              return (
                <g
                  key={p.date}
                  onClick={() => onSelectDate(p.date)}
                  className="cursor-pointer"
                >
                  <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isSelected ? 4.5 : 2.8}
                    fill={isSelected ? '#ffffff' : strokeColor}
                    stroke={strokeColor}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                </g>
              );
            })}
          </svg>

          {/* X-axis start / mid / end labels */}
          <div className="flex items-center justify-between text-[10px] font-semibold text-gray-400 px-1 mt-0.5">
            <span>{formatShortDate(points[0].date)}</span>
            {points.length > 2 && (
              <span>{formatShortDate(points[Math.floor(points.length / 2)].date)}</span>
            )}
            <span>{formatShortDate(points[points.length - 1].date)}</span>
          </div>
        </div>
      )}

      {/* Footer Metrics */}
      {points.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-gray-50 text-center">
          <div>
            <div className="text-[10px] font-semibold text-gray-400">Rata-rata/Hari</div>
            <div className="text-[11px] font-black text-gray-800 mt-0.5 truncate">
              {isCurrency ? formatRupiah(avg) : `${formatDecimal(avg)} ${unit}`}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold text-gray-400">Tertinggi</div>
            <div className="text-[11px] font-black text-gray-800 mt-0.5 truncate">
              {isCurrency ? formatRupiah(maxVal) : `${formatDecimal(maxVal)} ${unit}`}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold text-gray-400">Total Periode</div>
            <div className="text-[11px] font-black text-blue-700 mt-0.5 truncate">
              {isCurrency ? formatRupiah(total) : `${formatDecimal(total)} ${unit}`}
            </div>
          </div>
        </div>
      )}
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
      return { days: 0, avgDailyCost: 0, peakDay: null as DailyEntry | null, latestDay: null as DailyEntry | null };
    }
    const totalCost = series.reduce((s, d) => s + (d.grandTotal || 0), 0);
    const peakDay = series.reduce((best, cur) => (cur.grandTotal > best.grandTotal ? cur : best), series[0]);
    return {
      days: series.length,
      avgDailyCost: totalCost / series.length,
      peakDay,
      latestDay: series[series.length - 1],
    };
  }, [series]);

  return (
    <div className="bg-gray-50 min-h-screen pb-28">
      <Header
        badge="Dashboard Harian"
        badgeColor="bg-indigo-100 text-indigo-700"
        title="Tren Pemakaian Harian"
        subtitle="Monitoring grafik trendline listrik, air, gas, solar & operasional per hari."
        rightElement={
          <Link
            href="/"
            className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-1.5 rounded-xl border border-blue-100 hover:bg-blue-100 transition shrink-0"
          >
            ← Bulanan
          </Link>
        }
      />

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {/* Controls: Month Selector + Range Switcher */}
        <div className="bg-white rounded-2xl p-3 shadow-sm border border-gray-100 flex items-center justify-between gap-2">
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
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hero Summary Card (Daily Averages & Peak) */}
        <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 rounded-2xl p-4 text-white shadow-xl border border-indigo-500/20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-200">
              Rata-rata Beban Harian ({periodStats.days} Hari)
            </span>
            {isSyncing && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-200 bg-white/10 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                Sync...
              </span>
            )}
          </div>

          <div className="text-2xl font-black tracking-tight">
            {formatRupiah(periodStats.avgDailyCost)}
            <span className="text-xs font-semibold text-indigo-300 ml-1">/ hari</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-white/10 text-xs">
            <div className="bg-white/5 rounded-xl p-2.5">
              <div className="text-[10px] text-indigo-200 font-semibold">Puncak Tertinggi</div>
              <div className="font-black text-amber-300 mt-0.5">
                {periodStats.peakDay ? formatRupiah(periodStats.peakDay.grandTotal) : '—'}
              </div>
              <div className="text-[10px] text-indigo-300 mt-0.5">
                {periodStats.peakDay ? formatShortDate(periodStats.peakDay.date) : ''}
              </div>
            </div>
            <div className="bg-white/5 rounded-xl p-2.5">
              <div className="text-[10px] text-indigo-200 font-semibold">Catatan Terakhir</div>
              <div className="font-black text-emerald-300 mt-0.5">
                {periodStats.latestDay ? formatRupiah(periodStats.latestDay.grandTotal) : '—'}
              </div>
              <div className="text-[10px] text-indigo-300 mt-0.5">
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
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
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
                title="Total Beban Harian (Gabungan)"
                subtitle="Akumulasi biaya listrik, air, gas, fuel & operasional per hari"
                unit="Rp"
                isCurrency={true}
                strokeColor="#1d4ed8"
                fillColor="rgba(29, 78, 216, 0.08)"
                badgeBg="bg-blue-600"
                data={series.map((d) => ({ date: d.date, value: d.grandTotal }))}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {/* 2. Listrik */}
            {(categoryFilter === 'all' || categoryFilter === 'electricity') && (
              <TrendlineCard
                title="Konsumsi Listrik Harian"
                subtitle="Pemakaian kWh per hari & garis tren linear (dashed)"
                unit="kWh"
                strokeColor="#d97706"
                fillColor="rgba(217, 119, 6, 0.10)"
                badgeBg="bg-amber-500"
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
                title="Konsumsi Air Harian"
                subtitle="Pemakaian m³ per hari & garis tren linear (dashed)"
                unit="m³"
                strokeColor="#0284c7"
                fillColor="rgba(2, 132, 199, 0.10)"
                badgeBg="bg-sky-500"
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
                title="Konsumsi Gas Harian"
                subtitle="Pemakaian m³ per hari & garis tren linear (dashed)"
                unit="m³"
                strokeColor="#4f46e5"
                fillColor="rgba(79, 70, 229, 0.10)"
                badgeBg="bg-indigo-500"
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
                title="Konsumsi Fuel / Solar Harian"
                subtitle="Pemakaian solar genset (Liter/hari)"
                unit="Liter"
                strokeColor="#ea580c"
                fillColor="rgba(234, 88, 12, 0.10)"
                badgeBg="bg-orange-500"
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
                title="Beban Operasional Harian (Kasir)"
                subtitle="Pengeluaran kasir operasional harian (Rp)"
                unit="Rp"
                isCurrency={true}
                strokeColor="#059669"
                fillColor="rgba(5, 150, 105, 0.10)"
                badgeBg="bg-emerald-500"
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
