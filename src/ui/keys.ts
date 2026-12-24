// The browser's keys as the Apple //e's keyboard gives them (7-bit codes): the arrows are
// Ctrl-H, Ctrl-U, Ctrl-J and Ctrl-K, RETURN is 13, letters as typed (the game's menus
// want capitals: CAPS LOCK, as the original's notes say).

/** `capsLock`: letters as capitals, as with the //e's CAPS LOCK down (the default). */
export function appleKey(e: KeyboardEvent, capsLock = true): number | undefined {
  switch (e.key) {
    case 'ArrowLeft': return 8;
    case 'ArrowRight': return 21;
    case 'ArrowDown': return 10;
    case 'ArrowUp': return 11;
    case 'Enter': return 13;
    case 'Backspace': return 8;
    case 'Escape': return 27;
    case 'Tab': return 9;
    case 'Delete': return 127;
  }
  if (e.key.length !== 1) return undefined;
  const c = e.key.charCodeAt(0);
  if (e.ctrlKey && /^[a-z]$/i.test(e.key)) return c & 0x1f;
  if (c >= 128) return undefined;
  return capsLock && c >= 0x61 && c <= 0x7a ? c - 32 : c;
}
