const NAMES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

/** Note la plus proche et écart en cents (La3 = 440 Hz, notation française). */
export function describePitch(hz: number): { name: string; cents: number } {
  const exact = 69 + 12 * Math.log2(hz / 440);
  const note = Math.round(exact);
  return { name: `${NAMES[note % 12]}${Math.floor(note / 12) - 2}`, cents: Math.round((exact - note) * 100) };
}
