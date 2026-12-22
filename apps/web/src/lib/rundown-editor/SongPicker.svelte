<script lang="ts">
  import {
    catalogCopyIsStale,
    formatDuration,
    type AntennaliveCatalogSearch,
    type RadiodjSong,
    type SongChoice,
  } from '@onair-desk/shared';
  import { api, errorCode } from '$lib/api.js';
  import { errorMessage, i18n, t } from '$lib/i18n/index.svelte.js';
  import { formatDate } from '$lib/library.js';
  import type { SongSource } from './items.js';

  /**
   * Résultat affiché : le titre à insérer, sa clé, ses étiquettes et sa note (AntennaLive
   * seulement). La note reste hors de `song` : elle n'est jamais recopiée dans le conducteur.
   */
  interface Entry {
    key: string;
    song: SongChoice;
    tags: string[];
    note: string | null;
  }

  /**
   * Recherche d'un titre pour un élément « titre » d'un conducteur. Le composant est recréé à
   * chaque changement de source (état et recherches en cours repartent de zéro).
   */
  let {
    source,
    onpick,
    onclose,
  }: { source: SongSource; onpick: (song: SongChoice) => void; onclose: () => void } = $props();

  let query = $state('');
  let entries = $state<Entry[] | null>(null);
  /** Date de la copie du catalogue (RFC 3339) ; null avant la première publication. */
  let publishedAt = $state<string | null>(null);
  /** Heure de la dernière réponse : sert à juger si la copie est ancienne. */
  let answeredAt = $state(0);
  let error = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Numéro de la dernière recherche : une réponse plus ancienne arrivée après est ignorée. */
  let seq = 0;

  const fromRadiodj = (s: RadiodjSong): Entry => ({
    key: String(s.id),
    song: {
      title: s.title,
      artist: s.artist,
      year: s.year,
      durationMs: s.durationMs,
      introMs: s.introMs,
    },
    tags: [],
    note: null,
  });

  function search() {
    clearTimeout(timer);
    const q = query.trim();
    // Toute réponse encore attendue devient obsolète.
    const mine = ++seq;
    if (q.length < 2) {
      entries = null;
      error = '';
      return;
    }
    timer = setTimeout(async () => {
      try {
        let found: Entry[];
        if (source === 'antennalive') {
          const res = await api<AntennaliveCatalogSearch>(
            'GET',
            `/api/antennalive/songs?q=${encodeURIComponent(q)}`,
          );
          if (mine !== seq) return;
          publishedAt = res.publishedAt;
          answeredAt = Date.now();
          found = res.tracks.map((tr) => ({
            key: tr.mediaId,
            song: {
              title: tr.title,
              artist: tr.artist,
              year: tr.year,
              durationMs: tr.durationMs,
              introMs: tr.introMs,
            },
            tags: tr.tags,
            note: tr.note,
          }));
        } else {
          const res = await api<RadiodjSong[]>(
            'GET',
            `/api/radiodj/songs?q=${encodeURIComponent(q)}`,
          );
          if (mine !== seq) return;
          found = res.map(fromRadiodj);
        }
        entries = found;
        error = '';
      } catch (e) {
        if (mine === seq) error = errorMessage(errorCode(e));
      }
    }, 300);
  }

  const stale = $derived(
    source === 'antennalive' && entries !== null && catalogCopyIsStale(publishedAt, answeredAt),
  );
  const label = (e: Entry) =>
    `${e.song.artist} — ${e.song.title}${e.song.year !== null ? ` (${e.song.year})` : ''}`;

  $effect(() => () => clearTimeout(timer));
</script>

<div class="picker">
  <div class="row">
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="search"
      autofocus
      placeholder={t(
        source === 'antennalive' ? 'rundowns.item.songSearchCatalog' : 'rundowns.item.songSearch',
      )}
      aria-label={t(
        source === 'antennalive' ? 'rundowns.item.songSearchCatalog' : 'rundowns.item.songSearch',
      )}
      bind:value={query}
      oninput={search}
      maxlength="100"
    />
    <button type="button" onclick={onclose}>{t('rundowns.item.songClose')}</button>
  </div>
  {#if source === 'antennalive' && entries !== null && !error}
    <p class="muted" data-testid="song-copy-date">
      {publishedAt === null
        ? t('rundowns.item.songCopyNone')
        : t('rundowns.item.songCopyDate', { date: formatDate(publishedAt, i18n.locale) })}
    </p>
    {#if stale}
      <p class="warning" role="status" data-testid="song-copy-stale">
        {t('rundowns.item.songCopyStale')}
      </p>
    {/if}
  {/if}
  {#if error}
    <p class="error" role="alert">{error}</p>
  {:else if entries && entries.length === 0}
    <p class="muted">{t('rundowns.item.songNone')}</p>
  {:else if entries}
    <ul>
      {#each entries as entry (entry.key)}
        <li>
          <button type="button" class="song" onclick={() => onpick(entry.song)}>
            <span>
              {label(entry)}
              {#each entry.tags as tag (tag)}<span class="tag">{tag}</span>{/each}
            </span>
            <span class="mono">{formatDuration(Math.round(entry.song.durationMs / 1000))}</span>
          </button>
          {#if entry.note !== null}
            <p class="note" data-testid="song-note">
              <strong>{t('rundowns.item.songNote')}</strong>
              <span>{entry.note}</span>
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.5rem;
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
  }
  .picker input {
    flex: 1;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 14rem;
    overflow-y: auto;
  }
  .song {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    width: 100%;
    text-align: left;
  }
  p {
    margin: 0;
  }
  .tag {
    margin-left: 0.4rem;
    padding: 0 0.35rem;
    border-radius: 4px;
    border: 1px solid var(--border, currentColor);
    font-size: 0.8em;
  }
  .note {
    max-height: 6rem;
    overflow-y: auto;
    margin: 0.15rem 0 0.4rem;
    padding: 0 0.5rem;
    font-size: 0.85em;
  }
  .note span {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .warning {
    font-weight: 600;
  }
</style>
