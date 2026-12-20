<script lang="ts">
  import { tick, untrack } from 'svelte';
  import {
    alertLevel,
    dashboardRows,
    formatClock,
    formatDuration,
    formatCountdown,
    introRemaining,
    isTimed,
    itemColors,
    nextShow,
    secondsToTime,
    showInProgress,
    trackElapsed,
    trackProgress,
    trackRemaining,
    zonedToEpoch,
    type Rundown,
    type RundownList,
  } from '@onair-desk/shared';
  import { api } from '$lib/api.js';
  import { i18n, t } from '$lib/i18n/index.svelte.js';
  import { LiveLink } from '$lib/live.svelte.js';
  import { formatAirDate } from '$lib/rundowns.js';
  import { logoUrl as logoOf, stationSettings } from '$lib/settings.svelte.js';

  /**
   * Tableau de bord des comptes (voir docs/plan-tableau-de-bord.md) : titre en cours et à venir,
   * conducteur du jour avec la ligne à l'antenne. Lecture seule. Trois niveaux de précision :
   * logiciel d'antenne (connecteur), déroulé d'antenne, puis simple horloge. Sans conducteur,
   * l'état de l'antenne reste affiché seul.
   */
  const link = new LiveLink();
  let now = $state(Date.now());

  const settings = $derived(link.settings ?? stationSettings.value);
  const air = $derived(link.air?.state ?? null);
  const timezone = $derived(settings?.timezone ?? 'Europe/Paris');
  const timeFormat = $derived(settings?.timeFormat ?? '24h');
  const types = $derived(settings?.itemTypes ?? []);
  const tags = $derived(settings?.itemTags ?? []);
  const thresholds = $derived(settings?.trackAlert ?? { soonSeconds: 30, nowSeconds: 10 });
  const logo = $derived(logoOf(settings));
  const clock = (ms: number) => formatClock(new Date(ms), timezone, timeFormat);

  // ---- Préférences d'affichage (conservées dans le navigateur) ----------------------------
  const PREFS = 'onairdesk.dashboard';
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(PREFS) ?? '{}') as {
        hidden?: string[];
        contrast?: boolean;
      };
    } catch {
      return {};
    }
  })();
  let hidden = $state<string[]>(saved.hidden ?? []);
  let contrast = $state(saved.contrast === true);
  $effect(() => {
    localStorage.setItem(PREFS, JSON.stringify({ hidden, contrast }));
  });

  let follow = $state(true);
  let query = $state('');
  let date = $state<string | null>(null);
  let manualId = $state<number | null>(null);
  let pastShown = $state(5);
  let nextShown = $state(30);
  let fullscreen = $state(false);

  // ---- Conducteurs du jour ---------------------------------------------------------------
  let list = $state<RundownList | null>(null);
  let rundown = $state<Rundown | null>(null);
  let loadFailed = $state(false);

  const byStart = (a: { startTime: string }, b: { startTime: string }) =>
    a.startTime.localeCompare(b.startTime);
  const day = $derived(
    list ? list.rundowns.filter((r) => r.airDate === (date ?? list!.today)).sort(byStart) : [],
  );
  /** Conducteur désigné par le logiciel d'antenne (AntennaLive v3), s'il est de ce jour. */
  const automationRef = $derived(air?.nowPlaying?.rundownItem ?? null);
  const targetId = $derived.by((): number | null => {
    if (manualId !== null && day.some((r) => r.id === manualId)) return manualId;
    if (automationRef) {
      const id = Number(automationRef.rundownId);
      if (day.some((r) => r.id === id)) return id;
    }
    const live = showInProgress(day, now, timezone) ?? nextShow(day, now, timezone)?.show;
    return (live ?? day[day.length - 1])?.id ?? null;
  });

  async function loadList() {
    try {
      list = await api<RundownList>('GET', '/api/rundowns');
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  async function loadRundown(id: number | null) {
    if (id === null) {
      rundown = null;
      return;
    }
    try {
      rundown = await api<Rundown>('GET', `/api/rundowns/${id}`);
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  $effect(() => {
    const id = targetId;
    untrack(() => void loadRundown(id));
  });

  function resync() {
    follow = true;
    manualId = null;
    date = null;
    void loadList();
    void loadRundown(targetId);
    void scrollToCurrent(true);
  }

  // ---- Cycle de vie : liaison temps réel, horloge, rafraîchissement -----------------------
  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      now = link.now();
      timer = setTimeout(step, 1000 - (now % 1000) + 5);
    };
    const onFullscreen = () => (fullscreen = document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onFullscreen);
    untrack(() => {
      link.start();
      step();
      void loadList();
    });
    // Le conducteur change peu : relecture toutes les 30 s (ajouts de la régie, durées).
    const refresh = setInterval(() => {
      void loadList();
      if (targetId !== null) void loadRundown(targetId);
    }, 30_000);
    return () => {
      clearTimeout(timer);
      clearInterval(refresh);
      document.removeEventListener('fullscreenchange', onFullscreen);
      link.stop();
    };
  });

  // ---- Lignes du conducteur --------------------------------------------------------------
  const view = $derived(
    rundown
      ? dashboardRows({
          rundown,
          run: air?.run ?? null,
          automationRef,
          now,
          timezone,
        })
      : null,
  );

  const normalize = (v: string) =>
    v
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const needle = $derived(normalize(query.trim()));
  const visible = $derived.by(() => {
    if (!rundown || !view) return [];
    const rows = rundown.items.map((item, i) => ({ item, row: view.rows[i]! }));
    return rows.filter(
      ({ item }) =>
        !hidden.includes(item.typeId) &&
        (needle === '' || normalize(`${item.title} ${item.artist}`).includes(needle)),
    );
  });
  /** Fenêtre autour de l'antenne (avec une recherche, tout ce qui correspond est affiché). */
  const window = $derived.by(() => {
    const all = visible;
    if (needle !== '') return { rows: all, before: 0, after: 0 };
    let anchor = all.findIndex(({ row }) => row.state === 'current' || row.state === 'next');
    if (anchor < 0) anchor = all.every(({ row }) => row.state === 'past') ? all.length : 0;
    const from = Math.max(0, anchor - pastShown);
    const to = Math.min(all.length, anchor + nextShown + 1);
    return { rows: all.slice(from, to), before: from, after: all.length - to };
  });

  let scroller = $state<HTMLElement | null>(null);
  async function scrollToCurrent(force = false) {
    if (!follow && !force) return;
    await tick();
    const el = scroller?.querySelector<HTMLElement>('[data-current]');
    if (!el || !scroller) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({
      top: el.offsetTop - scroller.clientHeight / 2 + el.clientHeight / 2,
      behavior: reduce ? 'auto' : 'smooth',
    });
  }
  $effect(() => {
    void view?.currentUid;
    void window.rows.length;
    untrack(() => void scrollToCurrent());
  });

  // ---- Bandeau antenne -------------------------------------------------------------------
  interface Band {
    title: string;
    artist: string;
    elapsedMs: number | null;
    durationMs: number | null;
    remainingMs: number | null;
    introMs: number | null;
    progress: number;
  }
  const rowAt = (offset: number) => {
    if (!rundown || !view) return null;
    const i = view.rows.findIndex((r) => r.state === 'current');
    const k =
      i < 0 ? (offset > 0 ? view.rows.findIndex((r) => r.state === 'next') : -1) : i + offset;
    const item = rundown.items[k];
    return item ? { item, row: view.rows[k]! } : null;
  };
  /** Heure de début (horloge serveur) d'une ligne : réelle si pointée, sinon prévue. */
  function rowStart(row: { startSeconds: number; actualAt: number | null }): number | null {
    if (row.actualAt !== null) return row.actualAt;
    if (!rundown) return null;
    const base = zonedToEpoch(`${rundown.airDate} ${rundown.startTime}`, timezone);
    return base === null
      ? null
      : base + (row.startSeconds - (view!.rows[0]?.startSeconds ?? 0)) * 1000;
  }

  const band = $derived.by((): Band | null => {
    const np = air?.nowPlaying;
    if (np) {
      const timed = isTimed(np);
      return {
        title: np.title,
        artist: np.artist,
        elapsedMs: timed ? trackElapsed(np, now) : null,
        durationMs: timed ? np.durationMs : null,
        remainingMs: timed ? trackRemaining(np, now) : null,
        introMs: timed ? introRemaining(np, now) : null,
        progress: timed ? trackProgress(np, now) : 0,
      };
    }
    const cur = rowAt(0);
    if (!cur || view?.tracking === 'none') return null;
    const start = rowStart(cur.row);
    const duration = cur.row.durationSeconds * 1000;
    if (start === null || duration <= 0) {
      return {
        title: cur.item.title,
        artist: cur.item.artist,
        elapsedMs: null,
        durationMs: null,
        remainingMs: null,
        introMs: null,
        progress: 0,
      };
    }
    const elapsed = Math.min(duration, Math.max(0, now - start));
    return {
      title: cur.item.title,
      artist: cur.item.artist,
      elapsedMs: elapsed,
      durationMs: duration,
      remainingMs: duration - elapsed,
      introMs: null,
      progress: elapsed / duration,
    };
  });
  const level = $derived(
    band?.remainingMs != null ? alertLevel(band.remainingMs, thresholds) : 'none',
  );
  const previous = $derived(rowAt(-1));
  const upcoming = $derived.by(() => {
    const n = air?.next;
    if (n) return { title: n.title, artist: n.artist, ms: n.durationMs, at: null as number | null };
    const r = rowAt(1);
    if (!r) return null;
    return {
      title: r.item.title,
      artist: r.item.artist,
      ms: r.row.durationSeconds * 1000,
      at: rowStart(r.row),
    };
  });

  const noConnector = $derived(
    air !== null && air.source.id === 'none' && settings?.automationSource === 'none',
  );
  const sourceError = $derived(air?.source.state === 'error');

  function toggleHidden(typeId: string) {
    hidden = hidden.includes(typeId) ? hidden.filter((h) => h !== typeId) : [...hidden, typeId];
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }
  const dur = (s: number) => formatDuration(s);
</script>

<svelte:head><title>{t('dashboard.title')}</title></svelte:head>

<div class="dash" class:hc={contrast} data-testid="dashboard">
  <aside class="side">
    <section class="panel">
      <h3>{t('dashboard.date')}</h3>
      <input
        type="date"
        value={date ?? list?.today ?? ''}
        onchange={(e) => {
          date = e.currentTarget.value || null;
          manualId = null;
        }}
      />
      {#if day.length > 1}
        <select
          aria-label={t('dashboard.rundown')}
          value={targetId}
          onchange={(e) => {
            manualId = Number(e.currentTarget.value);
            follow = false;
          }}
        >
          {#each day as r (r.id)}
            <option value={r.id}>{r.startTime.slice(0, 5)} · {r.title}</option>
          {/each}
        </select>
      {/if}
    </section>

    <section class="panel">
      <h3>{t('dashboard.search')}</h3>
      <input type="search" bind:value={query} placeholder={t('dashboard.searchPlaceholder')} />
    </section>

    <section class="panel">
      <h3>{t('dashboard.display')}</h3>
      <label class="switch">
        <input type="checkbox" bind:checked={follow} data-testid="follow" />
        {t('dashboard.follow')}
      </label>
      <button type="button" onclick={resync} data-testid="resync">{t('dashboard.resync')}</button>
    </section>

    <section class="panel">
      <h3>
        {t('dashboard.filters')}
        {#if hidden.length > 0}
          <button type="button" class="link" onclick={() => (hidden = [])}
            >{t('dashboard.filtersAll')}</button
          >
        {/if}
      </h3>
      <div class="chips">
        {#each types as type (type.id)}
          {@const c = itemColors(types, type.id)}
          <button
            type="button"
            class="chip"
            class:off={hidden.includes(type.id)}
            aria-pressed={!hidden.includes(type.id)}
            style:--chip={c.bg}
            onclick={() => toggleHidden(type.id)}>{type.label}</button
          >
        {/each}
      </div>
    </section>

    {#if settings?.listenStreamUrl}
      <section class="panel" data-testid="listen">
        <h3>{t('dashboard.listen')}</h3>
        <!-- Flux de la station (Icecast…), chargé seulement à la lecture. -->
        <audio controls preload="none" src={settings.listenStreamUrl}></audio>
      </section>
    {/if}
  </aside>

  <section class="main">
    <header class="top">
      <div class="brand">
        {#if logo}<img src={logo} alt="" />{/if}
        <div>
          <strong>{t('dashboard.title')}</strong>
          <span class="muted">{t('dashboard.subtitle')}</span>
        </div>
      </div>
      <div class="tools">
        <button type="button" onclick={toggleFullscreen} aria-pressed={fullscreen}
          >{t('dashboard.fullscreen')}</button
        >
        <button type="button" onclick={() => (contrast = !contrast)} aria-pressed={contrast}
          >{t('dashboard.contrast')}</button
        >
        <span class="clock mono" data-testid="dash-clock">{clock(now)}</span>
      </div>
    </header>

    {#if link.state === 'offline' || link.state === 'connecting'}
      <p class="note warn" role="status">{t('dashboard.offline')}</p>
    {:else if sourceError}
      <p class="note warn" role="status" data-testid="source-error">{t('dashboard.sourceError')}</p>
    {:else if noConnector}
      <p class="note" role="status" data-testid="no-connector">{t('dashboard.noConnector')}</p>
    {/if}

    {#if previous}
      <div class="prev" data-testid="prev">
        <span class="label">{t('dashboard.previous')}</span>
        {previous.item.title}{#if previous.item.artist}<span class="muted"
            >{` · ${previous.item.artist}`}</span
          >{/if}
      </div>
    {/if}

    <div class="band" data-testid="band">
      <div class="label">{t('dashboard.onAir')}</div>
      {#if band}
        <div class="now">
          <div class="names">
            <div class="title" data-testid="now-title">{band.title}</div>
            {#if band.artist}<div class="artist">{band.artist}</div>{/if}
            {#if band.introMs !== null && band.introMs > 0}
              <div class="intro mono" data-testid="intro-left">
                {t('studio.introLeft', { time: formatCountdown(band.introMs) })}
              </div>
            {/if}
          </div>
          {#if band.remainingMs !== null && band.durationMs !== null && band.elapsedMs !== null}
            <div class="remaining {level}" data-level={level}>
              <span class="label">{t('dashboard.remaining')}</span>
              <span class="big mono" data-testid="remaining"
                >{formatCountdown(band.remainingMs)}</span
              >
            </div>
            <div class="times mono">
              {formatCountdown(band.elapsedMs)} / {formatCountdown(band.durationMs)}
            </div>
          {/if}
        </div>
        {#if band.durationMs !== null}
          <div
            class="bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(band.progress * 100)}
          >
            <span class="fill {level}" style:transform="scaleX({band.progress})"></span>
          </div>
        {/if}
      {:else}
        <div class="empty">{t('dashboard.nothingOnAir')}</div>
      {/if}
    </div>

    <div class="upnext" data-testid="upnext">
      <span class="label">{t('dashboard.next')}</span>
      {#if upcoming}
        <strong>{upcoming.title}</strong>{#if upcoming.artist}<span class="muted"
            >{` · ${upcoming.artist}`}</span
          >{/if}
        <span class="mono muted">
          {dur(
            Math.round(upcoming.ms / 1000),
          )}{#if upcoming.at !== null}{` · ${clock(upcoming.at)}`}{/if}
        </span>
      {:else}
        <span class="muted">—</span>
      {/if}
    </div>

    {#if rundown && view}
      <div class="table" data-testid="table">
        <div class="thead">
          <span>{t('dashboard.col.time')}</span>
          <span>{t('dashboard.col.duration')}</span>
          <span>{t('dashboard.col.title')}</span>
          <span class="state">{t('dashboard.col.state')}</span>
        </div>
        <div class="rows" bind:this={scroller}>
          {#if window.before > 0}
            <button type="button" class="more" onclick={() => (pastShown += 20)}>
              {t('dashboard.loadPrevious', { n: window.before })}
            </button>
          {/if}
          {#each window.rows as { item, row } (item.uid)}
            {@const c = itemColors(types, item.typeId)}
            <div
              class="row {row.state}"
              style:--type-bg={c.bg}
              style:--type-fg={c.fg}
              data-uid={item.uid}
              data-state={row.state}
              data-current={row.state === 'current' || undefined}
            >
              <span class="mono time">
                {secondsToTime(row.startSeconds)}
                {#if row.actualAt !== null}<small
                    >{t('timing.actual', { time: clock(row.actualAt) })}</small
                  >{/if}
              </span>
              <span class="mono">{dur(row.durationSeconds)}</span>
              <span class="name">
                {item.title}{#if item.artist}<span class="artist">{` · ${item.artist}`}</span>{/if}
                {#each item.tags as tagId (tagId)}
                  {@const tc = itemColors(tags, tagId)}
                  <span class="tag" style:background-color={tc.bg} style:color={tc.fg}
                    >{tags.find((x) => x.id === tagId)?.label ?? tagId}</span
                  >
                {/each}
              </span>
              <span class="state">
                {#if row.state !== 'upcoming'}
                  <span class="pill {row.state}">{t(`dashboard.state.${row.state}`)}</span>
                {/if}
              </span>
            </div>
          {/each}
          {#if window.after > 0}
            <button type="button" class="more" onclick={() => (nextShown += 20)}>
              {t('dashboard.loadNext', { n: window.after })}
            </button>
          {/if}
          {#if window.rows.length === 0}
            <p class="empty">{t('dashboard.noMatch')}</p>
          {/if}
        </div>
        <div class="tfoot muted">
          {rundown.title} · {formatAirDate(rundown.airDate, i18n.locale)} ·
          {rundown.startTime.slice(0, 5)}
          {#if view.tracking !== 'none'}· {t(`dashboard.tracking.${view.tracking}`)}{/if}
        </div>
      </div>
    {:else if list && !loadFailed}
      <div class="table empty-card" data-testid="no-rundown">
        <p>{t('dashboard.noRundown')}</p>
        <a href="/rundowns">{t('dashboard.createRundown')}</a>
      </div>
    {:else if loadFailed}
      <p class="error" role="alert">{t('error.network')}</p>
    {:else}
      <p class="muted">{t('common.loading')}</p>
    {/if}
  </section>
</div>

<style>
  .dash {
    --panel: linear-gradient(135deg, var(--brand-2, var(--surface)), var(--surface));
    display: grid;
    grid-template-columns: 250px minmax(0, 1fr);
    gap: 1rem;
    align-items: start;
  }
  .dash.hc {
    --text: #fff;
    --muted: #d8d8e0;
    --border: #8a8a98;
  }
  .dash.hc .row {
    font-weight: 700;
  }
  .side,
  .main {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
  }
  .panel,
  .band,
  .prev,
  .upnext,
  .table,
  .top {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .panel {
    padding: 0.75rem 0.9rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  h3 {
    margin: 0;
    font-size: 0.75rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--link, var(--muted));
    display: flex;
    justify-content: space-between;
  }
  .switch {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    font-size: 0.75rem;
    color: var(--link, #85b7eb);
    text-transform: none;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .chip {
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    border: 2px solid var(--chip);
    background: var(--chip);
    color: #fff;
    font-size: 0.85rem;
  }
  .chip.off {
    background: transparent;
    color: var(--muted);
    opacity: 0.7;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.6rem 1rem;
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .brand img {
    height: 36px;
    max-width: 140px;
    object-fit: contain;
  }
  .brand strong {
    display: block;
    font-size: 1.1rem;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .tools button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--accent-text);
  }
  .clock {
    padding: 0.3rem 0.8rem;
    border-radius: 8px;
    background: var(--surface-2);
    font-size: 1.1rem;
  }
  .note {
    margin: 0;
    padding: 0.5rem 1rem;
    border-radius: 8px;
    background: var(--surface-2);
    color: var(--muted);
    font-size: 0.9rem;
  }
  .note.warn {
    color: var(--warn);
  }
  .label {
    font-size: 0.7rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--link, var(--muted));
    font-weight: 700;
  }
  .prev,
  .upnext {
    padding: 0.5rem 1rem;
    display: flex;
    gap: 0.75rem;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .band {
    padding: 0.9rem 1.2rem;
    border-left: 5px solid var(--danger);
  }
  .now {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.25rem 1.5rem;
    align-items: center;
  }
  .title {
    font-size: 1.6rem;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .artist {
    font-size: 1.1rem;
    color: var(--muted);
  }
  .intro {
    margin-top: 0.25rem;
    color: var(--ok);
    font-weight: 700;
  }
  .remaining {
    grid-row: 1 / span 2;
    grid-column: 2;
    text-align: center;
    display: flex;
    flex-direction: column;
  }
  .big {
    font-size: 3rem;
    font-weight: 700;
    color: var(--ok);
  }
  .remaining.soon .big {
    color: var(--warn);
  }
  .remaining.now .big {
    color: var(--danger);
  }
  .times {
    grid-column: 1;
    color: var(--muted);
  }
  .bar {
    height: 10px;
    margin-top: 0.7rem;
    background: var(--surface-2);
    border-radius: 999px;
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    width: 100%;
    transform-origin: left;
    background: var(--ok);
  }
  .fill.soon {
    background: var(--warn);
  }
  .fill.now {
    background: var(--danger);
  }
  .empty {
    color: var(--muted);
    padding: 0.5rem 0;
  }
  .table {
    overflow: hidden;
  }
  .thead,
  .row {
    display: grid;
    grid-template-columns: 7rem 4.5rem minmax(0, 1fr) 8rem;
    gap: 0.75rem;
    align-items: center;
    padding: 0 1rem;
  }
  .thead {
    padding-top: 0.6rem;
    padding-bottom: 0.4rem;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--link, var(--muted));
    font-weight: 700;
  }
  .rows {
    max-height: max(360px, calc(100vh - 430px));
    overflow-y: auto;
    padding: 0 0.5rem 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .row {
    min-height: 44px;
    border-radius: 8px;
    background: var(--type-bg);
    color: var(--type-fg);
    border: 2px solid transparent;
  }
  .row.past {
    opacity: 0.45;
  }
  .row.current {
    border-color: var(--danger);
    box-shadow: 0 0 0 2px var(--danger);
  }
  .row.next {
    border-color: var(--ok);
  }
  .time small {
    display: block;
    font-size: 0.7rem;
    opacity: 0.85;
  }
  .name {
    overflow-wrap: anywhere;
    font-weight: 600;
  }
  .name .artist {
    color: inherit;
    font-size: inherit;
    font-weight: 400;
    opacity: 0.85;
  }
  .tag {
    margin-left: 0.4rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    font-size: 0.75rem;
    border: 1px solid rgba(255, 255, 255, 0.35);
  }
  .state {
    text-align: right;
  }
  .pill {
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    background: #000a;
    color: #fff;
  }
  .pill.current {
    background: var(--danger);
  }
  .pill.next {
    background: var(--ok);
    color: #000;
  }
  .more {
    border: 1px dashed var(--border);
    background: none;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .tfoot {
    padding: 0.4rem 1rem 0.6rem;
    font-size: 0.85rem;
  }
  .empty-card {
    padding: 2rem;
    text-align: center;
  }
  audio {
    width: 100%;
  }
  @media (max-width: 1000px) {
    .dash {
      grid-template-columns: minmax(0, 1fr);
    }
    .side {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .fill {
      transition: transform 0.4s linear;
    }
  }
</style>
