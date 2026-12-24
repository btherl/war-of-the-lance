// A headless Apple //e, just enough to resume War of the Lance from an AppleWin save state
// and drive it with keystrokes. Used as a test oracle: run the original game, then compare
// its 12 KB state block with the engine's.
//
// Memory: 64 KB main RAM, the language card (two 4 KB banks at $D000, 8 KB at $E000) and
// the ROM ($D000–$FFFF). One Disk II drive in slot 6 (tools/disk2.mjs), which
// starts with the disk the save state had in drive 1. No aux memory, no interrupts.
// Display writes are ignored except that the 40-column text screen can be read back.

import fs from 'node:fs';
import path from 'node:path';
import { Cpu6502 } from './cpu6502.mjs';
import { parseAws } from './aws-state.mjs';
import { Disk2 } from './disk2.mjs';

/** Applesoft's NEWSTT: the interpreter is about to execute the next statement. */
const NEWSTT = 0xd7d2;

/** Finds a disk image named in a save state: its absolute path, else the same name
 * (ignoring case) next to the save state. */
function findDisk(savedPath, awsPath) {
  if (!savedPath) return undefined;
  if (fs.existsSync(savedPath)) return savedPath;
  const dir = path.dirname(awsPath);
  const name = path.win32.basename(savedPath).toLowerCase();
  const hit = fs.readdirSync(dir).find((f) => f.toLowerCase() === name);
  return hit && path.join(dir, hit);
}

export class Apple2 {
  /**
   * @param rom 16 KB ROM image for $C000–$FFFF (the //e's internal firmware at $C100–$CFFF
   *   is needed: the monitor's output routines call into it)
   * @param awsPath AppleWin save state to resume from
   */
  constructor(rom, awsPath) {
    const aws = parseAws(fs.readFileSync(awsPath, 'utf8'));
    this.ram = Uint8Array.from(aws.main); // $0000–$BFFF used as is
    this.bank1 = Uint8Array.from(aws.main.subarray(0xc000, 0xd000)); // LC bank 1 $D000
    this.bank2 = Uint8Array.from(aws.main.subarray(0xd000, 0xe000)); // LC bank 2 $D000
    this.high = Uint8Array.from(aws.main.subarray(0xe000, 0x10000)); // LC $E000–$FFFF
    this.rom = rom;
    // Language card switches. BASIC runs with ROM read, RAM write, bank 1 ($C089).
    this.lcReadRam = false;
    this.lcWrite = true;
    this.lcBank2 = false;
    this.keys = [];
    this.keyLatch = 0;
    this.latchRead = false; // the program has read the latched key
    this.keyPolls = 0; // game reads of $C000 with no key waiting, since the last key
    this.video = { text: true, mixed: false, page2: false, hires: false };
    this.disk = new Disk2(aws.disk.phase ?? 0);
    const dsk = findDisk(aws.disk.path, awsPath);
    if (dsk) this.disk.insert(new Uint8Array(fs.readFileSync(dsk)));
    this.cpu = new Cpu6502(this.makeMemory());
    // Direct calls are much faster than going through the Proxy.
    this.cpu.read = (a) => this.read(a & 0xffff);
    this.cpu.write = (a, v) => this.write(a & 0xffff, v);
    const c = aws.cpu;
    this.cpu.a = parseInt(c.A, 16); this.cpu.x = parseInt(c.X, 16); this.cpu.y = parseInt(c.Y, 16);
    this.cpu.p = parseInt(c.P, 16); this.cpu.sp = parseInt(c.S, 16); this.cpu.pc = parseInt(c.PC, 16);
  }

  /** A Uint8Array-like object whose reads and writes go through the memory map. */
  makeMemory() {
    const self = this;
    return new Proxy(new Uint8Array(0), {
      get(_t, prop) {
        const a = typeof prop === 'string' ? Number(prop) : NaN;
        if (Number.isInteger(a)) return self.read(a);
        return undefined;
      },
      set(_t, prop, value) {
        self.write(Number(prop), value);
        return true;
      },
    });
  }

  read(a) {
    if (a < 0xc000) return this.ram[a];
    if (a < 0xc100) return this.io(a, true);
    if (a < 0xd000) return this.rom[a - 0xc000]; // internal firmware
    if (!this.lcReadRam) return this.rom[a - 0xc000];
    if (a < 0xe000) return (this.lcBank2 ? this.bank2 : this.bank1)[a - 0xd000];
    return this.high[a - 0xe000];
  }

