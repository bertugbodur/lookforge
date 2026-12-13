/** Check history kept in the browser. Scores and charts are computed from this, nothing else. */

export interface BatchRecord {
  id: string;
  brand: string;
  channel: string;
  /** Milliseconds since the epoch. */
  at: number;
  total: number;
  average: number;
  onBrand: number;
  fix: number;
  off: number;
  /** "provider:model" when a vision model took part. */
  model?: string;
}

const MAX_RECORDS = 60;

/** Adds a batch, or replaces the one with the same id (a batch grows as images are added). */
export function upsertBatch(list: BatchRecord[], record: BatchRecord): BatchRecord[] {
  const next = list.some((r) => r.id === record.id)
    ? list.map((r) => (r.id === record.id ? record : r))
    : [...list, record];
  return next.slice(-MAX_RECORDS);
}

export function forBrand(list: BatchRecord[], brand: string): BatchRecord[] {
  return list.filter((r) => r.brand === brand).sort((a, b) => a.at - b.at);
}

export interface ScoreSummary {
  score: number;
  /** Change since the batch before, when there is one. */
  delta?: number;
  renders: number;
}

export function scoreSummary(records: BatchRecord[]): ScoreSummary | undefined {
  const last = records[records.length - 1];
  if (!last) return undefined;
  const before = records[records.length - 2];
  return {
    score: last.average,
    ...(before ? { delta: last.average - before.average } : {}),
    renders: last.total,
  };
}

export const lastBatches = (records: BatchRecord[], n = 5): BatchRecord[] => records.slice(-n);
