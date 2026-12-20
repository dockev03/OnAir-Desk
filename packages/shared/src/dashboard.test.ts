import { describe, expect, it } from 'vitest';
import { dashboardRows, zonedToEpoch, type RundownItem, type RunState } from './index.js';

const item = (uid: string, seconds: number): RundownItem => ({
  uid,
  typeId: 'titre',
  title: uid,
  durationSeconds: seconds,
  notes: '',
  scriptId: null,
  script: null,
  artist: '',
  year: null,
  introSeconds: null,
  tags: [],
  cuttable: false,
});

const rundown = {
  id: 7,
  airDate: '2026-12-21',
  startTime: '10:00:00',
  items: [item('a', 600), item('b', 300), item('c', 300), item('d', 600)],
};
const tz = 'Europe/Paris';
const at = (hms: string) => zonedToEpoch(`2026-12-21 ${hms}`, tz)!;
const states = (v: ReturnType<typeof dashboardRows>) => v.rows.map((r) => r.state);

describe('tableau de bord : ligne en cours', () => {
  it("avant l'émission : la première ligne est la prochaine", () => {
    const v = dashboardRows({
      rundown,
      run: null,
      automationRef: null,
      now: at('09:30:00'),
      timezone: tz,
    });
    expect(v.tracking).toBe('none');
    expect(v.currentUid).toBeNull();
    expect(states(v)).toEqual(['next', 'upcoming', 'upcoming', 'upcoming']);
  });

  it("sans connecteur : l'horloge repère la ligne", () => {
    const v = dashboardRows({
      rundown,
      run: null,
      automationRef: null,
      now: at('10:12:00'),
      timezone: tz,
    });
    expect(v.tracking).toBe('clock');
    expect(v.currentUid).toBe('b');
    expect(states(v)).toEqual(['past', 'current', 'next', 'upcoming']);
    expect(v.rows[1]!.startSeconds).toBe(36600);
  });

  it('après la fin : tout est passé', () => {
    const v = dashboardRows({
      rundown,
      run: null,
      automationRef: null,
      now: at('11:00:00'),
      timezone: tz,
    });
    expect(states(v)).toEqual(['past', 'past', 'past', 'past']);
    expect(v.currentUid).toBeNull();
  });

  it('le déroulé prime sur l’horloge et donne les heures réelles', () => {
    const run = {
      id: 1,
      rundownId: 7,
      passages: [
        { uid: 'a', at: at('10:00:20'), source: 'automation' },
        { uid: 'b', at: at('10:10:40'), source: 'automation' },
      ],
    } as unknown as RunState;
    const v = dashboardRows({
      rundown,
      run,
      automationRef: null,
      now: at('10:11:00'),
      timezone: tz,
    });
    expect(v.tracking).toBe('run');
    expect(v.currentUid).toBe('b');
    expect(v.rows[0]!.actualAt).toBe(at('10:00:20'));
    expect(v.rows[2]!.actualAt).toBeNull();
  });

  it("la référence du logiciel d'antenne prime sur tout", () => {
    const v = dashboardRows({
      rundown,
      run: null,
      automationRef: { rundownId: 7, itemId: 'c' },
      now: at('10:01:00'),
      timezone: tz,
    });
    expect(v.tracking).toBe('automation');
    expect(states(v)).toEqual(['past', 'past', 'current', 'next']);
  });

  it("ignore la référence d'un autre conducteur", () => {
    const v = dashboardRows({
      rundown,
      run: null,
      automationRef: { rundownId: 99, itemId: 'c' },
      now: at('10:01:00'),
      timezone: tz,
    });
    expect(v.tracking).toBe('clock');
    expect(v.currentUid).toBe('a');
  });
});
