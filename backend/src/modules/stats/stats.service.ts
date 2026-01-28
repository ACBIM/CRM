import { BadRequestException, Injectable } from '@nestjs/common';
import { InvoiceKind, Prisma, YearlyStatsSnapshot } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';

export interface AnnualStatsEntity {
  year: number;
  totalHT: number;
  monthlyTotals: number[];
  activityTotals: Record<string, number>;
  source: 'snapshot' | 'live';
}

interface LineInfo {
  total: number;
  category: string;
}

interface SituationLine {
  lineId: string;
  deltaAmount: number;
}

interface SituationPayload {
  lines: SituationLine[];
}

const FALLBACK_ACTIVITY = 'Autres';
const MONTHS_IN_YEAR = 12;

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async listYears(): Promise<number[]> {
    const nowYear = new Date().getFullYear();
    const snapshotYears = await this.prisma.yearlyStatsSnapshot.findMany({
      select: { year: true },
    });
    const invoiceYears = await this.prisma.invoice.findMany({
      select: { createdAt: true, issueDate: true, sentAt: true },
    });
    const years = new Set<number>([nowYear]);
    snapshotYears.forEach((row) => years.add(row.year));
    invoiceYears.forEach((row) => {
      const effectiveDate = resolveInvoiceDate(row);
      years.add(effectiveDate.getFullYear());
    });
    return Array.from(years).sort((a, b) => b - a);
  }

  async getAnnualStats(years: number[]): Promise<AnnualStatsEntity[]> {
    const normalized = normalizeYears(years);
    if (!normalized.length) {
      normalized.push(new Date().getFullYear());
    }
    const snapshots = await this.prisma.yearlyStatsSnapshot.findMany({
      where: { year: { in: normalized } },
    });
    const snapshotMap = new Map<number, YearlyStatsSnapshot>();
    snapshots.forEach((snapshot) => snapshotMap.set(snapshot.year, snapshot));

    const results: AnnualStatsEntity[] = [];
    for (const year of normalized) {
      const snapshot = snapshotMap.get(year);
      if (snapshot) {
        results.push(this.snapshotToEntity(snapshot));
        continue;
      }
      results.push(await this.computeLiveStats(year));
    }
    return results;
  }

  async snapshotYear(year: number): Promise<AnnualStatsEntity> {
    const stats = await this.computeLiveStats(year);
    const saved = await this.prisma.yearlyStatsSnapshot.upsert({
      where: { year },
      update: {
        totalHT: stats.totalHT,
        monthlyTotals: stats.monthlyTotals as unknown as Prisma.InputJsonValue,
        activityTotals: stats.activityTotals as unknown as Prisma.InputJsonValue,
      },
      create: {
        year,
        totalHT: stats.totalHT,
        monthlyTotals: stats.monthlyTotals as unknown as Prisma.InputJsonValue,
        activityTotals: stats.activityTotals as unknown as Prisma.InputJsonValue,
      },
    });
    return this.snapshotToEntity(saved);
  }

  private snapshotToEntity(snapshot: YearlyStatsSnapshot): AnnualStatsEntity {
    return {
      year: snapshot.year,
      totalHT: roundCurrency(snapshot.totalHT.toNumber()),
      monthlyTotals: normalizeMonthlyTotals(snapshot.monthlyTotals),
      activityTotals: normalizeActivityTotals(snapshot.activityTotals),
      source: 'snapshot',
    };
  }

  private async computeLiveStats(year: number): Promise<AnnualStatsEntity> {
    const { start, end } = this.getYearRange(year);
    const invoices = await this.prisma.invoice.findMany({
      include: {
        order: {
          include: {
            estimate: {
              include: {
                lines: { include: { catalogItem: { include: { category: true } }, superCategory: true } },
              },
            },
          },
        },
      },
    });

    const monthlyTotals = Array.from({ length: MONTHS_IN_YEAR }, () => 0);
    const activityTotals = new Map<string, number>();

    for (const invoice of invoices) {
      const effectiveDate = resolveInvoiceDate(invoice);
      if (effectiveDate < start || effectiveDate >= end) {
        continue;
      }
      const amountHT = invoice.amountHT.toNumber();
      const monthIndex = effectiveDate.getMonth();
      if (monthIndex >= 0 && monthIndex < MONTHS_IN_YEAR && Number.isFinite(amountHT)) {
        monthlyTotals[monthIndex] += amountHT;
      }

      const estimateLines = invoice.order?.estimate?.lines ?? [];
      const lineMap = buildLineMap(estimateLines);
      const kind = invoice.kind ?? InvoiceKind.STANDARD;

      if (kind === InvoiceKind.STANDARD) {
        this.applyStandardAllocation(activityTotals, lineMap, amountHT);
      } else {
        this.applySituationAllocation(activityTotals, lineMap, invoice.situationPayload, amountHT);
      }
    }

    const normalizedMonthly = monthlyTotals.map(roundCurrency);
    const activityRecord: Record<string, number> = {};
    for (const [label, total] of activityTotals.entries()) {
      activityRecord[label] = roundCurrency(total);
    }
    return {
      year,
      totalHT: roundCurrency(normalizedMonthly.reduce((acc, value) => acc + value, 0)),
      monthlyTotals: normalizedMonthly,
      activityTotals: activityRecord,
      source: 'live',
    };
  }

  private applyStandardAllocation(
    totals: Map<string, number>,
    lineMap: Map<string, LineInfo>,
    amountHT: number,
  ): void {
    if (!Number.isFinite(amountHT) || amountHT <= 0) {
      return;
    }
    const lineValues = Array.from(lineMap.values());
    const lineTotal = lineValues.reduce((acc, item) => acc + item.total, 0);
    if (lineTotal <= 0) {
      addAmount(totals, FALLBACK_ACTIVITY, amountHT);
      return;
    }
    lineValues.forEach((line) => {
      const share = line.total / lineTotal;
      addAmount(totals, line.category, amountHT * share);
    });
  }

  private applySituationAllocation(
    totals: Map<string, number>,
    lineMap: Map<string, LineInfo>,
    payload: Prisma.JsonValue | null,
    amountHT: number,
  ): void {
    if (!Number.isFinite(amountHT) || amountHT <= 0) {
      return;
    }
    const parsed = normalizeSituationPayload(payload);
    if (!parsed || parsed.lines.length === 0) {
      addAmount(totals, FALLBACK_ACTIVITY, amountHT);
      return;
    }
    const deltaTotal = parsed.lines.reduce((acc, line) => acc + line.deltaAmount, 0);
    if (deltaTotal <= 0) {
      addAmount(totals, FALLBACK_ACTIVITY, amountHT);
      return;
    }
    const scale = amountHT / deltaTotal;
    parsed.lines.forEach((line) => {
      const lineInfo = lineMap.get(line.lineId);
      const category = lineInfo?.category ?? FALLBACK_ACTIVITY;
      addAmount(totals, category, line.deltaAmount * scale);
    });
  }

  private getYearRange(year: number): { start: Date; end: Date } {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('Annee invalide.');
    }
    const start = new Date(year, 0, 1, 0, 0, 0, 0);
    const end = new Date(year + 1, 0, 1, 0, 0, 0, 0);
    return { start, end };
  }
}

