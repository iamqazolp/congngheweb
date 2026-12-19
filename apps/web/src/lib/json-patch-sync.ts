// Prototype WS JSON-patch sync (replaced by Yjs CRDT)
export interface PatchOp { op: 'replace' | 'add' | 'remove'; path: string; value?: unknown }
export function diffObjects(a: Record<string, unknown>, b: Record<string, unknown>): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const k of Object.keys(b)) { if (a[k] !== b[k]) ops.push({ op: 'replace', path: '/' + k, value: b[k] }); }
  return ops;
}