  write(a, v) {
    v &= 0xff;
    if (this.writeWatch && a === this.writeWatch.addr) this.writeWatch.hits.push({ pc: this.cpu.pc, v });
    if (a < 0xc000) { this.ram[a] = v; return; }
    if (a < 0xc100) { this.io(a, false, v); return; }
    if (a < 0xd000 || !this.lcWrite) return;
    if (a < 0xe000) (this.lcBank2 ? this.bank2 : this.bank1)[a - 0xd000] = v;
    else this.high[a - 0xe000] = v;
  }

  io(a, isRead, value) {
    if (a === 0xc000) {
      // A new key replaces one the program has already seen but not cleared (as on the
      // real keyboard): module P's wait loop reads the latch without clearing the strobe.
      if (this.keys.length && (!(this.keyLatch & 0x80) || this.latchRead)) {
        this.keyLatch = this.keys.shift() | 0x80;
        this.latchRead = false;
        this.keyPolls = 0;
      }
      // Key waits count as idle, but not BASIC's Ctrl-C check (ISCNTC, $D858) or the
      // monitor's output pause (VIDWAIT, $FB78), which run while the computer Highlord thinks.
      // (Interpreted programs such as W read the keyboard from the ROM too, via PEEK.)
      // Reading a key already seen counts as waiting too.
      const pc = this.cpu.pc;
      const background = (pc >= 0xd858 && pc < 0xd868) || (pc >= 0xfb78 && pc < 0xfb90);
      if ((!(this.keyLatch & 0x80) || this.latchRead) && !background) this.keyPolls++;
      if ((this.keyLatch & 0x80) && !background) this.latchRead = true;
      return this.keyLatch;
    }
    if (a === 0xc010) {
      // The game clears the strobe right after reading a key; record RNDSEED at that moment
      // so tests can replay the RND calls that follow.
      if (this.keyLatch & 0x80) {
        this.seedAtKey = Array.from(this.ram.subarray(0xc9, 0xce));
        this.keysTaken = (this.keysTaken ?? 0) + 1;
      }
      this.keyLatch &= 0x7f;
      this.latchRead = false;
      this.keyPolls = 0;
      return 0;
    }
    if (a >= 0xc0e0 && a <= 0xc0ef) return this.disk.access(a, isRead ? undefined : value);
    if (a >= 0xc080 && a <= 0xc08f) {
      const lo = a & 3;
      this.lcBank2 = (a & 8) === 0;
      this.lcReadRam = lo === 0 || lo === 3;
      this.lcWrite = lo === 1 || lo === 3; // (the real card needs two reads to enable writing)
      return 0;
    }
    if (a >= 0xc050 && a <= 0xc057) {
      const on = (a & 1) === 1;
      if (a < 0xc052) this.video.text = on;
      else if (a < 0xc054) this.video.mixed = on;
      else if (a < 0xc056) this.video.page2 = on;
      else this.video.hires = on;
      return 0;
    }
    return 0; // buttons, paddles, speaker
  }

  /** Swaps the disk in drive 1 (a .DSK image), or removes it with null. */
  insertDisk(dsk) {
    this.disk.insert(dsk);
  }

  /**
   * Runs until the program has taken the next key (cleared the keyboard strobe), or
   * `maxSteps` pass; returns whether it did.
   */
  runUntilKeyTaken(maxSteps = 20_000_000) {
    const n = this.keysTaken ?? 0;
    for (let i = 0; i < maxSteps; i++) {
      this.cpu.step();
      if ((this.keysTaken ?? 0) > n) return true;
    }
    return false;
  }

  /** Queues keys (characters or codes). Letters must be uppercase, as on the original. */
  type(...keys) {
    this.keyPolls = 0;
    for (const k of keys) {
      if (typeof k === 'number') this.keys.push(k);
      else for (const ch of k) this.keys.push(ch.charCodeAt(0));
    }
  }

  /**
   * Runs until the program waits for a key (returns 'idle') or starts one of `modules`
   * (returns its index): jumps to a module's start address with its code loaded there.
   * Each module is { image, base } (most load at $4000; P at 19100), or { txttab } for an
   * Applesoft program: the interpreter about to run a statement (NEWSTT) of the program
   * at that address (W runs at 19100).
   */
  runUntilIdleOrModule(modules, idlePolls = 50, maxSteps = 1_000_000_000) {
    const bases = new Set(modules.map((m) => (m.txttab !== undefined ? NEWSTT : m.base)));
    for (let n = 0; n < maxSteps; n++) {
      this.cpu.step();
      if (bases.has(this.cpu.pc)) {
        const pc = this.cpu.pc;
        const txttab = this.ram[0x67] | (this.ram[0x68] << 8);
        const i = modules.findIndex((m) => (m.txttab !== undefined
          ? pc === NEWSTT && txttab === m.txttab
          : m.base === pc && this.isLoaded(m.image, m.base)));
        if (i >= 0) return i;
      }
      if (this.keys.length === 0 && this.keyPolls >= idlePolls) return 'idle';
    }
    throw new Error('the program did not wait for a key');
  }

