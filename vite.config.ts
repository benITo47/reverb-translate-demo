import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

import type { TakeInfo } from './src/protocol';
import { checkAdd, FILE_NAME, insertAfter, move, parseList, remove } from './src/takesStore';

// The takes: takes/takes.json lists them in order, each file beside it. Outside public/, so a new take doesn't reload
// the pages; a deleted take moves to takes/deleted/, in case it was a mis-tap.
const DIR = path.resolve('takes');
const LIST = path.join(DIR, 'takes.json');
const read = (): TakeInfo[] => (fs.existsSync(LIST) ? parseList(fs.readFileSync(LIST, 'utf8')) : []);
/** Writes the list whole or not at all: to a file beside it, then renamed over it. */
const write = (takes: TakeInfo[]) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(`${LIST}.tmp`, `${JSON.stringify(takes, null, 2)}\n`);
  fs.renameSync(`${LIST}.tmp`, LIST);
};
const inDir = (file: string) => path.join(DIR, path.basename(file)); // never outside takes/

/** How long a leader stage may go quiet before another may take over; stages answer the control page's every 2 s. */
const LEADER_TIMEOUT = 6000;

type Client = { send(event: string, payload?: unknown): void };

/** Passes the control page's commands to the stage page and the stage's state back, over Vite's own WebSocket, and
 *  keeps the takes: it adds, deletes and reorders them, serves them and takes.json at /takes/, and sends the list to every
 *  page whenever it changes. */
const showcase: Plugin = {
  name: 'showcase',
  configureServer(server) {
    /** A handler that can't take the dev server down: an error is logged, and told to the page that sent the message. */
    const safe =
      <T>(name: string, handle: (data: T, client: Client) => void) =>
      (data: T, client: Client) => {
        try {
          handle(data, client);
        } catch (err) {
          const message = `${name} failed: ${err instanceof Error ? err.message : String(err)}`;
          server.config.logger.error(`[showcase] ${message}`);
          client.send('showcase:problem', message);
        }
      };

    // One stage acts. An armed stage, the one in front of the camera, wins over one that only loaded, and the one armed
    // last wins over the ones before. A leader that stops answering for LEADER_TIMEOUT gives way, so a closed tab
    // can't keep the commands. Commands go to the leader alone, and only its state reaches the control pages, so a
    // second stage left open somewhere neither acts twice nor flickers.
    let leader: { client: Client; armed: boolean; seen: number } | undefined;
    const alive = () => !!leader && Date.now() - leader.seen < LEADER_TIMEOUT;
    const lead = (client: Client, armed: boolean) => (leader = { client, armed, seen: Date.now() });
    server.ws.on('showcase:claim', safe('claim', (data: { armed?: unknown }, client) => {
      const armed = data?.armed === true;
      if (armed || !alive() || !leader!.armed) lead(client, armed);
    }));
    server.ws.on('showcase:state', safe('state', (data: { armed?: unknown }, client) => {
      const armed = data?.armed === true;
      if (leader?.client === client) leader = { client, armed: armed || leader.armed, seen: Date.now() };
      else if (!alive() || (armed && !leader!.armed)) lead(client, armed);
      else return; // another stage: not the one that acts
      server.ws.send('showcase:state', data);
    }));
    server.ws.on('showcase:do', safe('command', (data: { action?: unknown }) => {
      if (alive()) leader!.client.send('showcase:do', data);
      else if (data?.action === 'hello') server.ws.send('showcase:do', data); // any stage may answer, and lead
      // other commands with no stage answering go nowhere: two stages must never both act on one
    }));

    const changed = (takes?: TakeInfo[]) => {
      if (takes) write(takes);
      server.ws.send('showcase:takes', read());
    };
    server.ws.on('showcase:takes:get', safe('takes', () => changed()));
    server.ws.on('showcase:takes:add', safe('adding a take', (data: unknown) => {
      const { take, wav, after } = checkAdd(data);
      const takes = read(); // first, so a broken takes.json stops this before a file is written
      const file = `take-${Date.now()}.wav`;
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(inDir(file), Buffer.from(wav, 'base64'));
      changed(insertAfter(takes, { file, ...take }, after)); // a variant goes right after its original
    }));
    server.ws.on('showcase:takes:delete', safe('deleting a take', (data: { file?: unknown }) => {
      const next = remove(read(), data?.file);
      const file = String(data.file);
      fs.mkdirSync(path.join(DIR, 'deleted'), { recursive: true });
      if (fs.existsSync(inDir(file))) fs.renameSync(inDir(file), path.join(DIR, 'deleted', file));
      changed(next);
    }));
    server.ws.on('showcase:takes:move', safe('moving a take', (data: { file?: unknown; by?: unknown }) => {
      changed(move(read(), data?.file, data?.by));
    }));
    server.middlewares.use('/takes/', (req, res, next) => {
      const name = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\//, '');
      const json = name === 'takes.json';
      if (!(json || FILE_NAME.test(name)) || !fs.existsSync(inDir(name))) return next();
      res.setHeader('Content-Type', json ? 'application/json' : 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(inDir(name))
        .on('error', (err) => res.destroy(err))
        .pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [showcase],
  server: { host: true, watch: { ignored: ['**/takes/**'] } }, // reachable from the production team's device
  build: { target: 'es2022', rollupOptions: { input: ['index.html', 'control.html', 'indicators.html', 'translate.html'] } },
});
