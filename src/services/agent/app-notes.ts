/** Notes written as "App name: what to do", one per line. Only the ones for the app in front are used. */
export function notesFor(notes: string, title: string): string[] {
  const t = title.toLowerCase();
  return notes.split('\n').map(l => l.match(/^\s*([^:]{2,60}):\s*(.{1,300})/)).filter(m => m && t.includes(m[1].trim().toLowerCase())).map(m => m![2].trim());
}
