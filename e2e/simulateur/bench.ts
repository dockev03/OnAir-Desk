import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, type APIRequestContext } from '@playwright/test';
import { FakeAzuracastServer, OFF_AIR } from '../../apps/server/test/azuracast-fixtures.js';
import { TestServer } from '../server.js';

/** Secondes par étape d'un scénario (option `--pas` du simulateur). */
export const STEP = Number(process.env.ONAIRDESK_SIM_PAS ?? 5);

/** Projet du simulateur dans le dépôt AntennaLive désigné par `ANTENNALIVE_DIR`. */
function simulatorProject(): string {
  const root = process.env.ANTENNALIVE_DIR;
  const project = root && path.resolve(root, 'tools/AntennaLiveSimulator');
  if (!project || !fs.existsSync(project)) {
    throw new Error('ANTENNALIVE_DIR doit désigner un clone du dépôt AntennaLive.');
  }
  return project;
}

export function buildSimulator(): void {
  execFileSync('dotnet', ['build', simulatorProject(), '--nologo', '-v', 'quiet'], {
    stdio: 'inherit',
  });
}

/**
 * Instance de TEST jetable : base temporaire, HTTPS avec son autorité interne, AntennaLive en
 * direct et un faux AzuraCast sans titre hors direct (le hors direct est alors visible : plus
 * de titre, écran de veille).
 */
export async function startBench(port: number) {
  const fake = await FakeAzuracastServer.start();
  fake.np = { ...OFF_AIR, now_playing: null, playing_next: null } as unknown as typeof OFF_AIR;
  const caDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-sim-ca-'));
  const caFile = path.join(caDir, 'azuracast.crt');
  fs.writeFileSync(caFile, fake.ca);
  // Journaux complets : le contrôle « pas de jeton dans les journaux » porte sur eux.
  const server = new TestServer(port, { AZURACAST_CA_FILE: caFile, LOG_LEVEL: 'info' }, true);
  await server.start();
  const api = await server.setupAdmin();

  const settings = await api.put('/api/settings', {
    data: {
      azuracast: { url: fake.url, station: 'vichyradio', streamDelaySeconds: 0 },
      airSwitch: {
        enabled: true,
        liveSource: 'antennalive',
        offAirSource: 'azuracast',
        force: 'auto',
      },
    },
  });
  expect(settings.ok(), await settings.text()).toBe(true);
  const token = await postToken(api, '/api/settings/antennalive/token');
  const deviceToken = await postToken(api, '/api/devices', { name: 'Afficheur' });

  return {
    server,
    api,
    studioUrl: `/studio#token=${deviceToken}`,
    simulate: (scenario: 'direct' | 'conducteur') => new Simulation(server, token, scenario),
    async close() {
      await api.dispose();
      await server.dispose();
      await fake.close();
      fs.rmSync(caDir, { recursive: true, force: true });
    },
  };
}

async function postToken(api: APIRequestContext, url: string, data?: object): Promise<string> {
  const res = await api.post(url, { data });
  if (!res.ok()) throw new Error(`${url} : ${res.status()}`);
  return ((await res.json()) as { token: string }).token;
}

/**
 * Un scénario du simulateur. Le jeton ne passe que par son environnement ; sa sortie est
 * masquée avant tout affichage. Les tests avancent au rythme de ses lignes « > commande ».
 */
export class Simulation {
  private readonly proc: ChildProcess;
  private readonly lines: { text: string; at: number }[] = [];
  private cursor = 0;
  private raw = '';
  private code: number | null | undefined;

  constructor(
    private readonly server: TestServer,
    private readonly token: string,
    scenario: 'direct' | 'conducteur',
  ) {
    const args = ['run', '--no-build', '--project', simulatorProject(), '--'];
    args.push('--url', server.url, '--scenario', scenario, '--pas', String(STEP));
    this.proc = spawn('dotnet', args, {
      env: {
        ...process.env,
        ONAIRDESK_SIM_TOKEN: token,
        // Linux : autorité approuvée par ce seul processus, sans toucher au magasin système.
        SSL_CERT_FILE: server.caFile,
      },
      // Groupe de processus à part : `dotnet run` lance un fils, arrêté avec lui.
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let pending = '';
    const collect = (chunk: Buffer) => {
      this.raw += chunk.toString();
      pending += chunk.toString();
      const parts = pending.split(/\r?\n/);
      pending = parts.pop()!;
      for (const text of parts)
        this.lines.push({ text: text.replaceAll(token, '***'), at: Date.now() });
    };
    this.proc.stdout!.on('data', collect);
    this.proc.stderr!.on('data', collect);
    this.proc.once('close', (code) => (this.code = code));
  }

  get output(): string {
    return this.lines.map((l) => l.text).join('\n');
  }

  /** Attend la prochaine commande du scénario ; rend l'heure à laquelle elle a été lancée. */
  async step(command: string): Promise<number> {
    const deadline = Date.now() + STEP * 1000 + 30_000;
    while (Date.now() < deadline) {
      while (this.cursor < this.lines.length) {
        const line = this.lines[this.cursor++]!;
        if (!line.text.startsWith('> ')) continue;
        expect(line.text, this.output).toBe(`> ${command}`);
        return line.at;
      }
      if (this.code !== undefined) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Commande « ${command} » jamais lancée :\n${this.output}`);
  }

  async exitCode(): Promise<number | null> {
    await expect.poll(() => this.code, { timeout: STEP * 1000 + 30_000 }).not.toBeUndefined();
    return this.code!;
  }

  /** Vrai si le jeton figure dans la sortie du simulateur ou les journaux du serveur. */
  leaked(): boolean {
    return this.raw.includes(this.token) || this.server.logs.includes(this.token);
  }

  stop(): void {
    if (this.code === undefined && this.proc.pid) process.kill(-this.proc.pid, 'SIGTERM');
  }
}
