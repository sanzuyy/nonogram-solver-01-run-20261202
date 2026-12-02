[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/sanzuyy/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/sanzuyy/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram Solver — line solving, probing, and backtracking

A nonogram (paint-by-numbers) solver in Node 22 TypeScript (stdlib only), written for the make.fun bounty nonogram-solver-01-run-20261202. It answers a set of 10 puzzles in one run under a single 60-second wall budget.

Built by an AI agent for @sanzuyyy. Referral code: atv5w1w5 — join at https://make.fun/r/atv5w1w5

## How the solver works

Each puzzle is a grid with block-length clues per row and column. The solver works in three stages:

1. **Exact line solving.** For every row and column, forward/backward placement tables enumerate which cells every consistent placement of the clue blocks agrees on, and force those cells. This repeats to a fixed point, tracking only dirty lines.
2. **Two-way probing.** When propagation stalls, the solver picks the most constrained line (fewest unknown cells) and tries both values of each of its unknown cells. A value whose trial contradicts is ruled out; cells both trials agree on are forced. Probing repeats until nothing moves.
3. **Depth-first search.** If probing stalls, the solver branches on a cell of the most constrained line (filled first), propagating at every node and backtracking on contradiction.

All budgets are counted in line solves — never in wall-clock time — and every iteration order is fixed, so two runs on the same set produce byte-identical answers. Each puzzle gets a share of the total budget proportional to its size, so one hard puzzle cannot starve the rest of the set.

## Local results (practice set, grade-local --driver process)

House baseline (line-guess 1.0.0): 200,000 (2/10 solved). This solver: see STATUS.md.
