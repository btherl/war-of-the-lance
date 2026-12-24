// Test helper: opens the original disk images named in local.config.json, if present.

import fs from 'node:fs';
import path from 'node:path';
import { openDisks, type OriginalDisks } from '../original/rdos';

export function loadOriginalDisks(): OriginalDisks | undefined {
  if (!fs.existsSync('local.config.json')) return undefined;
  const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
  const files = [config.disks.disk1, config.disks.disk2, config.disks.disk3].map((f: string) => path.join(config.originalsDir, f));
  if (!files.every((f) => fs.existsSync(f))) return undefined;
  return openDisks(files.map((f) => new Uint8Array(fs.readFileSync(f))) as [Uint8Array, Uint8Array, Uint8Array]);
}