  /** Whether a module image is loaded at `base` (compares a sample of its bytes). */
  isLoaded(image, base = 0x4000) {
    for (let k = 0x100; k < Math.min(image.length, 0x400); k += 7) if (this.ram[base + k] !== image[k]) return false;
    return true;
  }

  /** The disk in drive 1 as a .DSK image (with what the program has written to it). */
  diskImage() {
    return this.disk.image();
  }

  /** An independent copy of the machine in its current state (with its own disk). */
  clone() {
    const c = Object.create(Apple2.prototype);
    Object.assign(c, this);
    c.ram = Uint8Array.from(this.ram);
    c.bank1 = Uint8Array.from(this.bank1);
    c.bank2 = Uint8Array.from(this.bank2);
    c.high = Uint8Array.from(this.high);
    c.keys = [...this.keys];
    c.video = { ...this.video };
    c.writeWatch = undefined;
    c.disk = Object.assign(Object.create(Object.getPrototypeOf(this.disk)), this.disk);
    c.disk.tracks = this.disk.tracks?.map((t) => t.slice()) ?? null;
    c.cpu = Object.assign(Object.create(Object.getPrototypeOf(this.cpu)), this.cpu);
    c.cpu.mem = c.makeMemory();
    c.cpu.read = (a) => c.read(a & 0xffff);
    c.cpu.write = (a, v) => c.write(a & 0xffff, v);
    return c;
  }

  /** Writes a byte of the 12 KB game-state block ($D000 bank 1, $E000–$FFFF). */
  pokeState(addr, v) {
    if (addr >= 0xd000 && addr < 0xe000) this.bank1[addr - 0xd000] = v & 0xff;
    else if (addr >= 0xe000 && addr <= 0xffff) this.high[addr - 0xe000] = v & 0xff;
    else throw new Error(`$${addr.toString(16)} is not in the state block`);
  }

  /** RNDSEED ($C9–$CD). */
  rndSeed() {
    return Array.from(this.ram.subarray(0xc9, 0xce));
  }

  /** Runs until the program has polled the keyboard `idlePolls` times with nothing waiting. */
  runUntilIdle(idlePolls = 50, maxSteps = 50_000_000) {
    for (let n = 0; n < maxSteps; n++) {
      this.cpu.step();
      if (this.keys.length === 0 && this.keyPolls >= idlePolls) return;
    }
    throw new Error('the program did not wait for a key');
  }

  /** The 40-column text screen (page 1) as lines. Inverse characters are shown in lowercase. */
  screen() {
    const lines = [];
    for (let row = 0; row < 24; row++) {
      const base = 0x400 + (row % 8) * 0x80 + Math.floor(row / 8) * 0x28;
      let s = '';
      for (let col = 0; col < 40; col++) {
        const raw = this.ram[base + col];
        if (raw >= 0x80) { s += String.fromCharCode(raw & 0x7f); continue; }
        const c = raw & 0x3f; // inverse ($00–$3F) or flashing ($40–$7F)
        const ch = c < 0x20 ? String.fromCharCode(c + 0x40) : String.fromCharCode(c);
        s += raw < 0x40 ? (ch === ' ' ? '_' : ch.toLowerCase()) : ch;
      }
      lines.push(s.trimEnd());
    }
    return lines;
  }

  /** The hi-res page being shown (or page 1), as 192 rows of 280 on/off pixels. */
  hiresPixels(page = this.video.page2 ? 2 : 1) {
    const base = page * 0x2000;
    const rows = [];
    for (let y = 0; y < 192; y++) {
      const addr = base + (y & 7) * 0x400 + ((y >> 3) & 7) * 0x80 + (y >> 6) * 0x28;
      const row = new Uint8Array(280);
      for (let b = 0; b < 40; b++) {
        const v = this.ram[addr + b];
        for (let bit = 0; bit < 7; bit++) row[b * 7 + bit] = (v >> bit) & 1;
      }
      rows.push(row);
    }
    return rows;
  }

  /** The 12 KB game-state block ($D000 bank 1 + $E000–$FFFF). */
  stateBlock() {
    const out = new Uint8Array(0x3000);
    out.set(this.bank1, 0);
    out.set(this.high, 0x1000);
    return out;
  }
}
