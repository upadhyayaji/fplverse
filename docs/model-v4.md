# Component model v4: team playing-time consistency

Version: `components-v4-team-minutes`. Published as a hand-specified expected-value
model, not a trained model or a claim of proven future accuracy. Website layout and
FPL squad/transfer rules are unchanged. Planner, Predictor, Optimize and AI
Recommends all pass the complete player roster to the same prediction function.

## Changes

- Allocate one goalkeeper starting slot and ten outfield starting slots per club.
  Individual starting and appearance probabilities never exceed current availability.
  Goalkeeper/outfield expected minutes are bounded by 90/900 per fixture. Unallocated
  minutes are allowed when availability or the known roster is incomplete. Actual
  clubs are not constrained to fantasy-squad DEF/MID/FWD formation rules.
- Keeper priors use 0.1 starts over 0.2 opportunities; unused reserves no longer
  receive an outfield prior or an assumed cameo. Outfield fallback retains the
  existing starts prior. Capped proportional allocation reconciles the roster.
- Last six finalized match logs inform starts, long/short start duration and bench
  appearances, with 0.8 recency decay and two prior observations. Starting probability
  is then reconciled across the club; substitution probability uses remaining
  availability, and cameo minutes fit within the club's remaining playing time.
- Goal/assist rates adjust for opponent concession rate and home advantage, without
  multiplying by the player's own-team scoring rate a second time. Team goals still
  inform conceded-goal/clean-sheet estimates; team xG/xGC is not used in this release.
- Bonus keeps its empirical per-90 rate but drops the additional attack multiplier.
  This is not a simulation of match BPS rankings.
- Defensive-contribution probability blends the existing count model with observed
  threshold hit rates from up to eight comparable appearances (>=60 or <60 minutes).
  It requires three observations, uses 0.9 recency decay and four prior observations.
  Zero-minute games are excluded from this conditional rate; availability and minutes
  probabilities account for them. No across-the-board points multiplier is applied.

All coefficients are explicit modeling assumptions, not parameters fitted on these
eight reviewed gameweeks. Future evaluation will determine whether to change them.

## Data and collection

The existing official FPL element-summary collector now retains finalized current
season `history` rows in addition to historical `history_past` totals. Persistent
player codes identify records. Logs contain fixture, gameweek, kickoff, starts,
minutes, expected stats and scoring contributions. The collector is atomic: any
player fetch failure preserves the previous archive. Collection is daily instead
of weekly, with four workers and bounded retries. A successful refresh triggers
Pages deployment, so the browser and tracker can use the same archive.

Wrong-season/future archives are rejected. Recent logs older than 72 hours are not
attached; the model falls back to season totals. Rows must be from completed
fixtures before the forecast GW, dated before collection; duplicate fixture rows
are ignored. No additional player-by-player requests originate from visitors.

## Auditing and rollout

`predictions-v3.mjs` preserves the previous model. New frozen snapshots retain v4,
v3 as `previousModel` with its version label, v1 and the PPG baseline on identical
inputs and capture times. Old forecasts/results are not changed by this release.
All relevant modules are included in the new model hash. Forecast capture remains
the first successful run within 24 hours of deadline; a second late snapshot is
not implemented in this release. Official actuals are reconciled only after FPL
marks the event finished and data-checked.

## Retrospective diagnostic

Command: `node scripts/evaluate-model-v4.mjs`.

The replay uses only original frozen inputs from GW6-13, without adding current
history or availability. Recent logs are absent from those snapshots, so this
does not validate the new recent-log feature. All these gameweeks were previously
reviewed and are development diagnostics, not an untouched validation set.

| GW6-13 cohort | v3 MAE | v4 MAE | v3 RMSE | v4 RMSE |
| --- | ---: | ---: | ---: | ---: |
| All 5,362 player-gameweeks | 1.2084 | 1.1431 | 2.0619 | 2.0413 |
| Appeared (2,475) | 1.9562 | 1.9253 | 2.8675 | 2.8660 |
| Ownership >=5% at capture (568) | 2.5563 | 2.4451 | 3.2480 | 3.1709 |

Appearance-only bias becomes more negative (-0.414 to -0.539); that conditional
cohort must not be used to justify raising all forecasts. All-player bias falls
from +0.114 to +0.006 and popular-pick bias from +0.355 to +0.072. Neither the
retrospective improvement nor near-zero aggregate bias proves future accuracy.

Team-minute violations fall from 124/160 to zero; goalkeeper-minute violations
fall from 150/160 to zero. Fresh official inputs were also checked for finite
forecasts and these bounds over the next six scheduled gameweeks.

Judge v4 vs v3 prospectively on matched future snapshots, overall and by position,
expected minutes, ownership and scoring component. Include RMSE, bias, player
ranking and captain outcomes; treat gameweeks/matches as correlated observations.
Preserve the public interface and keep detailed accuracy review in the private Lab.
