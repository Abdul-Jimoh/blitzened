# A map of this repository

Blitzened is a nightly fire drill for the person who runs a home. An AI stand-in gets the papers they left and tries to run the home for 12 simulated days. Code decides on which day the papers first let it down, and which single answer would help most.

## Set up and run

Node 22.18 or newer. Nothing here needs an account, a key or money.

| Command | What it does | What to expect |
|---|---|---|
| `npm ci` | Installs the development tools. The programs have no runtime dependencies | |
| `npm test` | Every test, with no network | All pass, in about 15 to 30 seconds |
| `npm run typecheck` | TypeScript, server and browser | No output |
| `npm run page` | The whole site on http://localhost:4321, or the next free port, from saved drills. It prints the address | "Run me over" plays a saved run here, because a new one needs the two Sprites |
| `npm run score` | Marks three saved drills of the sample house again from the model's raw replies | H1 to H5 found in each, 3 days coped with, then `PASSED` |
| `npm run unseen` | Marks every saved drill on homes the drill had never seen | A table by prompt version. It rewrites `proof/unseen.json` with the same content |
| `npm run plan-summary` | The same for the drills run through Claude Code, with today's rules and as they were then | A table by home. It rewrites `proof/through-claude-code.json` with the same content |

The commands that start with `plan-` and call a model (`plan-drills`, `plan-pages`, `plan-tried`) need the owner's own Claude Code sign-in. Nothing deployed uses that route, and `test/plan-model.test.ts` checks it.

## What runs where

| Program | Entry | Where | What it may reach |
|---|---|---|---|
| Keeper | `src/keeper/main.ts` | Sprite `blitzened-keeper` | Box, Deepgram, the model and the stand-in, through Sprites connectors and grants |
| Stand-in | `src/standin/main.ts` | Sprite `blitzened-standin` | Its model connector. Every other address is blocked, and Box answers 403 |
| Front | `src/front/main.ts` | Fly app `blitzened` (`fly.toml`) | Shows pages and saved drills, and passes "Run me over" and speech on to the keeper. It never runs a drill |

## What lives where

- `src/core/`: the rules. `check.ts` decides if a step counts, `when.ts` and `dates.ts` read days, `score.ts` counts the days and marks a drill against an answer key.
- `src/drill/`: one drill. `problems.ts` lists the jobs, `steps.ts` asks for a plan for each, `run.ts` puts them together. The prompts are here.
- `src/model/`: calls to the model, the spending cap for each run, and saved replies played back.
- `src/keeper/`: the night, the Box folder, the ledger of money, the owner's page and a visitor's run.
- `src/story/`: what a drill means for a reader, and the choice of the one question.
- `src/page/`: the site. `client/` runs in the browser. Every page can be read without JavaScript, and saved runs play. A new "Run me over" needs it.
- `data/sample-house/`: the invented house on the first page. `data/unseen-*/`: homes for testing. `data/answers/`: the answer keys. `data/notes/`: example notes for "Run me over".
- `proof/`: raw results. Each drill holds the model's replies word for word, so it can be marked again.
- `scripts/`, `art/`: tools for the builder. Not deployed, apart from the two deploy scripts themselves.

## Claims, and where to check them

| Claim | Evidence |
|---|---|
| The sample house copes for 3 of 12 days, and one answer makes it 7. Both drills ran on the Sprites, with the papers read from Box | `proof/loop.json`, `test/loop.test.ts`, `npm run score` |
| Every step must quote a paper word for word | `findQuote` and `checkPlan` in `src/core/check.ts`, `test/check.test.ts` |
| Box refuses the stand-in, and a file left on it is gone after a reset | `proof/platform.json` (`standin.box` is 403, `markerGone` is true), `test/platform.test.ts` |
| No service's key is stored on a Sprite. The keeper makes two keys of its own, for the owner's page and for the front | `keysFound` is 0 for both in `proof/platform.json`; `secret()` in `src/keeper/main.ts` |
| The question is found by counting days, not by the model | `src/story/question.ts`, `test/question.test.ts` |
| Spending is capped before a run starts: 30 cents a day and $2.80 in all, listening included, and 15 cents in all for the backup model | `src/keeper/ledger.ts`, `test/spend.test.ts` |
| A recording is refused before it is paid for if it is over 30 seconds | `src/page/recording.ts`, `test/recording.test.ts` |
| A visitor's page is never written down by the site or the keeper | `runOnePage` in `src/keeper/visitor.ts`, `test/serve.test.ts` |
| When money or a limit runs out, a saved run is shown and labelled as saved | `test/serve.test.ts`, `test/page.test.ts` |
| How often the drill is right on homes it had never seen | `/can-you-trust-it` on the site, `data/public/scoreboard.json`, `test/through-claude-code.test.ts` |

## How the checks on new homes were made

- A model wrote each home from a short brief (`scripts/write-house.ts`). The builder then corrected it so that its answer key was true. Every correction is listed under `editedBeforeUse` in `data/answers/`.
- The homes and their keys were committed before the first drill on them. `git log -- data/answers` shows the order.
- In `proof/through-claude-code.json`, `then` holds the gaps and false alarms that each drill gave when it ran, and `saidThen` the days it said, if a later rule changed them. The other counts use today's rules, some of which were written after seeing those answers. The site shows `then.looser`, the counts as they were published, and says beside them what the later marking and rules make of the same answers.
- The marking of gaps was corrected twice after results were known. On 28 December it became wider (`namesTheSame` in `src/core/score.ts`), after `unseen-16` to `unseen-25`. On 30 December it became stricter, after all four checks: a gap counts only on its own day, and a paper that had run out only if the drill says that it had. `then.sameLine` and `then.looser` hold the counts from before each. No drill's day count changed. By the stricter marking the first version of the prompts would not have passed its own bar on 27 December (`proof/second-house.json`, `proof/earlier/bc8b13557c/make-or-break.json`). The version that is live does (`proof/make-or-break.json`).
- The fourth check (`unseen-26` to `unseen-35`) is the one at the top of the page. The third was meant to be the last. The fourth ran after the rules behind the third's misses were put right, on new homes. A few rules were put right after the fourth, so today's rules find 39 of its 45 gaps, and the 36 on the page is from when the drills ran.
- These drills ran through Claude Code on the builder's computer, with the same model, prompts and rules as the Sprites. Box, the Sprites and the reset were not part of them.

## Known limits

- The days are simulated. Nobody is rung and nothing is paid.
- Each day is taken by itself, so a job that has to be started the day before is missed.
- The drill is sometimes wrong. The counts are on `/can-you-trust-it`, misses included.
- The drill reads plain text only: `.md`, `.txt`, `.csv` and `.eml`.
- A date written only as month and year in figures, such as `08/29` on a bank card, is not read as an end date.
