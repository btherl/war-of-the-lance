// A save disk loaded from a file (one from "Download the save disk", or AppleWin's): checked
// before it replaces the one in the browser's storage. No DOM here, so it can be tested alone.

import { RdosSaveDisk } from '../engine/save/save-disk';

const SIZE = 35 * 16 * 256;

const nameOf = (field: Uint8Array) => String.fromCharCode(...field.map((b) => b & 0x7f)).trimEnd();

/**
 * The save disk in `bytes`, with the saved games on it (G stores each as NAME.D1–D3), or why
 * it isn't one: the wrong size, or neither SSI.INIT (G's INIT DISK puts it on every disk it
 * formats) nor a saved game (G saves onto any RDOS disk, formatted by it or not).
 */
export function readSaveDisk(bytes: Uint8Array): { disk: RdosSaveDisk; games: string[] } | { problem: string } {
  if (bytes.length !== SIZE) return { problem: 'it is not a 140 KB disk image (.dsk)' };
  const disk = new RdosSaveDisk(bytes.slice());
  const names = new Set(disk.catalog().map((e) => nameOf(e.name)));
  const games = [...names].filter((n) => n.endsWith('.D1')).map((n) => n.slice(0, -3))
    .filter((g) => names.has(`${g}.D2`) && names.has(`${g}.D3`));
  if (!names.has('SSI.INIT') && !games.length) return { problem: 'it is not a War of the Lance save disk (no saved games, and not formatted by the game)' };
  return { disk, games };
}
