import { useMemo } from 'react';
import { diffWords } from '../lib/diff';

export function DiffView({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  const changed = parts.some((p) => p.op !== 'same');
  if (!changed) {
    return <p className="diff-empty">No textual changes. The suggestion matches the original.</p>;
  }
  return (
    <div className="diff-view">
      {parts.map((p, i) =>
        p.op === 'same' ? (
          <span key={i}>{p.text}</span>
        ) : p.op === 'del' ? (
          <del key={i}>{p.text}</del>
        ) : (
          <ins key={i}>{p.text}</ins>
        ),
      )}
    </div>
  );
}
