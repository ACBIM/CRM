import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import { useOrganizations } from '@/modules/crm/useOrganizations';
import { useEstimates } from '@/modules/estimates/useEstimates';

const MONTH_LABELS = ['Jan', 'Fev', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aou', 'Sep', 'Oct', 'Nov', 'Dec'];

const parseDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatCurrency = (value: number) => `${value.toFixed(2)} EUR`;

const getActivityLabel = (label: string) => {
  const value = label.toLowerCase();
  if (value.includes('scan')) {
    return 'Scan 3D';
  }
  if (value.includes('maquette')) {
    return 'Maquette 3D';
  }
  if (value.includes('topo')) {
    return 'Topo';
  }
  return 'Autres';
};

const ACTIVITY_COLORS: Record<string, string> = {
  'Scan 3D': '#0ea5e9',
  'Maquette 3D': '#6366f1',
  Topo: '#f59e0b',
  Autres: '#94a3b8',
};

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

export function DashboardPage() {
  const navigate = useNavigate();
  const { data: organizations = [] } = useOrganizations();
  const { data: estimates = [] } = useEstimates();
  const { data: orders = [] } = useQuery({ queryKey: ['orders'], queryFn: () => ApiClient.getOrders() });
  const { data: invoices = [] } = useQuery({ queryKey: ['invoices'], queryFn: () => ApiClient.getInvoices() });
  const [selectedActivity, setSelectedActivity] = useState<string>('');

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
    const activeOrdersTotal = activeOrders.reduce((acc, order) => acc + order.totalHT, 0);
    const conversionRate = estimatesThisMonth.length
      ? (ordersThisMonth.length / estimatesThisMonth.length) * 100
      : 0;

    const pendingEstimates = estimates.filter(
      (estimate) => estimate.status === 'DRAFT' || estimate.status === 'SENT',
    ).length;

    return {
      ordersMonthTotal,
      invoicesMonthTotal,
      activeOrdersTotal,
      conversionRate,
      pendingEstimates,
      activeOrders,
      monthLabel: `${MONTH_LABELS[now.getMonth()]} ${now.getFullYear()}`,
    };
  }, [estimates, invoices, orders]);

  const activityBreakdown = useMemo(() => {
    const totals: Record<string, number> = {
      'Scan 3D': 0,
      'Maquette 3D': 0,
      Topo: 0,
      Autres: 0,
    };
    const estimateMap = new Map(estimates.map((estimate) => [estimate.id, estimate]));
    summary.activeOrders.forEach((order) => {
      const estimate = estimateMap.get(order.estimateId);
      if (!estimate) {
        return;
      }
      estimate.lines.forEach((line) => {
        const key = getActivityLabel(line.label);
        totals[key] += line.total;
      });
    });
    const total = Object.values(totals).reduce((acc, value) => acc + value, 0);
    const rows = Object.entries(totals).map(([label, value]) => ({
      label,
      value,
      share: total > 0 ? (value / total) * 100 : 0,
    }));
    return { rows, total };
  }, [estimates, summary.activeOrders]);

  const activityDetails = useMemo(() => {
    const details: Record<string, { label: string; total: number; estimateRef: string }[]> = {
      'Scan 3D': [],
      'Maquette 3D': [],
      Topo: [],
      Autres: [],
    };
    const estimateMap = new Map(estimates.map((estimate) => [estimate.id, estimate]));
    summary.activeOrders.forEach((order) => {
      const estimate = estimateMap.get(order.estimateId);
      if (!estimate) {
        return;
      }
      estimate.lines.forEach((line) => {
        const key = getActivityLabel(line.label);
        details[key].push({
          label: line.label,
          total: line.total,
          estimateRef: estimate.reference,
        });
      });
    });
    Object.values(details).forEach((rows) => rows.sort((a, b) => b.total - a.total));
    return details;
  }, [estimates, summary.activeOrders]);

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
        color: ACTIVITY_COLORS[row.label] ?? '#94a3b8',
      };
    });
  }, [activityBreakdown]);

  return (
    <section>
      <h2>Vue d'ensemble</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <DashboardCard
          label="Organisations"
          value={organizations.length}
          helper="clients / prospects"
          onClick={() => navigate('/organizations')}
        />
        <DashboardCard
          label="Devis"
          value={estimates.length}
          helper="avec versioning"
          onClick={() => navigate('/estimates')}
        />
        <DashboardCard
          label="Commandes"
          value={orders.length}
          helper="workflow en cours"
          onClick={() => navigate('/orders')}
        />
        <DashboardCard
          label="Factures"
          value={invoices.length}
          helper="statuts suivi"
          onClick={() => navigate('/invoices')}
        />
      </div>

      <h3 style={{ marginTop: 24 }}>Indicateurs cle</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <DashboardCard label="CA actif (commandes)" value={formatCurrency(summary.activeOrdersTotal)} helper="non cloturees" />
        <DashboardCard label={`CA commandes (${summary.monthLabel})`} value={formatCurrency(summary.ordersMonthTotal)} helper="HT" />
        <DashboardCard label={`CA factures (${summary.monthLabel})`} value={formatCurrency(summary.invoicesMonthTotal)} helper="HT" />
        <DashboardCard label="Conversion devis" value={`${summary.conversionRate.toFixed(0)} %`} helper="sur le mois" />
        <DashboardCard label="Devis en attente" value={summary.pendingEstimates} helper="brouillon / envoye" />
      </div>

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
                      <span style={{ ...legendDotStyle, background: ACTIVITY_COLORS[row.label] ?? '#94a3b8' }} />
                      <span>{row.label}</span>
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
                          background: ACTIVITY_COLORS[row.label] ?? '#94a3b8',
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
    </section>
  );
}

function DashboardCard({
  label,
  value,
  helper,
  onClick,
}: {
  label: string;
  value: number | string;
  helper?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <p style={{ margin: 0, fontSize: 14, color: '#64748b' }}>{label}</p>
      <strong style={{ fontSize: 28 }}>{value}</strong>
      {helper && <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>{helper}</p>}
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

const legendButtonStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  border: '1px solid #e2e8f0',
  borderRadius: 999,
  padding: '4px 10px',
  fontSize: 12,
  cursor: 'pointer',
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
