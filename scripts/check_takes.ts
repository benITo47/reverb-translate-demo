/**
 * Checks the takes list's rules (src/takesStore.ts). Fails loudly if one breaks.
 * Usage: node scripts/check_takes.ts
 */
import assert from 'node:assert/strict';

import { checkAdd, insertAfter, move, parseList, remove } from '../src/takesStore.ts';

const take = (file: string) => ({ file, text: `Line ${file}`, seconds: 2.5, voice: 'Polish · Male · standard' });
const files = (list: { file: string }[]) => list.map((t) => t.file);
const list = [take('a.wav'), take('b.wav'), take('c.wav')];

// A variant goes right after its original; with no original, or an unknown one, at the end.
assert.deepEqual(files(insertAfter(list, take('n.wav'), 'a.wav')), ['a.wav', 'n.wav', 'b.wav', 'c.wav']);
assert.deepEqual(files(insertAfter(list, take('n.wav'))), ['a.wav', 'b.wav', 'c.wav', 'n.wav']);
assert.deepEqual(files(insertAfter(list, take('n.wav'), 'gone.wav')), ['a.wav', 'b.wav', 'c.wav', 'n.wav']);

// Moving: one place, never past either end, and only by -1 or 1.
assert.deepEqual(files(move(list, 'b.wav', -1)), ['b.wav', 'a.wav', 'c.wav']);
assert.deepEqual(files(move(list, 'b.wav', 1)), ['a.wav', 'c.wav', 'b.wav']);
assert.deepEqual(files(move(list, 'a.wav', -1)), ['a.wav', 'b.wav', 'c.wav']);
assert.deepEqual(files(move(list, 'c.wav', 1)), ['a.wav', 'b.wav', 'c.wav']);
for (const by of ['1', 2, NaN, undefined]) assert.throws(() => move(list, 'b.wav', by));

// Deleting: only a name a take can have; never a path or an empty name.
assert.deepEqual(files(remove(list, 'b.wav')), ['a.wav', 'c.wav']);
for (const bad of ['', '../x.wav', 'takes.json', 'a/b.wav', 7]) assert.throws(() => remove(list, bad));

// takes.json: a list of valid takes, or an error rather than a guess.
assert.deepEqual(parseList(JSON.stringify(list)), list);
assert.throws(() => parseList('{"file": "a.wav"}'));
assert.throws(() => parseList('[{"file": "a.wav"'));
assert.throws(() => parseList(JSON.stringify([{ ...take('a.wav'), seconds: -1 }])));
assert.throws(() => parseList(JSON.stringify([{ ...take('a.wav'), text: '' }])));

// A new take as a page sends it.
const add = { take: { text: 'Cześć', seconds: 1.2, voice: 'v' }, wav: 'UklGRg==', after: 'a.wav' };
assert.deepEqual(checkAdd(add), add);
assert.throws(() => checkAdd({ ...add, wav: '' }));
assert.throws(() => checkAdd({ ...add, after: 3 }));
assert.throws(() => checkAdd({ ...add, take: { ...add.take, seconds: Infinity } }));
assert.throws(() => checkAdd(null));

// The pace: kept when it's in range, and optional, so takes made before it still load.
assert.equal(parseList(JSON.stringify([{ ...take('a.wav'), speed: 0.9 }]))[0]!.speed, 0.9);
assert.equal('speed' in parseList(JSON.stringify([take('a.wav')]))[0]!, false);
for (const speed of [0, 3, '1', NaN]) assert.throws(() => parseList(JSON.stringify([{ ...take('a.wav'), speed }])));
assert.equal(checkAdd({ ...add, take: { ...add.take, speed: 1.25 } }).take.speed, 1.25);

console.log('takes store: all checks pass');
