// Reading data out of the original compiled modules (on the user's disks).
//
// A compiled module starts at $4000 with JMP init, a second entry at $4003, then
// descriptors at $400D–$4018. The word at $4015 points at the DATA text: the items of all
// DATA statements, separated by commas and ended by a zero byte (see docs/decompiler.md).

/** The items of a compiled module's DATA statements, in order. */
export function compiledData(module: Uint8Array, base = 0x4000): string[] {
  const start = (module[0x15]! | (module[0x16]! << 8)) - base;
  let end = start;
  while (end < module.length && module[end] !== 0) end++;
  const text = String.fromCharCode(...Array.from(module.subarray(start, end), (b) => b & 0x7f));
  return text.length ? text.split(',') : [];
}
