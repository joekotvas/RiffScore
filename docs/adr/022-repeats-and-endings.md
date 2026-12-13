# ADR 022: Repeats and endings

Status: proposed.

Most songs are written with repeats. Without them in the model the importers read each measure once, so the form of the piece was lost on the way in and could not be entered by hand. Repeats touch nearly every layer, so the representation matters more than any one feature built on it.

Two lists are added to the score: `repeatSigns` and `endings`. They sit beside `chordTrack` and are anchored in the same way, by measure index. The alternative was a property on each measure. Measures belong to a staff, so every sign would exist once per staff and the copies could disagree; an ending spans measures, so it would have to be put together again by every reader. Both fields are optional and no migration is needed. Jumps (D.C., D.S., segno, coda) can become a third list of the same kind.

A sign carries how many times its section is played, and an ending carries a list of passes, because both occur in print: `:|` "3×", and one bracket marked "1., 2.".

`getPlaybackOrder` turns the structure into the measures that are played. It is the only place that interprets repeats, and it never drops music: endings that would leave a measure unplayed, such as a "2." with no "1.", are read without their brackets. The timeline and the chord accompaniment are built from its result, with ties resolved in the played order, so a note tied into two endings is held into the one that follows. A playback position keeps naming the written measure, which is where the cursor belongs, and adds the pass, without which a pause in the second pass would resume in the first. Jumps will change this function and nothing after it.

Structure and music are edited apart but must stay together. Every command that adds or removes measures passes the two lists through `RepeatStructure`, as it does the chord track. Without a measure that was removed, the rest is played as it was: the measure hands its sign to its neighbour inside the repeat, and when an ending loses its last measure, the signs and numbers of the endings beside it are set so that the passes stay the same. A "2." left on its own has no meaning, so its bracket goes and the repeat stays. A new time signature re-bars each stretch between two signs on its own: re-barring across a sign would move it to other notes.

A repeat sign can stand in the middle of a bar. Such a bar is stored as two measures, each marked short by the existing `isPickup` flag, which playback and export already honoured on any measure. The name is now narrower than the meaning, but a second flag for the same fact would have to be kept in step with it everywhere. Importers mark a measure that a file writes short, instead of filling it with rests. The editor still treats a short measure without the flag as unfinished.

Not decided here: nested repeats, which notation does not have outside of jumps; signs on one staff only; and selecting or dragging signs and brackets on the canvas. They are edited through the selected measures, from the toolbar and the API.

Consequences: consumers that walk `staves[].measures` still read the score as written. Those that need the performance use `createTimeline`, whose events now carry `pass`, and inside the library `getPlaybackOrder`. The play count and ending numbers are capped at 99, because playback writes every pass out and a document must not be able to ask for a performance without end.
