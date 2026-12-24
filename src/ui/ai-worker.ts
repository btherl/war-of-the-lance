// The computer Whitestone's Web Worker: the AI plans for seconds at a time, so it thinks
// here, off the page's thread. The glue only: each message goes to the AiPlayer.

import { type AiAnswer, type AiAskPurposes, type AiKey, AiPlayer, type AiPurposes, type AiStart } from './ai-player';

const scope = self as unknown as { onmessage: ((e: MessageEvent<AiStart | AiKey | AiAskPurposes>) => void) | null; postMessage(m: AiAnswer | AiPurposes): void };
let player: AiPlayer | undefined;

scope.onmessage = (e) => {
  const msg = e.data;
  if (msg.kind === 'start') player = new AiPlayer(msg);
  else if (msg.kind === 'purposes') scope.postMessage({ kind: 'purposes', id: msg.id, purposes: player?.purposes() ?? [] });
  else scope.postMessage(player ? player.answer(msg) : { kind: 'failed', id: msg.id, reason: 'not started' });
};
