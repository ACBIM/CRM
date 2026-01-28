import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { AnnualStats } from '@/lib/types';
import { useOrganizations } from '@/modules/crm/useOrganizations';
import { useEstimates } from '@/modules/estimates/useEstimates';

const MONTH_LABELS = ['Jan', 'Fev', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aou', 'Sep', 'Oct', 'Nov', 'Dec'];

const parseDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatCurrency = (value: number) => `${value.toFixed(2)} EUR`;
const formatPercent = (value: number) => `${value.toFixed(0)} %`;
const formatDays = (value: number) =>
  `${value.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} j`;
const formatShortDate = (value: string) => {
  const date = parseDate(value);
  return date ? date.toLocaleDateString('fr-FR') : value;
};

const FALLBACK_ACTIVITY = 'Autres';
const ACTIVITY_PALETTE = ['#0ea5e9', '#22c55e', '#f59e0b', '#ef4444', '#14b8a6', '#64748b'];
const BASE_YEAR_COLOR = '#0ea5e9';
const COMPARE_PALETTE = ['#22c55e', '#f59e0b', '#ef4444', '#14b8a6', '#64748b'];
const HOURS_PER_DAY = 8;
const MINUTES_PER_DAY = HOURS_PER_DAY * 60;

const PIE_SIZE = 160;
const PIE_RADIUS = 60;

const polarToCartesian = (cx: number, cy: number, radius: number, angle: number) => {
  const rad = (Math.PI / 180) * angle;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
};

const describeArc = (cx: number, cy: number, radius: number, startAngle: number, endAngle: number) => {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;
  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`,
    'Z',
  ].join(' ');
};

const normalizeKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();


export function DashboardPage() {
  const navigate = useNavigate();
  const { data: organizations = [] } = useOrganizations();
  const { data: estimates = [] } = useEstimates();
  const { data: orders = [] } = useQuery({ queryKey: ['orders'], queryFn: () => ApiClient.getOrders() });
  const { data: invoices = [] } = useQuery({ queryKey: ['invoices'], queryFn: () => ApiClient.getInvoices() });
  const { data: catalog = [] } = useQuery({ queryKey: ['catalog'], queryFn: () => ApiClient.getCatalog() });
  const { data: tasks = [] } = useQuery({ queryKey: ['tasks'], queryFn: () => ApiClient.getTasks() });
  const { data: publicSettings } = useQuery({
    queryKey: ['settings-public'],
    queryFn: () => ApiClient.getCompanySettingsPublic(),
  });
  const { data: catalogCategories = [] } = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: () => ApiClient.getCatalogCategories(),
  });
  const { data: statsYears = [] } = useQuery({
    queryKey: ['stats-years'],
    queryFn: () => ApiClient.getAnnualStatsYears(),
  });
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [compareYears, setCompareYears] = useState<number[]>([]);
  const [selectedActivity, setSelectedActivity] = useState<string>('');
  const currentYear = new Date().getFullYear();

  const availableYears = useMemo(() => {
    const base = statsYears.length ? statsYears : [new Date().getFullYear()];
    return Array.from(new Set(base)).sort((a, b) => b - a);
  }, [statsYears]);

  useEffect(() => {
    if (!availableYears.length) {
      return;
    }
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0]);
    }
  }, [availableYears, selectedYear]);

  useEffect(() => {
    if (!availableYears.length) {
      return;
    }
    setCompareYears((prev) => {
      const cleaned = prev.filter((year) => year !== selectedYear && availableYears.includes(year));
      if (cleaned.length) {
        return cleaned;
      }
      const fallback = availableYears.find((year) => year < selectedYear);
      return fallback ? [fallback] : [];
    });
  }, [availableYears, selectedYear]);

  const summary = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const ordersThisMonth = orders.filter((order) => {
      const createdAt = parseDate(order.createdAt);
      return createdAt ? createdAt >= monthStart && createdAt < monthEnd : false;
    });
    const invoicesThisMonth = invoices.filter((invoice) => {
      const createdAt = parseDate(invoice.createdAt);
      return createdAt ? createdAt >= monthStart && createdAt < monthEnd : false;
    });
    const estimatesThisMonth = estimates.filter((estimate) => {
      const createdAt = parseDate(estimate.createdAt);
      return createdAt ? createdAt >= monthStart && createdAt < monthEnd : false;
    });

    const ordersMonthTotal = ordersThisMonth.reduce((acc, order) => acc + order.totalHT, 0);
    const invoicesMonthTotal = invoicesThisMonth.reduce((acc, invoice) => acc + invoice.amountHT, 0);
    const activeOrders = orders.filter((order) => order.status !== 'CLOSED');
    const activeOrdersSubcontract = activeOrders.reduce(
      (acc, order) => acc + (order.subcontractAmount ?? 0),
      0,
    );
    const activeOrdersTotal = Math.max(
      0,
      activeOrders.reduce((acc, order) => acc + order.totalHT - (order.subcontractAmount ?? 0), 0),
    );
    const conversionRate = estimatesThisMonth.length
      ? (ordersThisMonth.length / estimatesThisMonth.length) * 100
      : 0;

    const pendingEstimates = estimates.filter(
      (estimate) =>
        estimate.status === 'DRAFT' ||
        estimate.status === 'SENT' ||
        estimate.status === 'FOLLOW_UP',
    ).length;

    return {
      ordersMonthTotal,
      invoicesMonthTotal,
      activeOrdersTotal,
      activeOrdersSubcontract,
      conversionRate,
      pendingEstimates,
      activeOrders,
      monthLabel: `${MONTH_LABELS[now.getMonth()]} ${now.getFullYear()}`,
    };
  }, [estimates, invoices, orders]);

  const netSummary = useMemo(() => {
    const year = new Date().getFullYear();
    const totalHT = invoices.reduce((acc, invoice) => {
      const effectiveDate = parseDate(invoice.issueDate ?? invoice.sentAt ?? invoice.createdAt);
      if (!effectiveDate || effectiveDate.getFullYear() !== year) {
        return acc;
      }
      return acc + invoice.amountHT;
    }, 0);
    const chargesAmount = publicSettings?.chargesAmount ?? 0;
    const chargesDate = publicSettings?.chargesDate ? formatShortDate(publicSettings.chargesDate) : null;
    return {
      value: totalHT - chargesAmount,
      helper: chargesDate ? `au ${chargesDate}` : 'charges non renseignees',
    };
  }, [invoices, publicSettings]);

  const requestedYears = useMemo(() => {
    const years = [selectedYear, ...compareYears, currentYear];
    return Array.from(new Set(years));
  }, [compareYears, currentYear, selectedYear]);

  const { data: annualStats = [] } = useQuery({
    queryKey: ['stats-annual', requestedYears],
    queryFn: () => ApiClient.getAnnualStats({ years: requestedYears }),
    enabled: requestedYears.length > 0,
  });

  const statsByYear = useMemo(() => {
    const map = new Map<number, AnnualStats>();
    annualStats.forEach((item) => {
      map.set(item.year, normalizeAnnualStats(item));
    });
    return map;
  }, [annualStats]);

  const compareYearsSorted = useMemo(() => [...compareYears].sort((a, b) => b - a), [compareYears]);
  const baseStats = statsByYear.get(selectedYear) ?? buildEmptyStats(selectedYear);
  const compareStats = compareYearsSorted.map((year) => statsByYear.get(year) ?? buildEmptyStats(year));
  const currentYearStats = statsByYear.get(currentYear) ?? buildEmptyStats(currentYear);

  const compareColors = useMemo(() => {
    const colors: Record<number, string> = {};
    compareYearsSorted.forEach((year, index) => {
      colors[year] = COMPARE_PALETTE[index % COMPARE_PALETTE.length];
    });
    return colors;
  }, [compareYearsSorted]);

  const annualMonthlyRows = useMemo(() => {
    return MONTH_LABELS.map((label, index) => ({
      label,
      baseValue: baseStats.monthlyTotals[index] ?? 0,
      compareValues: compareStats.map((stat) => ({
        year: stat.year,
        value: stat.monthlyTotals[index] ?? 0,
      })),
    }));
  }, [baseStats, compareStats]);

  const annualMonthlyMax = useMemo(() => {
    const values = [baseStats, ...compareStats].flatMap((stat) => stat.monthlyTotals);
    return Math.max(1, ...values);
  }, [baseStats, compareStats]);

  const annualActivity = useMemo(() => {
    const totals = baseStats.activityTotals ?? {};
    const totalValue = Object.values(totals).reduce((acc, value) => acc + value, 0);
    const compareBase = compareStats[0];
    const compareTotals = compareBase?.activityTotals ?? {};
    const rows = Object.entries(totals)
      .map(([label, value]) => {
        const compareValue = compareTotals[label] ?? 0;
        const share = totalValue > 0 ? (value / totalValue) * 100 : 0;
        const deltaPercent =
          compareBase && compareValue > 0 ? ((value - compareValue) / compareValue) * 100 : null;
        return { label, value, share, deltaPercent };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
    return { totalValue, rows, compareYear: compareBase?.year ?? null };
  }, [baseStats, compareStats]);

  const organizationTypeStats = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    organizations.forEach((org) => {
      const raw = org.type?.trim() ?? '';
      const label = raw ? raw : 'Sans type';
      const key = raw ? raw.toLowerCase() : '__none__';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { label, count: 1 });
      }
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 5);
  }, [organizations]);

  const estimateStatusCounts = useMemo(() => {
    return {
      draft: estimates.filter((estimate) => estimate.status === 'DRAFT').length,
      sent: estimates.filter((estimate) => estimate.status === 'SENT').length,
      followUp: estimates.filter((estimate) => estimate.status === 'FOLLOW_UP').length,
    };
  }, [estimates]);

  const orderCounts = useMemo(() => {
    const active = orders.filter(
      (order) =>
        !order.archivedAt && order.billingMode !== 'SITUATION' && !order.hasFinalInvoice,
    ).length;
    const situation = orders.filter(
      (order) => !order.archivedAt && order.billingMode === 'SITUATION',
    ).length;
    return { active, situation };
  }, [orders]);

  const invoiceStatusCounts = useMemo(() => {
    const visibleInvoices = invoices.filter((invoice) => !invoice.archivedAt);
    return {
      draft: visibleInvoices.filter((invoice) => invoice.status === 'DRAFT').length,
      sent: visibleInvoices.filter((invoice) => invoice.status === 'SENT').length,
      remind: visibleInvoices.filter((invoice) => invoice.status === 'REMIND').length,
    };
  }, [invoices]);

  const profitabilityRows = useMemo(() => {
    const categoryNameById = new Map(catalogCategories.map((category) => [category.id, category.name]));
    const itemCategoryById = new Map(catalog.map((item) => [item.id, item.categoryId ?? null]));
    const dayTotals = new Map<string, number>();

    tasks.forEach((task) => {
      const createdAt = parseDate(task.createdAt);
      if (!createdAt || createdAt.getFullYear() !== currentYear) {
        return;
      }
      const catalogItemId = task.catalogItem?.id;
      const categoryId = catalogItemId ? itemCategoryById.get(catalogItemId) ?? null : null;
      const categoryName = categoryId ? categoryNameById.get(categoryId) : undefined;
      const key = categoryName ?? FALLBACK_ACTIVITY;
      const minutes = task.timeSpentMinutes ?? 0;
      if (!Number.isFinite(minutes) || minutes <= 0) {
        return;
      }
      dayTotals.set(key, (dayTotals.get(key) ?? 0) + minutes);
    });

    const revenueTotals = currentYearStats.activityTotals ?? {};
    const labels = new Set<string>([...Object.keys(revenueTotals), ...Array.from(dayTotals.keys())]);
    const rows = Array.from(labels).map((label) => {
      const revenue = revenueTotals[label] ?? 0;
      const minutes = dayTotals.get(label) ?? 0;
      const days = minutes / MINUTES_PER_DAY;
      const dailyRate = days > 0 ? revenue / days : 0;
      return { label, revenue, days, dailyRate };
    });

    return rows
      .filter((row) => row.revenue > 0 || row.days > 0)
      .sort((a, b) => b.dailyRate - a.dailyRate || b.revenue - a.revenue);
  }, [catalog, catalogCategories, currentYear, currentYearStats.activityTotals, tasks]);

  const activityBreakdown = useMemo(() => {
    const estimateMap = new Map(estimates.map((estimate) => [estimate.id, estimate]));
    const catalogMap = new Map(catalog.map((item) => [item.id, item]));
    const categoryMap = new Map(catalogCategories.map((category) => [category.id, category.name]));
    const labels = catalogCategories.map((category) => category.name);
    if (!labels.includes(FALLBACK_ACTIVITY)) {
      labels.push(FALLBACK_ACTIVITY);
    }
    const totals = labels.reduce<Record<string, number>>((acc, label) => {
      acc[label] = 0;
      return acc;
    }, {});

    summary.activeOrders.forEach((order) => {
      const estimate = estimateMap.get(order.estimateId);
      if (!estimate) {
        return;
      }
      estimate.lines.forEach((line) => {
        const catalogItem = line.catalogItemId ? catalogMap.get(line.catalogItemId) : undefined;
        const categoryName =
          catalogItem?.categoryId
            ? categoryMap.get(catalogItem.categoryId)
            : line.superCategoryId
              ? categoryMap.get(line.superCategoryId)
              : undefined;
        const key = categoryName ?? FALLBACK_ACTIVITY;
        totals[key] = (totals[key] ?? 0) + line.total;
      });
    });
    const total = Object.values(totals).reduce((acc, value) => acc + value, 0);
    const rows = labels.map((label) => ({
      label,
      value: totals[label] ?? 0,
      share: total > 0 ? ((totals[label] ?? 0) / total) * 100 : 0,
    }));
    return { rows, total };
  }, [catalog, catalogCategories, estimates, summary.activeOrders]);

  const activityDetails = useMemo(() => {
    const estimateMap = new Map(estimates.map((estimate) => [estimate.id, estimate]));
    const catalogMap = new Map(catalog.map((item) => [item.id, item]));
    const categoryMap = new Map(catalogCategories.map((category) => [category.id, category.name]));
    const labels = catalogCategories.map((category) => category.name);
    if (!labels.includes(FALLBACK_ACTIVITY)) {
      labels.push(FALLBACK_ACTIVITY);
    }
    const details = labels.reduce<Record<string, { label: string; total: number; estimateRef: string }[]>>(
      (acc, label) => {
        acc[label] = [];
        return acc;
      },
      {},
    );
    summary.activeOrders.forEach((order) => {
      const estimate = estimateMap.get(order.estimateId);
      if (!estimate) {
        return;
      }
      estimate.lines.forEach((line) => {
        const catalogItem = line.catalogItemId ? catalogMap.get(line.catalogItemId) : undefined;
        const categoryName =
          catalogItem?.categoryId
            ? categoryMap.get(catalogItem.categoryId)
            : line.superCategoryId
              ? categoryMap.get(line.superCategoryId)
              : undefined;
        const key = categoryName ?? FALLBACK_ACTIVITY;
        details[key].push({
          label: line.label,
          total: line.total,
          estimateRef: estimate.reference,
        });
      });
    });
    Object.values(details).forEach((rows) => rows.sort((a, b) => b.total - a.total));
    return details;
  }, [catalog, catalogCategories, estimates, summary.activeOrders]);

  const monthlyOrders = useMemo(() => {
    const now = new Date();
    const result: { label: string; total: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
      const end = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1);
      const total = orders.reduce((acc, order) => {
        const createdAt = parseDate(order.createdAt);
        if (!createdAt || createdAt < start || createdAt >= end) {
          return acc;
        }
        return acc + order.totalHT;
      }, 0);
      result.push({ label: `${MONTH_LABELS[monthDate.getMonth()]} ${monthDate.getFullYear()}`, total });
    }
    return result;
  }, [orders]);

  const maxMonthlyTotal = Math.max(1, ...monthlyOrders.map((item) => item.total));
  const activeActivity =
    selectedActivity ||
    activityBreakdown.rows.find((row) => row.value > 0)?.label ||
    activityBreakdown.rows[0]?.label ||
    '';
  const activeDetails = activeActivity ? activityDetails[activeActivity] ?? [] : [];

  const activityColors = useMemo(() => {
    return activityBreakdown.rows.reduce<Record<string, string>>((acc, row, index) => {
      acc[row.label] = ACTIVITY_PALETTE[index % ACTIVITY_PALETTE.length];
      return acc;
    }, {});
  }, [activityBreakdown.rows]);

  const pieSegments = useMemo(() => {
    if (activityBreakdown.total <= 0) {
      return [];
    }
    let angle = -90;
    return activityBreakdown.rows.map((row) => {
      const slice = (row.value / activityBreakdown.total) * 360;
      const startAngle = angle;
      const endAngle = angle + slice;
      const midAngle = startAngle + slice / 2;
      angle = endAngle;
      return {
        label: row.label,
        value: row.value,
        share: row.share,
        path: describeArc(PIE_SIZE / 2, PIE_SIZE / 2, PIE_RADIUS, startAngle, endAngle),
        midAngle,
        color: activityColors[row.label] ?? '#94a3b8',
      };
    });
  }, [activityBreakdown, activityColors]);

  const toggleCompareYear = (year: number) => {
    setCompareYears((prev) => {
      if (prev.includes(year)) {
        return prev.filter((value) => value !== year);
      }
      return [...prev, year];
    });
  };

  const formatCompareLabel = (year: number) => {
    const delta = selectedYear - year;
    if (delta === 1) {
      return `N-1 (${year})`;
    }
    if (delta === 2) {
      return `N-2 (${year})`;
    }
    if (delta === 3) {
      return `N-3 (${year})`;
    }
    return `${year}`;
  };

  return (
    <section>
      <h2>Vue d'ensemble</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <DashboardCard
          label="Organisations"
          value={organizations.length}
          helper="clients / prospects"
          details={organizationTypeStats.map((item) => ({ label: item.label, value: item.count }))}
          onClick={() => navigate('/organizations')}
        />
        <DashboardCard
          label="Devis"
          value={estimates.length}
          helper="avec versioning"
          details={[
            { label: 'Brouillon', value: estimateStatusCounts.draft },
            { label: 'Envoye', value: estimateStatusCounts.sent },
            { label: 'A relancer', value: estimateStatusCounts.followUp },
          ]}
          highlightLabels={['A relancer']}
          onClick={() => navigate('/estimates')}
        />
        <DashboardCard
          label="Commandes"
          value={orders.length}
          helper="workflow en cours"
          details={[
            { label: 'Actives', value: orderCounts.active },
            { label: 'Avec situation', value: orderCounts.situation },
          ]}
          onClick={() => navigate('/orders')}
        />
        <DashboardCard
          label="Factures"
          value={invoices.length}
          helper="statuts suivi"
          details={[
            { label: 'Brouillon', value: invoiceStatusCounts.draft },
            { label: 'Envoyees', value: invoiceStatusCounts.sent },
            { label: 'Relance', value: invoiceStatusCounts.remind },
          ]}
          highlightLabels={['Relance']}
          onClick={() => navigate('/invoices')}
        />
      </div>

      <h3 style={{ marginTop: 24 }}>Indicateurs cle</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <DashboardCard label="CA actif (commandes)" value={formatCurrency(summary.activeOrdersTotal)} helper="non cloturees" />
        <DashboardCard label="Sous-traitance en cours" value={formatCurrency(summary.activeOrdersSubcontract)} helper="hors CA" />
        <DashboardCard label={`CA commandes (${summary.monthLabel})`} value={formatCurrency(summary.ordersMonthTotal)} helper="HT" />
        <DashboardCard label={`CA factures (${summary.monthLabel})`} value={formatCurrency(summary.invoicesMonthTotal)} helper="HT" />
        <DashboardCard label="Resultat net" value={formatCurrency(netSummary.value)} helper={netSummary.helper} />
        <DashboardCard label="Conversion devis" value={`${summary.conversionRate.toFixed(0)} %`} helper="sur le mois" />
        <DashboardCard label="Devis en attente" value={summary.pendingEstimates} helper="brouillon / envoye" />
      </div>

      <h3 style={{ marginTop: 24 }}>Rentabilite par activite (N)</h3>
      {profitabilityRows.length === 0 ? (
        <p style={{ color: '#64748b' }}>Aucune donnee de rentabilite pour l'annee en cours.</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          {profitabilityRows.map((row) => (
            <DashboardCard
              key={row.label}
              label={row.label}
              value={`${formatCurrency(row.dailyRate)} / j`}
              helper={`CA ${formatCurrency(row.revenue)} / ${formatDays(row.days)}`}
            />
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginTop: 24 }}>
        <article style={panelStyle}>
          <header style={panelHeaderStyle}>
            <div>
              <h4 style={{ margin: 0 }}>CA actif par activite</h4>
              <p style={{ margin: 0, color: '#64748b' }}>Commandes non cloturees</p>
            </div>
            <strong>{formatCurrency(activityBreakdown.total)}</strong>
          </header>
          <div style={{ display: 'grid', gap: 16, marginTop: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 16, alignItems: 'center' }}>
              <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
                <svg width={PIE_SIZE} height={PIE_SIZE} viewBox={`0 0 ${PIE_SIZE} ${PIE_SIZE}`}>
                  {pieSegments.length === 0 ? (
                    <text x="50%" y="50%" textAnchor="middle" fill="#94a3b8" fontSize="12">
                      Aucune donnee
                    </text>
                  ) : (
                    pieSegments.map((segment) => {
                      const isSelected = activeActivity === segment.label;
                      const offset = isSelected ? 6 : 0;
                      const offsetX = Math.cos((Math.PI / 180) * segment.midAngle) * offset;
                      const offsetY = Math.sin((Math.PI / 180) * segment.midAngle) * offset;
                      return (
                        <path
                          key={segment.label}
                          d={segment.path}
                          fill={segment.color}
                          transform={`translate(${offsetX} ${offsetY})`}
                          opacity={isSelected ? 1 : 0.7}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setSelectedActivity(segment.label)}
                        />
                      );
                    })
                  )}
                </svg>
                <div style={{ display: 'grid', gap: 6 }}>
                  {activityBreakdown.rows.map((row) => (
                    <button
                      key={row.label}
                      type="button"
                      onClick={() => setSelectedActivity(row.label)}
                      style={{
                        ...legendButtonStyle,
                        background: activeActivity === row.label ? '#e2e8f0' : '#fff',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ ...legendDotStyle, background: activityColors[row.label] ?? '#94a3b8' }} />
                        <span>{row.label}</span>
                      </span>
                      <span style={{ color: '#64748b' }}>{formatPercent(row.share)}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {activityBreakdown.rows.map((row) => (
                  <div key={row.label} style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                      <span>{row.label}</span>
                      <span>{formatCurrency(row.value)}</span>
                    </div>
                    <div style={barTrackStyle}>
                      <div
                        style={{
                          ...barFillStyle,
                          width: `${row.share}%`,
                          background: activityColors[row.label] ?? '#94a3b8',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div style={detailPanelStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <strong>Detail activite : {activeActivity || 'Aucune'}</strong>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  {activeDetails.length} lignes
                </span>
              </div>
              {activeDetails.length === 0 ? (
                <p style={{ margin: '8px 0 0', color: '#64748b' }}>Aucune donnee.</p>
              ) : (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                  {activeDetails.slice(0, 6).map((item, index) => (
                    <li key={`${item.estimateRef}-${item.label}-${index}`}>
                      {item.label} ({item.estimateRef}) - {formatCurrency(item.total)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </article>

        <article style={panelStyle}>
          <header style={panelHeaderStyle}>
            <div>
              <h4 style={{ margin: 0 }}>Evolution mensuelle</h4>
              <p style={{ margin: 0, color: '#64748b' }}>Commandes HT sur 6 mois</p>
            </div>
          </header>
          <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
            {monthlyOrders.map((item) => (
              <div key={item.label} style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span>{item.label}</span>
                  <span>{formatCurrency(item.total)}</span>
                </div>
                <div style={barTrackStyle}>
                  <div style={{ ...barFillStyle, width: `${(item.total / maxMonthlyTotal) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>

      <h3 style={{ marginTop: 24 }}>Comparatif annuel</h3>
      <article style={panelStyle}>
        <header style={panelHeaderStyle}>
          <div>
            <h4 style={{ margin: 0 }}>CA HT facture</h4>
            <p style={{ margin: 0, color: '#64748b' }}>Standard + situation + solde</p>
          </div>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, color: '#475569' }}>
            Annee
            <select
              value={selectedYear}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              style={compareSelectStyle}
            >
              {availableYears.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
        </header>
        <div style={{ display: 'grid', gap: 16, marginTop: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: '#64748b' }}>Comparer</span>
            {availableYears.filter((year) => year !== selectedYear).length ? (
              availableYears
                .filter((year) => year !== selectedYear)
                .map((year) => (
                  <label key={year} style={compareToggleStyle}>
                    <input
                      type="checkbox"
                      checked={compareYearsSorted.includes(year)}
                      onChange={() => toggleCompareYear(year)}
                    />
                    <span>{formatCompareLabel(year)}</span>
                  </label>
                ))
            ) : (
              <span style={{ fontSize: 12, color: '#94a3b8' }}>Aucune annee a comparer</span>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 16 }}>
            <div style={{ display: 'grid', gap: 16 }}>
              <div style={detailPanelStyle}>
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span style={{ color: BASE_YEAR_COLOR, fontWeight: 600 }}>Total {selectedYear}</span>
                    <span>{formatCurrency(baseStats.totalHT)}</span>
                  </div>
                  {compareStats.map((stat) => (
                    <div key={stat.year} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ color: compareColors[stat.year] ?? '#64748b' }}>
                        {formatCompareLabel(stat.year)}
                      </span>
                      <span>
                        {formatCurrency(stat.totalHT)}{' '}
                        <span style={{ color: '#94a3b8' }}>
                          {formatDeltaPercent(baseStats.totalHT, stat.totalHT)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {annualMonthlyRows.map((row) => (
                  <div key={row.label} style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                      <span>
                        {row.label} {selectedYear}
                      </span>
                      <span>{formatCurrency(row.baseValue)}</span>
                    </div>
                    {row.compareValues.length ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11 }}>
                        {row.compareValues.map((item) => (
                          <span key={item.year} style={{ color: compareColors[item.year] ?? '#64748b' }}>
                            {item.year}: {formatCurrency(item.value)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div style={{ ...barTrackStyle, position: 'relative' }}>
                      <div
                        style={{
                          ...barFillStyle,
                          width: `${(row.baseValue / annualMonthlyMax) * 100}%`,
                          background: BASE_YEAR_COLOR,
                        }}
                      />
                      {row.compareValues.map((item) =>
                        item.value > 0 ? (
                          <span
                            key={item.year}
                            style={{
                              position: 'absolute',
                              left: `${(item.value / annualMonthlyMax) * 100}%`,
                              top: 0,
                              bottom: 0,
                              width: 2,
                              background: compareColors[item.year] ?? '#64748b',
                            }}
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div style={detailPanelStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <strong>CA par activite {selectedYear}</strong>
                  <p style={{ margin: 0, color: '#64748b', fontSize: 12 }}>
                    {annualActivity.compareYear ? `Delta vs ${annualActivity.compareYear}` : 'Part du total'}
                  </p>
                </div>
                <strong>{formatCurrency(annualActivity.totalValue)}</strong>
              </div>
              {annualActivity.rows.length === 0 ? (
                <p style={{ margin: '8px 0 0', color: '#64748b' }}>Aucune donnee.</p>
              ) : (
                <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
                  {annualActivity.rows.map((row) => (
                    <div key={row.label} style={{ display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                        <span>{row.label}</span>
                        <span>{formatCurrency(row.value)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b' }}>
                        <span>{formatPercent(row.share)}</span>
                        <span
                          style={{
                            color:
                              row.deltaPercent === null
                                ? '#94a3b8'
                                : row.deltaPercent >= 0
                                  ? '#16a34a'
                                  : '#dc2626',
                          }}
                        >
                          {row.deltaPercent === null ? '-' : formatSignedPercent(row.deltaPercent)}
                        </span>
                      </div>
                      <div style={barTrackStyle}>
                        <div
                          style={{
                            ...barFillStyle,
                            width: `${row.share}%`,
                            background: BASE_YEAR_COLOR,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </article>
    </section>
  );
}

const buildEmptyStats = (year: number): AnnualStats => ({
  year,
  totalHT: 0,
  monthlyTotals: Array.from({ length: 12 }, () => 0),
  activityTotals: {},
  source: 'live',
});

const normalizeAnnualStats = (stats: AnnualStats): AnnualStats => {
  const monthlyTotals = Array.from({ length: 12 }, (_, index) => {
    const value = stats.monthlyTotals?.[index] ?? 0;
    return Number.isFinite(value) ? value : 0;
  });
  const activityTotals: Record<string, number> = {};
  Object.entries(stats.activityTotals ?? {}).forEach(([label, value]) => {
    const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    activityTotals[label] = numeric;
  });
  const totalHT =
    typeof stats.totalHT === 'number' && Number.isFinite(stats.totalHT)
      ? stats.totalHT
      : monthlyTotals.reduce((acc, value) => acc + value, 0);
  return {
    ...stats,
    totalHT,
    monthlyTotals,
    activityTotals,
  };
};

const formatDeltaPercent = (baseValue: number, compareValue: number): string => {
  if (!Number.isFinite(baseValue) || !Number.isFinite(compareValue) || compareValue <= 0) {
    return '-';
  }
  const delta = ((baseValue - compareValue) / compareValue) * 100;
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${delta.toFixed(0)} %`;
};

const formatSignedPercent = (value: number): string => {
  const sign = value >= 0 ? '+' : '';
  return `${sign}${value.toFixed(0)} %`;
};

function DashboardCard({
  label,
  value,
  helper,
  details,
  highlightLabels,
  onClick,
}: {
  label: string;
  value: number | string;
  helper?: string;
  details?: { label: string; value: number | string }[];
  highlightLabels?: string[];
  onClick?: () => void;
}) {
  const content = (
    <>
      <p style={{ margin: 0, fontSize: 14, color: '#64748b' }}>{label}</p>
      <strong style={{ fontSize: 28 }}>{value}</strong>
      {helper && <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>{helper}</p>}
      {details && details.length > 0 ? (
        <div style={{ marginTop: 8, display: 'grid', gap: 4 }}>
          {details.map((item) => {
            const shouldHighlight = highlightLabels?.includes(item.label);
            return (
            <div
              key={item.label}
              style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b' }}
            >
              <span style={shouldHighlight ? detailAlertLabelStyle : undefined}>{item.label}</span>
              <span style={shouldHighlight ? detailAlertValueStyle : detailValueStyle}>{item.value}</span>
            </div>
            );
          })}
        </div>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} style={{ ...cardStyle, ...cardClickableStyle }}>
        {content}
      </button>
    );
  }

  return <article style={cardStyle}>{content}</article>;
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 12,
  padding: 20,
  boxShadow: '0 1px 2px rgba(15,23,42,0.1)',
};

const cardClickableStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  width: '100%',
  textAlign: 'left',
  cursor: 'pointer',
};

const panelStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 12,
  padding: 16,
  boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
};

const panelHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
};

const barTrackStyle: React.CSSProperties = {
  height: 8,
  borderRadius: 999,
  background: '#e2e8f0',
  overflow: 'hidden',
};

const barFillStyle: React.CSSProperties = {
  height: '100%',
  borderRadius: 999,
  background: '#0ea5e9',
};

const detailValueStyle: React.CSSProperties = {
  color: '#0f172a',
};

const detailAlertLabelStyle: React.CSSProperties = {
  color: '#dc2626',
  fontWeight: 700,
};

const detailAlertValueStyle: React.CSSProperties = {
  color: '#dc2626',
  fontWeight: 700,
};

const legendButtonStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  border: '1px solid #e2e8f0',
  borderRadius: 999,
  padding: '4px 10px',
  fontSize: 12,
  cursor: 'pointer',
  minWidth: 140,
};

const legendDotStyle: React.CSSProperties = {
  width: 10,
  height: 10,
  borderRadius: '50%',
  display: 'inline-block',
};

const detailPanelStyle: React.CSSProperties = {
  padding: 12,
  borderRadius: 10,
  border: '1px solid #e2e8f0',
  background: '#f8fafc',
};

const compareSelectStyle: React.CSSProperties = {
  borderRadius: 8,
  border: '1px solid #cbd5f5',
  padding: '6px 8px',
  fontSize: 12,
  cursor: 'pointer',
};

const compareToggleStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  borderRadius: 999,
  border: '1px solid #e2e8f0',
  padding: '4px 10px',
  fontSize: 12,
  background: '#fff',
  cursor: 'pointer',
};
