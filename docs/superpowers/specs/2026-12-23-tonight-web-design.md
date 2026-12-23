# DC Tonight on the web: design

**Status:** approved in conversation, 23 December 2026 ("Build the web tool").

## Why

Buildings stay lit all night because switching off is nobody's job and nothing shows whether it
happened. Nocturne has the rules for handing that job over honestly, but the live site only links to
samples: using the tool needs Python. It also plans a single night, and only in Washington.

## Goals

A person who controls a building's lights opens the site on a phone and, with no install or account:

1. **Sets up** a light: city, light, when it isn't needed, who switches it off. The safety and
   permission checks in `vdl7/tonight.py` stay.
2. **Repeats** it on every night or chosen days, with a recurring calendar reminder and a printable
   sheet for closing staff.
3. **Checks** each morning with one tap: done, skipped or problem.
4. **Shows** a running record: nights completed, hours off, estimated electricity saved, shareable.

## Rules that matter

- A missed check never counts as done. Blinds earn no electricity credit. Unknown watts stay
  unquantified. Streetlights and other people's lights become request drafts, never tasks or credit.
- Entries stay in that person's browser, with a backup file to download and restore. Nothing is uploaded.
- The Python tools, file formats and hosted examples keep working unchanged.

## Not in this version

Accounts, a shared team dashboard, light control, and any claim about sky brightness.

## Approaches

| Approach | Trade-off |
|---|---|
| **Static page with the rules in JavaScript, tested against the Python (picked)** | Private and instant on a phone; the rules exist twice, so tests must hold them together. The operator console already works this way. |
| Run the Python in the browser (Pyodide) | One copy of the rules, but a download of several megabytes from a third party before a phone shows anything. |
| Run the Python on the server | One copy, but sends addresses and staff names to a server, against the project's promise. |

## Calls made while writing this up

- **Only hours between sunset and sunrise count.** A routine runs all year; a 06:00 end in June would
  otherwise credit daylight when the light might already be off. This can only understate.
- **Editing never rewrites history.** A change takes effect from the next window that has not begun.
- **Agreement covers what was agreed.** Changing the hours, nights, place or switch clears the owner's
  agreement and the service review. The same switch can't run as two lights.
- **A check opens when the window ends and stays open for seven days**, so Monday can cover a weekend.
  After that the night stays "not checked".
- **"Done" is a statement, shown next to the button:** off for the whole window, needed light stayed on,
  nothing else switched on in its place. Shorter times can be entered instead.
- **"How will you check?" is asked once at set-up** and kept with each record as its evidence, so the
  existing evidence rule holds with one tap.
- **Clock changes never add credit.** A repeated or missing start or end time resolves to the shorter window.
- The page loads nothing from third parties. Its content policy blocks all network requests.
- Pages on the live site that only work from the installed version say so and link to this one.
