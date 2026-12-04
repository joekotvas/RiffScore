# ADR 021: Revision-checked measure replacement

Status: accepted for the alpha.19 candidate.

Music prepared outside the editor — a generated accompaniment, a transformed passage, an asynchronous analysis that proposes notes — needs one supported way into the score. Loading a whole score discards the caller's intent and replaces everything; a string of `addNote` calls publishes half-finished states and trusts the caller to keep bars valid. Neither can tell that the score changed while the work was being prepared.

Add two things to the public API.

`getRevision()` returns the document revision: a counter owned by the score engine that advances whenever a different score is committed (edit, undo, redo, load, transaction rollback) and never goes back. A guarded action that is rolled back restores the score but keeps the newer number. The revision is local to one editor instance and is not saved.

`replaceMeasures({ staffIndex, measureIndex, measures, baseRevision? })` replaces a run of whole measures on one staff, one for one. It is all or nothing. Before anything changes it checks the revision, the range and the content of every incoming measure (shape, ids, pitches, durations, bar capacity, complete tuplets, unchanged pickup flags, no id collisions). A refusal reports a code from the refusal registry and leaves score, selection, undo and redo untouched. An acceptance is a single `ReplaceMeasuresCommand` on the ordinary history stack; the command owns copies of the measures it added and the ones it displaced, so undo and redo restore those results without the producer. Selection is pruned in the same turn.

The scope is deliberately small. Whole measures on one staff cannot change the measure count, so staves stay aligned and chord positions stay valid; the chord track is never written. Merging into a measure, replacing across staves, and inserting or removing measures are not part of this contract.

This does not change [ADR 003](./003-transaction-batching.md). Inside `beginTransaction()` the replacement behaves like any other command: it applies immediately and joins the transaction's single history entry. Atomicity here means one validated command, not a new transaction mechanism.

Not decided here: a document identity to tell apart two editors whose counters happen to match, immutable snapshots from `getScore()`, and history participation for data an extension keeps beside the score. Until the last exists, an extension that stores its own state about replaced measures must derive it from the score or accept that undo will not restore it.

Consequences: every committed change now costs one integer increment. Callers that prepare work asynchronously read `getScore()` and `getRevision()` together and pass the revision back; a stale replacement is refused and the caller prepares it again — there is no automatic rebase. `measure-replacement` is added to the extension capability list.