const normalizeYears = (years: number[]): number[] => {
  const result: number[] = [];
  const seen = new Set<number>();
  years.forEach((year) => {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return;
    }
    if (seen.has(year)) {
      return;
    }
    seen.add(year);
    result.push(year);
  });
  return result;
};

const buildLineMap = (
  lines: {
    id: string;
    total: Prisma.Decimal;
    catalogItem?: { category?: { name?: string | null } | null } | null;
    superCategory?: { name?: string | null } | null;
  }[],
): Map<string, LineInfo> => {
  const map = new Map<string, LineInfo>();
  lines.forEach((line) => {
    const categoryName =
      line.catalogItem?.category?.name?.trim() ||
      line.superCategory?.name?.trim() ||
      FALLBACK_ACTIVITY;
    map.set(line.id, { total: line.total.toNumber(), category: categoryName });
  });
  return map;
};

const normalizeSituationPayload = (payload: Prisma.JsonValue | null): SituationPayload | null => {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const raw = payload as { lines?: unknown };
  if (!Array.isArray(raw.lines)) {
    return null;
  }
  const lines = raw.lines
    .map((line) => {
      const item = line as { lineId?: unknown; deltaAmount?: unknown };
      const lineId = typeof item.lineId === 'string' ? item.lineId : '';
      if (!lineId) {
        return null;
      }
      const deltaAmount =
        typeof item.deltaAmount === 'number' && Number.isFinite(item.deltaAmount)
          ? item.deltaAmount
          : 0;
      return { lineId, deltaAmount };
    })
    .filter((line): line is SituationLine => Boolean(line));
  return { lines };
};

const normalizeMonthlyTotals = (value: Prisma.JsonValue): number[] => {
  const result = Array.from({ length: MONTHS_IN_YEAR }, () => 0);
  if (!Array.isArray(value)) {
    return result;
  }
  value.forEach((item, index) => {
    if (index >= MONTHS_IN_YEAR) {
      return;
    }
    const num = typeof item === 'number' && Number.isFinite(item) ? item : 0;
    result[index] = roundCurrency(num);
  });
  return result;
};

const normalizeActivityTotals = (value: Prisma.JsonValue): Record<string, number> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: Record<string, number> = {};
  Object.entries(value as Record<string, unknown>).forEach(([key, raw]) => {
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(num)) {
      return;
    }
    result[key] = roundCurrency(num);
  });
  return result;
};

const addAmount = (map: Map<string, number>, key: string, amount: number): void => {
  if (!Number.isFinite(amount) || amount === 0) {
    return;
  }
  const current = map.get(key) ?? 0;
  map.set(key, roundCurrency(current + amount));
};

const roundCurrency = (value: number): number => Math.round(value * 100) / 100;

const resolveInvoiceDate = (invoice: {
  issueDate?: Date | null;
  sentAt?: Date | null;
  createdAt: Date;
}): Date => {
  return invoice.issueDate ?? invoice.sentAt ?? invoice.createdAt;
};
