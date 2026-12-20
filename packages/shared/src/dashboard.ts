import type { RundownItem } from './api.js';
import { currentPassage, itemSeconds, rundownSchedule } from './timing.js';
import type { RunState } from './tracking.js';
import { zonedToEpoch } from './time.js';

/**
 * Tableau de bord des comptes (voir docs/plan-tableau-de-bord.md) : état de chaque ligne du
 * conducteur du jour, dans l'ordre de fiabilité des sources. Fonctions pures, communes au
 * serveur et à l'interface.
 */

export type DashboardState = 'past' | 'current' | 'next' | 'upcoming';

/** D'où vient la ligne en cours : le logiciel d'antenne, le déroulé, l'horloge, ou nulle part. */
export type DashboardTracking = 'automation' | 'run' | 'clock' | 'none';

export interface DashboardRow {
  uid: string;
  index: number;
  state: DashboardState;
  /** Heure prévue de passage (secondes depuis minuit) et durée prévue. */
  startSeconds: number;
  durationSeconds: number;
  /** Heure réelle de passage (horloge serveur, ms), si l'élément a été pointé. */
  actualAt: number | null;
}

export interface DashboardInput {
  rundown: { id: number; airDate: string; startTime: string; items: RundownItem[] };
  /** Déroulé d'antenne en cours (état antenne), ou null. */
  run: RunState | null;
  /** Ligne du conducteur désignée par le logiciel d'antenne (AntennaLive v3), ou null. */
  automationRef: { rundownId: number | string; itemId: string } | null;
  now: number;
  timezone: string;
}

export interface DashboardView {
  rows: DashboardRow[];
  currentUid: string | null;
  tracking: DashboardTracking;
}

export function dashboardRows(input: DashboardInput): DashboardView {
  const { rundown, run, automationRef, now, timezone } = input;
  const schedule = rundownSchedule(rundown.startTime, rundown.items);
  const index = new Map(rundown.items.map((it, i) => [it.uid, i]));

  let current = -1;
  let tracking: DashboardTracking = 'none';

  if (automationRef && String(automationRef.rundownId) === String(rundown.id)) {
    const i = index.get(automationRef.itemId);
    if (i !== undefined) {
      current = i;
      tracking = 'automation';
    }
  }
  if (current < 0 && run && run.rundownId === rundown.id) {
    const passage = currentPassage(run);
    const i = passage ? index.get(passage.uid) : undefined;
    if (i !== undefined) {
      current = i;
      tracking = 'run';
    }
  }
  const startMs = zonedToEpoch(`${rundown.airDate} ${rundown.startTime}`, timezone);
  const endMs = startMs === null ? null : startMs + schedule.total * 1000;
  if (current < 0 && startMs !== null && now >= startMs) {
    const elapsed = Math.floor((now - startMs) / 1000);
    const i = schedule.starts.findIndex((s, k) => {
      const from = s - schedule.starts[0]!;
      return elapsed >= from && elapsed < from + itemSeconds(rundown.items[k]!);
    });
    if (i >= 0) {
      current = i;
      tracking = 'clock';
    }
  }

  const finished = current < 0 && endMs !== null && now >= endMs;
  const upcomingFrom = current >= 0 ? current + 1 : 0;
  const actual = new Map(
    run?.rundownId === rundown.id ? run.passages.map((p) => [p.uid, p.at]) : [],
  );

  const rows = rundown.items.map((item, i): DashboardRow => {
    let state: DashboardState;
    if (finished || i < current) state = 'past';
    else if (i === current) state = 'current';
    else if (i === upcomingFrom) state = 'next';
    else state = 'upcoming';
    return {
      uid: item.uid,
      index: i,
      state,
      startSeconds: schedule.starts[i] ?? 0,
      durationSeconds: itemSeconds(item),
      actualAt: actual.get(item.uid) ?? null,
    };
  });
  return { rows, currentUid: current >= 0 ? rundown.items[current]!.uid : null, tracking };
}
