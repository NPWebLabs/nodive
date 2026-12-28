/** Checks a diagram the model wants to draw. From OmniPilot (runtime/omnipilot/live/diagram.py). The model has read untrusted screens, so everything is limited in size and shown as plain text. */
export const LAYOUTS = ['flow', 'steps', 'cycle', 'tree', 'hub', 'pairs'] as const;
export interface Diagram { title: string; layout: typeof LAYOUTS[number]; nodes: { id: string; label: string; note: string }[]; edges: { from: string; to: string; label: string }[]; columns?: string[]; focus?: string }

const words = (v: unknown, n: number) => String(v ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, n);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []).filter(x => x && typeof x === 'object');

/** Null when there is nothing usable to draw. */
export function cleanDiagram(raw: any): Diagram | null {
  const layout: Diagram['layout'] = LAYOUTS.includes(raw?.layout) ? raw.layout : 'flow', nodes: Diagram['nodes'] = [], ids = new Set<string>();
  for (const [i, n] of list(raw?.nodes).entries()) {
    const label = words(n.label, 48); if (!label) continue;
    let id = String(n.id ?? '').replace(/[^\w-]/g, '').slice(0, 24) || `n${i + 1}`;
    while (ids.has(id)) id += '_';
    ids.add(id); nodes.push({ id, label, note: words(n.note, 90) });
    if (nodes.length >= 10) break;
  }
  if (!nodes.length) return null;
  const link = (a: number, b: number) => ({ from: nodes[a].id, to: nodes[b].id, label: '' });
  let edges = list(raw.edges).map(e => ({ from: String(e.from ?? ''), to: String(e.to ?? ''), label: words(e.label, 28) })).filter(e => ids.has(e.from) && ids.has(e.to) && e.from !== e.to).slice(0, 14);
  if (!edges.length) { // no links given: connect the parts the way the layout reads
    const rest = nodes.slice(1);
    if (/^(flow|steps|cycle)$/.test(layout)) { edges = rest.map((_, i) => link(i, i + 1)); if (layout === 'cycle' && nodes.length > 2) edges.push(link(nodes.length - 1, 0)); }
    else if (layout === 'pairs') edges = rest.flatMap((_, i) => i % 2 ? [] : [link(i, i + 1)]);
    else if (layout === 'hub') edges = rest.map((_, i) => link(0, i + 1));
  }
  const columns = (Array.isArray(raw.columns) ? raw.columns : []).slice(0, 2).map((c: unknown) => words(c, 32)), focus = String(raw.focus ?? '');
  return { title: words(raw.title, 70), layout, nodes, edges, ...(layout === 'pairs' && columns.some(Boolean) && { columns }), ...(ids.has(focus) && { focus }) };
}
