/**
 * Migrations SQL, appliquées dans l'ordre. Le numéro de la dernière migration appliquée
 * est stocké dans PRAGMA user_version. Ne jamais modifier une migration déjà livrée :
 * en ajouter une nouvelle.
 */
const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

export const migrations: string[] = [
  /* 1 — socle : comptes, sessions, appareils kiosk, paramètres, journal */ `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT    NOT NULL UNIQUE,
    display_name  TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    role          TEXT    NOT NULL CHECK (role IN ('admin', 'animateur')),
    locale        TEXT    NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr', 'en')),
    is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at    TEXT    NOT NULL DEFAULT ${NOW},
    updated_at    TEXT    NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE sessions (
    id_hash      TEXT    PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at   TEXT    NOT NULL DEFAULT ${NOW},
    expires_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user_id ON sessions (user_id);

  CREATE TABLE devices (
    id           INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL,
    token_hash   TEXT    NOT NULL UNIQUE,
    created_at   TEXT    NOT NULL DEFAULT ${NOW},
    last_seen_at TEXT,
    revoked_at   TEXT
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE audit_log (
    id         INTEGER PRIMARY KEY,
    at         TEXT    NOT NULL DEFAULT ${NOW},
    actor_type TEXT    NOT NULL CHECK (actor_type IN ('user', 'device', 'system', 'anonymous')),
    actor_id   INTEGER,
    action     TEXT    NOT NULL,
    details    TEXT
  );
  CREATE INDEX audit_log_at ON audit_log (at);
  `,

  /* 2 — scripts : dossiers, scripts, historique, recherche plein texte, prompteur */ `
  CREATE TABLE folders (
    id         INTEGER PRIMARY KEY,
    owner_id   INTEGER REFERENCES users (id) ON DELETE RESTRICT,
    parent_id  INTEGER REFERENCES folders (id) ON DELETE RESTRICT,
    name       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT ${NOW},
    updated_at TEXT    NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX folders_owner_parent ON folders (owner_id, parent_id);

  CREATE TABLE scripts (
    id           INTEGER PRIMARY KEY,
    owner_id     INTEGER REFERENCES users (id) ON DELETE RESTRICT,
    folder_id    INTEGER REFERENCES folders (id) ON DELETE SET NULL,
    title        TEXT    NOT NULL,
    content      TEXT    NOT NULL,
    content_text TEXT    NOT NULL DEFAULT '',
    word_count   INTEGER NOT NULL DEFAULT 0,
    speed_wpm    INTEGER NOT NULL,
    version      INTEGER NOT NULL DEFAULT 1,
    created_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
    updated_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
    created_at   TEXT    NOT NULL DEFAULT ${NOW},
    updated_at   TEXT    NOT NULL DEFAULT ${NOW},
    deleted_at   TEXT,
    deleted_by   INTEGER REFERENCES users (id) ON DELETE SET NULL
  );
  CREATE INDEX scripts_owner_folder ON scripts (owner_id, folder_id);
  CREATE INDEX scripts_deleted_at ON scripts (deleted_at);

  CREATE TABLE script_revisions (
    id         INTEGER PRIMARY KEY,
    script_id  INTEGER NOT NULL REFERENCES scripts (id) ON DELETE CASCADE,
    version    INTEGER NOT NULL,
    title      TEXT    NOT NULL,
    content    TEXT    NOT NULL,
    word_count INTEGER NOT NULL,
    saved_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
    saved_at   TEXT    NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX script_revisions_script ON script_revisions (script_id, id);

  -- Recherche plein texte, insensible à la casse et aux accents.
  CREATE VIRTUAL TABLE scripts_fts USING fts5 (
    title, content_text,
    content = 'scripts', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER scripts_fts_insert AFTER INSERT ON scripts BEGIN
    INSERT INTO scripts_fts (rowid, title, content_text) VALUES (new.id, new.title, new.content_text);
  END;
  CREATE TRIGGER scripts_fts_delete AFTER DELETE ON scripts BEGIN
    INSERT INTO scripts_fts (scripts_fts, rowid, title, content_text)
      VALUES ('delete', old.id, old.title, old.content_text);
  END;
  CREATE TRIGGER scripts_fts_update AFTER UPDATE OF title, content_text ON scripts BEGIN
    INSERT INTO scripts_fts (scripts_fts, rowid, title, content_text)
      VALUES ('delete', old.id, old.title, old.content_text);
    INSERT INTO scripts_fts (rowid, title, content_text) VALUES (new.id, new.title, new.content_text);
  END;

  -- Script affiché sur l'écran studio (une seule ligne). La copie (snapshot) permet de
  -- continuer à l'afficher même s'il est supprimé.
  CREATE TABLE prompter_state (
    id        INTEGER PRIMARY KEY CHECK (id = 1),
    script_id INTEGER REFERENCES scripts (id) ON DELETE SET NULL,
    snapshot  TEXT,
    deleted   INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    sent_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
    sent_at   TEXT
  );
  INSERT INTO prompter_state (id) VALUES (1);
  `,
  /* 3 — écran studio : un écran kiosk peut choisir le script affiché */ `
  ALTER TABLE prompter_state ADD COLUMN sent_by_device INTEGER REFERENCES devices (id) ON DELETE SET NULL;
  `,
  /* 4 — conducteurs ; durée des repères des scripts */ `
  -- Durée cumulée des repères (jingles, sons…). Seuls les repères portent une clé
  -- « seconds » dans le contenu : les scripts existants sont remplis directement.
  ALTER TABLE scripts ADD COLUMN cue_seconds INTEGER NOT NULL DEFAULT 0;
  UPDATE scripts SET cue_seconds = COALESCE(
    (SELECT SUM(j.value) FROM json_tree(scripts.content) j
      WHERE j.key = 'seconds' AND j.type = 'integer'), 0);

  CREATE TABLE rundowns (
    id         INTEGER PRIMARY KEY,
    owner_id   INTEGER REFERENCES users (id) ON DELETE RESTRICT,
    title      TEXT    NOT NULL,
    air_date   TEXT    NOT NULL,
    start_time TEXT    NOT NULL,
    version    INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
    created_at TEXT    NOT NULL DEFAULT ${NOW},
    updated_at TEXT    NOT NULL DEFAULT ${NOW},
    deleted_at TEXT,
    deleted_by INTEGER REFERENCES users (id) ON DELETE SET NULL
  );
  CREATE INDEX rundowns_air_date ON rundowns (air_date);
  CREATE INDEX rundowns_deleted_at ON rundowns (deleted_at);

  -- Éléments d'un conducteur, dans l'ordre de « position ». L'uid est stable : il survit
  -- aux réordonnancements et sert à désigner l'élément affiché sur l'écran studio.
  CREATE TABLE rundown_items (
    rundown_id       INTEGER NOT NULL REFERENCES rundowns (id) ON DELETE CASCADE,
    uid              TEXT    NOT NULL,
    position         INTEGER NOT NULL,
    type_id          TEXT    NOT NULL,
    title            TEXT    NOT NULL,
    duration_seconds INTEGER,
    notes            TEXT    NOT NULL DEFAULT '',
    script_id        INTEGER REFERENCES scripts (id) ON DELETE SET NULL,
    PRIMARY KEY (rundown_id, uid)
  );
  CREATE INDEX rundown_items_script ON rundown_items (script_id);

  -- Écran studio : conducteur suivi et élément en cours (copie du conducteur, sans le
  -- contenu des scripts, pour ne jamais afficher d'écran blanc).
  ALTER TABLE prompter_state ADD COLUMN rundown_id INTEGER REFERENCES rundowns (id) ON DELETE SET NULL;
  ALTER TABLE prompter_state ADD COLUMN item_uid TEXT;
  ALTER TABLE prompter_state ADD COLUMN rundown_snapshot TEXT;
  `,
  /* 5 — modèles d'émission récurrente ; logo de la station */ `
  CREATE TABLE rundown_templates (
    id          INTEGER PRIMARY KEY,
    owner_id    INTEGER REFERENCES users (id) ON DELETE RESTRICT,
    title       TEXT    NOT NULL,
    start_time  TEXT    NOT NULL,
    -- Jours de diffusion : bit 0 = lundi … bit 6 = dimanche.
    days        INTEGER NOT NULL CHECK (days BETWEEN 1 AND 127),
    valid_from  TEXT,
    valid_until TEXT,
    active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    version     INTEGER NOT NULL DEFAULT 1,
    created_by  INTEGER REFERENCES users (id) ON DELETE SET NULL,
    updated_by  INTEGER REFERENCES users (id) ON DELETE SET NULL,
    created_at  TEXT    NOT NULL DEFAULT ${NOW},
    updated_at  TEXT    NOT NULL DEFAULT ${NOW},
    deleted_at  TEXT,
    deleted_by  INTEGER REFERENCES users (id) ON DELETE SET NULL
  );
  CREATE INDEX rundown_templates_deleted_at ON rundown_templates (deleted_at);

  CREATE TABLE rundown_template_items (
    template_id      INTEGER NOT NULL REFERENCES rundown_templates (id) ON DELETE CASCADE,
    uid              TEXT    NOT NULL,
    position         INTEGER NOT NULL,
    type_id          TEXT    NOT NULL,
    title            TEXT    NOT NULL,
    duration_seconds INTEGER,
    notes            TEXT    NOT NULL DEFAULT '',
    script_id        INTEGER REFERENCES scripts (id) ON DELETE SET NULL,
    PRIMARY KEY (template_id, uid)
  );
  CREATE INDEX rundown_template_items_script ON rundown_template_items (script_id);

  -- Dates sans émission : une date seule a un début et une fin identiques.
  CREATE TABLE rundown_template_exclusions (
    id          INTEGER PRIMARY KEY,
    template_id INTEGER NOT NULL REFERENCES rundown_templates (id) ON DELETE CASCADE,
    start_date  TEXT    NOT NULL,
    end_date    TEXT    NOT NULL,
    label       TEXT    NOT NULL DEFAULT ''
  );
  CREATE INDEX rundown_template_exclusions_template ON rundown_template_exclusions (template_id);

  -- Conducteur créé depuis un modèle : un seul par modèle et par date d'origine, même s'il
  -- a été déplacé ou mis à la corbeille depuis (ni doublon, ni résurrection).
  ALTER TABLE rundowns ADD COLUMN template_id INTEGER
    REFERENCES rundown_templates (id) ON DELETE SET NULL;
  ALTER TABLE rundowns ADD COLUMN template_date TEXT;
  CREATE UNIQUE INDEX rundowns_template_date ON rundowns (template_id, template_date);

  CREATE TABLE station_logo (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    data       BLOB    NOT NULL,
    mime       TEXT    NOT NULL,
    hash       TEXT    NOT NULL,
    updated_at TEXT    NOT NULL DEFAULT ${NOW}
  );
  `,
  /* 6 — socle antenne : studios, prompteur par studio, journal d'audit complété */ `
  CREATE TABLE studios (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT ${NOW},
    updated_at TEXT    NOT NULL DEFAULT ${NOW}
  );
  INSERT INTO studios (id, name) VALUES (1, 'Studio');

  -- Studio de l'écran (null : studio par défaut). SQLite n'accepte pas ici de valeur par
  -- défaut non nulle sur une colonne liée : les écrans existants sont rattachés ci-dessous.
  ALTER TABLE devices ADD COLUMN studio_id INTEGER REFERENCES studios (id) ON DELETE SET NULL;
  UPDATE devices SET studio_id = 1;

  -- Prompteur : une ligne par studio au lieu d'une ligne unique (données reprises).
  CREATE TABLE prompter_studio (
    studio_id        INTEGER PRIMARY KEY REFERENCES studios (id) ON DELETE CASCADE,
    script_id        INTEGER REFERENCES scripts (id) ON DELETE SET NULL,
    snapshot         TEXT,
    deleted          INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    sent_by          INTEGER REFERENCES users (id) ON DELETE SET NULL,
    sent_by_device   INTEGER REFERENCES devices (id) ON DELETE SET NULL,
    sent_at          TEXT,
    rundown_id       INTEGER REFERENCES rundowns (id) ON DELETE SET NULL,
    item_uid         TEXT,
    rundown_snapshot TEXT
  );
  INSERT INTO prompter_studio (studio_id, script_id, snapshot, deleted, sent_by, sent_by_device,
                               sent_at, rundown_id, item_uid, rundown_snapshot)
    SELECT 1, script_id, snapshot, deleted, sent_by, sent_by_device, sent_at, rundown_id,
           item_uid, rundown_snapshot
      FROM prompter_state;
  DROP TABLE prompter_state;
  ALTER TABLE prompter_studio RENAME TO prompter_state;

  -- Journal : catégorie (filtres, future main courante), nom figé de l'auteur, studio.
  ALTER TABLE audit_log ADD COLUMN category TEXT NOT NULL DEFAULT 'systeme'
    CHECK (category IN ('securite', 'contenu', 'antenne', 'regie', 'systeme'));
  ALTER TABLE audit_log ADD COLUMN actor_name TEXT;
  ALTER TABLE audit_log ADD COLUMN studio_id INTEGER REFERENCES studios (id) ON DELETE SET NULL;
  UPDATE audit_log SET category = CASE
      WHEN action LIKE 'auth.%' OR action LIKE 'setup.%' OR action LIKE 'user.%'
        OR action LIKE 'device.%' THEN 'securite'
      WHEN action LIKE 'script.%' OR action LIKE 'rundown.%' OR action LIKE 'template.%'
        THEN 'contenu'
      WHEN action LIKE 'prompter.%' THEN 'antenne'
      ELSE 'systeme'
    END;
  UPDATE audit_log SET actor_name = (SELECT display_name FROM users WHERE id = audit_log.actor_id)
   WHERE actor_type = 'user';
  UPDATE audit_log SET actor_name = (SELECT name FROM devices WHERE id = audit_log.actor_id)
   WHERE actor_type = 'device';
  CREATE INDEX audit_log_category_at ON audit_log (category, at);
  `,
  /* 7 — RadioDJ : jeton du plugin (connecteur entrant), stocké haché */ `
  CREATE TABLE connector_tokens (
    connector  TEXT PRIMARY KEY CHECK (connector IN ('radiodj')),
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  `,
  /* 8 — conducteur enrichi : artiste, année, intro, étiquettes, élément à couper ; notes */ `
  -- Étiquettes : tableau JSON d'identifiants des paramètres.
  ALTER TABLE rundown_items ADD COLUMN artist TEXT NOT NULL DEFAULT '';
  ALTER TABLE rundown_items ADD COLUMN year INTEGER;
  ALTER TABLE rundown_items ADD COLUMN intro_seconds INTEGER;
  ALTER TABLE rundown_items ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE rundown_items ADD COLUMN cuttable INTEGER NOT NULL DEFAULT 0 CHECK (cuttable IN (0, 1));
  ALTER TABLE rundown_template_items ADD COLUMN artist TEXT NOT NULL DEFAULT '';
  ALTER TABLE rundown_template_items ADD COLUMN year INTEGER;
  ALTER TABLE rundown_template_items ADD COLUMN intro_seconds INTEGER;
  ALTER TABLE rundown_template_items ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE rundown_template_items ADD COLUMN cuttable INTEGER NOT NULL DEFAULT 0 CHECK (cuttable IN (0, 1));
  ALTER TABLE rundowns ADD COLUMN notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE rundown_templates ADD COLUMN notes TEXT NOT NULL DEFAULT '';
  `,
  /* 9 — dispositions de l'écran studio, par conducteur et par modèle (null : par défaut) */ `
  ALTER TABLE rundowns ADD COLUMN layout TEXT
    CHECK (layout IS NULL OR layout IN ('solo', 'regie', 'interview'));
  ALTER TABLE rundown_templates ADD COLUMN layout TEXT
    CHECK (layout IS NULL OR layout IN ('solo', 'regie', 'interview'));
  `,
  /* 10 — On Air (état par studio), dernière météo, jeton On Air */ `
  CREATE TABLE onair_state (
    studio_id        INTEGER PRIMARY KEY REFERENCES studios (id) ON DELETE CASCADE,
    on_air           INTEGER NOT NULL DEFAULT 0 CHECK (on_air IN (0, 1)),
    since            INTEGER,
    source           TEXT CHECK (source IS NULL OR source IN ('http', 'manual')),
    last_duration_ms INTEGER
  );

  -- Dernière météo obtenue : affichée pendant une panne, et au redémarrage.
  CREATE TABLE weather_cache (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    location   TEXT    NOT NULL,
    data       TEXT    NOT NULL,
    updated_at INTEGER NOT NULL
  );

  -- Jetons des connecteurs entrants : la contrainte accepte désormais « onair » (données reprises).
  CREATE TABLE connector_tokens_new (
    connector  TEXT PRIMARY KEY CHECK (connector IN ('radiodj', 'onair')),
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  INSERT INTO connector_tokens_new (connector, token_hash, created_at)
    SELECT connector, token_hash, created_at FROM connector_tokens;
  DROP TABLE connector_tokens;
  ALTER TABLE connector_tokens_new RENAME TO connector_tokens;
  `,
  /* 11 — régie : droit « Réalisateur », message affiché et lignes de duplex par studio */ `
  ALTER TABLE users ADD COLUMN is_director INTEGER NOT NULL DEFAULT 0
    CHECK (is_director IN (0, 1));

  CREATE TABLE studio_regie (
    studio_id  INTEGER PRIMARY KEY REFERENCES studios (id) ON DELETE CASCADE,
    message    TEXT,
    duplex     TEXT    NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  `,
  /* 12 — suivi du temps : heure de fin imposée, déroulés et heures réelles de passage */ `
  ALTER TABLE rundowns ADD COLUMN end_time TEXT;
  ALTER TABLE rundown_templates ADD COLUMN end_time TEXT;

  -- Un passage d'un conducteur à l'antenne (ou en répétition). Heures en ms (horloge serveur).
  CREATE TABLE rundown_runs (
    id         INTEGER PRIMARY KEY,
    rundown_id INTEGER NOT NULL REFERENCES rundowns (id) ON DELETE CASCADE,
    studio_id  INTEGER NOT NULL REFERENCES studios (id) ON DELETE CASCADE,
    rehearsal  INTEGER NOT NULL DEFAULT 0 CHECK (rehearsal IN (0, 1)),
    started_at INTEGER NOT NULL,
    base_at    INTEGER NOT NULL,
    end_at     INTEGER,
    ended_at   INTEGER,
    left_at    INTEGER,
    -- Conducteur figé : titre, éléments actuels, éléments retirés après passage, éléments du début.
    snapshot   TEXT    NOT NULL
  );
  CREATE INDEX rundown_runs_rundown ON rundown_runs (rundown_id, rehearsal);
  CREATE INDEX rundown_runs_active ON rundown_runs (studio_id) WHERE ended_at IS NULL;

  CREATE TABLE rundown_run_items (
    run_id     INTEGER NOT NULL REFERENCES rundown_runs (id) ON DELETE CASCADE,
    uid        TEXT    NOT NULL,
    started_at INTEGER NOT NULL,
    source     TEXT    NOT NULL CHECK (source IN ('screen', 'automation')),
    PRIMARY KEY (run_id, uid)
  );
  `,
  /* 13 — connecteur AntennaLive : jeton entrant « antennalive » (données reprises) */ `
  CREATE TABLE connector_tokens_new (
    connector  TEXT PRIMARY KEY CHECK (connector IN ('radiodj', 'onair', 'antennalive')),
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  INSERT INTO connector_tokens_new (connector, token_hash, created_at)
    SELECT connector, token_hash, created_at FROM connector_tokens;
  DROP TABLE connector_tokens;
  ALTER TABLE connector_tokens_new RENAME TO connector_tokens;
  `,
  /* 14 — AntennaLive v3 : identifiants de ligne jamais réattribués, passages réels par événement */ `
  -- Journal des uid de chaque conducteur. Un uid retiré puis réintroduit reçoit une nouvelle
  -- génération : l'identifiant exposé (uid, puis uid.N) n'est jamais réattribué à une autre ligne.
  CREATE TABLE rundown_item_ids (
    rundown_id INTEGER NOT NULL REFERENCES rundowns (id) ON DELETE CASCADE,
    uid        TEXT    NOT NULL,
    generation INTEGER NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    PRIMARY KEY (rundown_id, uid)
  );
  INSERT INTO rundown_item_ids (rundown_id, uid) SELECT rundown_id, uid FROM rundown_items;

  -- Passages réels remontés par AntennaLive (heure UTC de la première trame audio, en ms).
  -- L'UUID de l'événement est la clé : le contrôle et l'enregistrement sont un seul INSERT.
  CREATE TABLE antennalive_plays (
    event_id    TEXT    PRIMARY KEY,
    rundown_id  INTEGER NOT NULL REFERENCES rundowns (id) ON DELETE CASCADE,
    item_uid    TEXT    NOT NULL,
    generation  INTEGER NOT NULL,
    started_at  INTEGER NOT NULL,
    received_at INTEGER NOT NULL
  );
  CREATE INDEX antennalive_plays_item ON antennalive_plays (rundown_id, item_uid, generation);
  `,
  /* 15 — OAD-09 : copie locale du catalogue de titres publié par AntennaLive */ `
  -- Métadonnées seulement (aucun chemin, fichier audio ni note). Une publication remplace tout le
  -- contenu dans une transaction. Les colonnes *_norm sont sans casse ni accents (recherche
  -- littérale par instr, sans LIKE) ; year_text sert à la recherche d'année par préfixe.
  CREATE TABLE antennalive_catalog (
    media_id    TEXT    PRIMARY KEY,
    title       TEXT    NOT NULL,
    artist      TEXT    NOT NULL,
    year        INTEGER,
    duration_ms INTEGER NOT NULL,
    intro_ms    INTEGER,
    tags        TEXT    NOT NULL,
    title_norm  TEXT    NOT NULL,
    artist_norm TEXT    NOT NULL,
    tags_norm   TEXT    NOT NULL,
    year_text   TEXT
  );
  CREATE INDEX antennalive_catalog_order ON antennalive_catalog (title_norm, artist_norm, media_id);

  -- Une seule ligne, absente tant que rien n'a été publié.
  CREATE TABLE antennalive_catalog_meta (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    published_at TEXT    NOT NULL
  );
  `,
  /* 16 — OAD-14 : note de titre publiée par AntennaLive (catalogue version 2) */ `
  -- Texte brut en lecture seule ; NULL sans note ou après un lot version 1.
  ALTER TABLE antennalive_catalog ADD COLUMN note TEXT;
  `,
];
