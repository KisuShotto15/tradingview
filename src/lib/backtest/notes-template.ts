/**
 * Fixed-label notes, mirroring the journal's `trade-journal/notes-template.js`.
 * The journal stores one "Label: answer" line per label and parses them back by
 * the Spanish label, so `key` must match its labels exactly; `label` is only what
 * this app shows.
 */
export interface NoteField { key: string; label: string }

export const ENTRY_FIELDS: NoteField[] = [
  { key: "Qué veo", label: "What I see" },
  { key: "Qué espero que pase", label: "What I expect to happen" },
  { key: "Qué lo invalida", label: "What invalidates it" },
];

export const REVIEW_FIELDS: NoteField[] = [
  { key: "Qué hice bien", label: "What I did well" },
  { key: "Qué error cometí", label: "What mistake I made" },
  { key: "Qué haría distinto", label: "What I would do differently" },
];

/** Answers in field order → the journal's text ("" when every answer is empty). */
export function buildNotes(fields: NoteField[], values: string[]): string {
  return fields
    .map((f, i) => [f.key, (values[i] ?? "").trim()] as const)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}
