// The page's side of the computer Whitestone (AiClient), with a fake worker: a promise per
// key, and nothing pressed once it is stopped.

import { describe, expect, it } from 'vitest';
import type { Game } from '../engine/game';
import type { KeyWait } from '../engine/rules/context';
import { StateBlock } from '../engine/state/block';
import type { AiAnswer, AiKey, AiStart } from './ai-player';
import { AiClient, aiSeed } from './ai-client';

/** A worker that keeps what is posted to it, and answers when the test says. */
class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: (AiStart | AiKey)[] = [];
  terminated = false;
  postMessage(m: AiStart | AiKey): void { this.posted.push(m); }
  terminate(): void { this.terminated = true; }
  answer(a: AiAnswer): void { this.onmessage?.({ data: a } as MessageEvent); }
}

const start: AiStart = { kind: 'start', baseOpTable: [4, 5], seed: 99 };
const game = (module: number) => ({ state: new StateBlock(), module, mapTables: {} }) as unknown as Game;
const space: KeyWait = { kind: 'space', screen: 'x', animate: () => {} };

describe('AiClient', () => {
  it('answers resolve in order', async () => {
    const w = new FakeWorker();
    const client = new AiClient(() => w as unknown as Worker, start);
    expect(w.posted[0]).toEqual(start);
    const g = game(4);
    const a = client.key(space, g);
    g.state.poke(0xd000, 7); // (the game goes on: the message holds a copy)
    const b = client.key({ kind: 'menu', title: 'T', options: ['A', 'B'], selected: 0 }, g);
    const [ka, kb] = w.posted.slice(1) as AiKey[];
    expect(ka).toMatchObject({ kind: 'key', module: 4, wait: { kind: 'space', screen: 'x' } });
    expect('animate' in ka!.wait).toBe(false);
    expect(ka!.state[0]).toBe(0);
    expect(kb!.state[0]).toBe(7);
    expect(ka!.id).not.toBe(kb!.id);
    w.answer({ kind: 'key', id: ka!.id, key: 32 });
    w.answer({ kind: 'failed', id: kb!.id, reason: 'no' });
    expect(await a).toEqual({ kind: 'key', id: ka!.id, key: 32 });
    expect(await b).toEqual({ kind: 'failed', id: kb!.id, reason: 'no' });
  });

  it('after stop, a late answer presses nothing', async () => {
    const w = new FakeWorker();
    const client = new AiClient(() => w as unknown as Worker, start);
    const pending = client.key(space, game(4));
    const id = (w.posted[1] as AiKey).id;
    client.stop();
    expect(w.terminated).toBe(true);
    w.answer({ kind: 'key', id, key: 32 }); // (late: ignored)
    await expect(pending).rejects.toThrow('stopped');
    await expect(client.key(space, game(4))).rejects.toThrow('stopped');
    expect(w.posted.length).toBe(2); // nothing posted after stop
  });

  it('a worker that fails to load before any key: every key after is failed, with its reason', async () => {
    const w = new FakeWorker();
    const client = new AiClient(() => w as unknown as Worker, start);
    w.onerror?.({ message: 'no such module' } as ErrorEvent);
    const a = await client.key(space, game(4));
    expect(a).toMatchObject({ kind: 'failed', reason: 'no such module' });
    expect(w.posted.length).toBe(1); // (nothing posted to the dead worker)
  });

  it('the purposes of the last plan, asked of the worker', async () => {
    const w = new FakeWorker();
    const client = new AiClient(() => w as unknown as Worker, start);
    const asked = client.purposes();
    const msg = w.posted[1] as unknown as { kind: string; id: number };
    expect(msg.kind).toBe('purposes');
    w.onmessage?.({ data: { kind: 'purposes', id: msg.id, purposes: [[3, 'garrison']] } } as MessageEvent);
    expect(await asked).toEqual([[3, 'garrison']]);
    client.stop();
    expect(await client.purposes()).toEqual([]);
  });

  it('the seed is the game seed\'s fold, as Game.thinkTime does it', () => {
    expect(aiSeed([0, 0, 0, 0, 0])).toBe([0, 0, 0, 0, 0].reduce((a, b) => (Math.imul(a, 31) + b) >>> 0, 0x9e3779b9));
    expect(aiSeed([1, 2, 3, 4, 5])).not.toBe(aiSeed([1, 2, 3, 4, 6]));
  });
});
