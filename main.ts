// Nonogram solver for the make.fun bounty nonogram-solver-01-run-20261202.
// Written from scratch in this session: an exact line solver (forward/backward
// placement tables), propagation to a fixed point, two-way probing, and depth-first
// search over line solving. Deterministic: every budget is counted in line solves,
// never in wall-clock time, and every iteration order is fixed, so two runs on
// the same set produce byte-identical answers.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Tuning notes (measured on the practice set, grade-local --driver process):
// line solving alone settles the two smallest puzzles; probing cracks most of
// the rest, and depth-first search with probing at its shallow nodes finishes
// the 40-50 tier. The budget below is sized so the whole set runs in roughly
// half of the 60 s wall on this machine, leaving headroom for the grader's
// slower container. The four 60-70 puzzles do not finish even at 1.5M line
// solves with this approach (verified against the kit's reference search),
// so their caps bound wasted work rather than chasing them.
const TOTAL_BUDGET = 900000;

type Status = 'solved' | 'stuck' | 'contradiction' | 'budget';

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [width, height] = lines[0]!.trim().split(/\s+/).map(Number);
  const clue = (s: string | undefined): number[] => {
    if (s === undefined) return [];
    const t = s.trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height!; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width!; x++) cols.push(clue(lines[1 + height! + x]));
  return { width: width!, height: height!, rows, cols };
}

// ---- exact line solving -------------------------------------------------
// Scratch tables, sized for the largest line this competition can draw
// (70 cells, at most 35 blocks) with room to spare; reused across calls.
const MAXL = 128;
const MAXK = 64;
const pref = new Uint8Array((MAXK + 1) * (MAXL + 1));
const suff = new Uint8Array((MAXK + 1) * (MAXL + 1));
const fillDiff = new Int32Array(MAXL + 1);
const fillPref = new Int32Array(MAXL + 1);
const emptyPref = new Int32Array(MAXL + 1);

/**
 * Solve one line exactly: `line` holds the known cells, `clue` its block
 * lengths. Writes into `out` every cell all consistent placements agree on
 * (leaving the rest UNKNOWN) and returns false when no placement fits.
 * pref[b][i] = blocks 0..b-1 fit inside cells [0, i); suff[b][i] = blocks
 * b..k-1 fit inside cells [i, L). A cell can be empty when some split of
 * the blocks leaves it out, and filled when some block placement covers it.
 */
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const W = L + 1;
  fillPref[0] = 0;
  emptyPref[0] = 0;
  for (let i = 0; i < L; i++) {
    fillPref[i + 1] = fillPref[i] + (line[i] === FILLED ? 1 : 0);
    emptyPref[i + 1] = emptyPref[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a: number, b: number) => fillPref[b] - fillPref[a] === 0;
  const noEmpty = (a: number, b: number) => emptyPref[b] - emptyPref[a] === 0;

  for (let i = 0; i <= L; i++) pref[i] = noFilled(0, i) ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1]!;
    const base = b * W;
    const prev = (b - 1) * W;
    for (let i = 0; i <= L; i++) {
      let ok = 0;
      if (i > 0 && pref[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
      if (!ok) {
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (b === 1) {
            if (pref[s] === 1) ok = 1;
          } else if (s >= 1 && line[s - 1] !== FILLED && pref[prev + s - 1] === 1) {
            ok = 1;
          }
        }
      }
      pref[base + i] = ok;
    }
  }
  if (pref[k * W + L] !== 1) return false;

  for (let i = 0; i <= L; i++) suff[k * W + i] = noFilled(i, L) ? 1 : 0;
  for (let b = k - 1; b >= 0; b--) {
    const len = clue[b]!;
    const base = b * W;
    const next = (b + 1) * W;
    for (let i = L; i >= 0; i--) {
      let ok = 0;
      if (i < L && line[i] !== FILLED && suff[base + i + 1] === 1) ok = 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (b === k - 1) {
            if (suff[k * W + e] === 1) ok = 1;
          } else if (e < L && line[e] !== FILLED && suff[next + e + 1] === 1) {
            ok = 1;
          }
        }
      }
      suff[base + i] = ok;
    }
  }

  for (let c = 0; c <= L; c++) fillDiff[c] = 0;
  for (let b = 0; b < k; b++) {
    const len = clue[b]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = b === 0
        ? pref[s] === 1
        : s >= 1 && line[s - 1] !== FILLED && pref[b * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = b === k - 1
        ? suff[k * W + e] === 1
        : e < L && line[e] !== FILLED && suff[(b + 1) * W + e + 1] === 1;
      if (!right) continue;
      fillDiff[s]++;
      fillDiff[e]--;
    }
  }

  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillDiff[c];
    const canFill = run > 0;
    // A cell already known filled can never be empty in any placement.
    let canEmpty = line[c] !== FILLED;
    if (canEmpty) {
      canEmpty = false;
      for (let b = 0; b <= k; b++) {
        if (pref[b * W + c] === 1 && suff[b * W + c + 1] === 1) {
          canEmpty = true;
          break;
        }
      }
    }
    if (!canFill && !canEmpty) return false;
    out[c] = canFill && canEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const lineClue = (cells: Int8Array | number[]): number[] => {
    const out: number[] = [];
    let r = 0;
    for (const c of cells) {
      if (c === FILLED) r++;
      else if (r > 0) {
        out.push(r);
        r = 0;
      }
    }
    if (r > 0) out.push(r);
    return out;
  };
  const same = (a: number[], b: number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < p.height; y++) {
    if (!same(lineClue(grid.subarray(y * p.width, (y + 1) * p.width)), p.rows[y]!)) {
      return false;
    }
  }
  const col = new Int8Array(p.height);
  for (let x = 0; x < p.width; x++) {
    for (let y = 0; y < p.height; y++) col[y] = grid[y * p.width + x]!;
    if (!same(lineClue(col), p.cols[x]!)) return false;
  }
  return true;
}

// ---- propagation ---------------------------------------------------------
// budget is a shared {left} counter: every line solve spends one unit.
interface Budget {
  left: number;
}

function propagate(p: Puzzle, grid: Int8Array, budget: Budget, seedRow = -1, seedCol = -1): Status {
  const W = p.width;
  const H = p.height;
  // Only the seeded row/column start dirty when a trial changed one cell;
  // a fresh grid starts with every line dirty. Seeding is what keeps a trial
  // cheap: it re-solves two lines instead of the whole grid.
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (seedRow < 0) {
    rowDirty.fill(1);
    colDirty.fill(1);
  } else {
    rowDirty[seedRow] = 1;
    colDirty[seedCol] = 1;
  }
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let more = true;
  while (more) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (budget.left <= 0) return 'budget';
      budget.left--;
      if (!solveLine(rowBuf, p.rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (budget.left <= 0) return 'budget';
      budget.left--;
      if (!solveLine(colBuf, p.cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN) return 'stuck';
  }
  return verify(p, grid) ? 'solved' : 'contradiction';
}

// ---- probing -------------------------------------------------------------
// After propagation stalls, try both values of an unknown cell: a value whose
// trial contradicts is ruled out, and cells both trials agree on are forced.
// Probing walks the most constrained line first (fewest unknowns) and caps
// the probes per pass, so a huge grid cannot eat the whole budget here.
const PROBES_PER_PASS = 4096;

function probe(p: Puzzle, grid: Int8Array, budget: Budget, maxWork = Infinity, seedRow = -1, seedCol = -1): Status {
  const startLeft = budget.left;
  const spent = () => startLeft - budget.left;
  let first = true;
  for (;;) {
    const st = first ? propagate(p, grid, budget, seedRow, seedCol) : propagate(p, grid, budget);
    first = false;
    if (st !== 'stuck') return st;
    if (spent() >= maxWork) return 'stuck';
    // Sweep every unknown cell in row-major order: the productive cells are
    // rarely the ones on the most constrained line, and probing in a fixed
    // order lets agreements cascade within a single pass. Give up on the
    // pass early when a long run of probes moves nothing, so a puzzle that
    // probing cannot crack does not eat the whole budget here.
    const cells: number[] = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN) cells.push(i);
    }
    if (cells.length === 0) return 'stuck';
    let moved = false;
    let probes = 0;
    for (const cell of cells) {
      if (probes >= PROBES_PER_PASS) break;
      if (grid[cell] !== UNKNOWN) continue;
      probes++;
      const trialA = grid.slice();
      trialA[cell] = FILLED;
      const sa = propagate(p, trialA, budget, (cell / p.width) | 0, cell % p.width);
      if (sa === 'solved') {
        grid.set(trialA);
        return 'solved';
      }
      if (budget.left <= 0 || spent() >= maxWork) return 'stuck';
      const trialB = grid.slice();
      trialB[cell] = EMPTY;
      const sb = propagate(p, trialB, budget, (cell / p.width) | 0, cell % p.width);
      if (sb === 'solved') {
        grid.set(trialB);
        return 'solved';
      }
      if (budget.left <= 0 || spent() >= maxWork) return 'stuck';
      if (sa === 'contradiction' && sb === 'contradiction') return 'contradiction';
      if (sa === 'contradiction') {
        grid.set(trialB);
        moved = true;
        continue;
      }
      if (sb === 'contradiction') {
        grid.set(trialA);
        moved = true;
        continue;
      }
      // Both trials stalled: keep what they agree on, then re-propagate the
      // main grid at once — the newly forced cells unlock more cells
      // immediately, which is what makes probing cascade.
      let agreed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && trialA[i] !== UNKNOWN && trialA[i] === trialB[i]) {
          grid[i] = trialA[i]!;
          agreed = true;
        }
      }
      if (agreed) {
        moved = true;
        const rs = propagate(p, grid, budget);
        if (rs === 'solved') return 'solved';
        if (rs === 'contradiction') return 'contradiction';
        if (rs === 'budget' || budget.left <= 0 || spent() >= maxWork) return 'stuck';
      }
    }
    if (!moved) return 'stuck';
  }
}

// ---- depth-first search --------------------------------------------------
// Branch on a cell of the most constrained line, FILLED first. Every node
// propagates; a node that contradicts backtracks, one that solves wins.
// Nodes are counted against the same shared budget through propagation.
function search(p: Puzzle, grid: Int8Array, budget: Budget, seedRow = -1, seedCol = -1, depth = 0): boolean {
  // Full probing at every node, like the reference search: a probe that
  // contradicts prunes a whole branch, and agreements shrink the grid, so
  // the tree stays small. The probe is capped per node so one node cannot
  // eat the puzzle's whole budget.
  const st = probe(p, grid, budget, 20000, seedRow, seedCol);
  if (st === 'solved') return true;
  if (st !== 'stuck') return false;
  const W = p.width;
  const H = p.height;
  let bestLine = -1;
  let bestIsRow = true;
  let bestUnk = Infinity;
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unk++;
    if (unk > 0 && unk < bestUnk) {
      bestUnk = unk;
      bestLine = y;
      bestIsRow = true;
    }
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unk++;
    if (unk > 0 && unk < bestUnk) {
      bestUnk = unk;
      bestLine = x;
      bestIsRow = false;
    }
  }
  if (bestLine < 0) return false;
  let cell = -1;
  if (bestIsRow) {
    for (let x = 0; x < W; x++) {
      if (grid[bestLine * W + x] === UNKNOWN) {
        cell = bestLine * W + x;
        break;
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      if (grid[y * W + bestLine] === UNKNOWN) {
        cell = y * W + bestLine;
        break;
      }
    }
  }
  for (const value of [FILLED, EMPTY]) {
    if (budget.left <= 0) return false;
    const next = grid.slice();
    next[cell] = value;
    if (search(p, next, budget, (cell / W) | 0, cell % W, depth + 1)) {
      grid.set(next);
      return true;
    }
  }
  return false;
}

function solvePuzzle(p: Puzzle, budget: Budget): { grid: Int8Array; status: Status } {
  const grid = new Int8Array(p.width * p.height);
  const startLeft = budget.left;
  // Root probe gets at most half of this puzzle's budget; the rest is kept
  // for the search, which probes again at every node.
  let st = propagate(p, grid, budget);
  if (st === 'solved') return { grid, status: st };
  if (st === 'stuck') st = probe(p, grid, budget, Math.floor(budget.left / 2));
  if (st === 'solved') return { grid, status: st };
  if (st === 'stuck' && budget.left > 0) {
    if (search(p, grid, budget)) return { grid, status: 'solved' };
    st = 'stuck';
  }
  // Unsolved (or out of budget): answer the partial grid, unknown cells empty.
  if (process.env.NONO_DEBUG) {
    const unk = grid.reduce((s, c) => s + (c === UNKNOWN ? 1 : 0), 0);
    console.error(`  puzzle ${p.width}x${p.height}: ${st}, spent ${startLeft - budget.left} line solves, ${unk} cells unknown`);
  }
  return { grid, status: st };
}

// ---- driver --------------------------------------------------------------
const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(IN).sort();
const puzzles = ids.map((id) => ({
  id,
  puzzle: parsePuzzle(readFileSync(join(IN, id, 'puzzle.txt'), 'utf8')),
}));
// Smallest first: they solve for a few hundred line solves, so the shared
// pool stays almost full for the big puzzles that need it.
puzzles.sort((a, b) => a.puzzle.width * a.puzzle.height - b.puzzle.width * b.puzzle.height);
// One shared pool for the set. Each puzzle may spend at most an equal share
// of what is left, so a single hard puzzle cannot starve the rest — but
// whatever it does not spend flows on to the next puzzle.
const pool: Budget = { left: TOTAL_BUDGET };
const results = new Map<string, Int8Array>();
for (let i = 0; i < puzzles.length; i++) {
  const { id, puzzle } = puzzles[i]!;
  const remaining = puzzles.length - i;
  const cap = Math.max(30000, Math.floor(pool.left / remaining));
  const mine: Budget = { left: Math.min(cap, pool.left) };
  const startLeft = mine.left;
  const { grid, status } = solvePuzzle(puzzle, mine);
  pool.left -= startLeft - mine.left;
  if (process.env.NONO_DEBUG) {
    console.error(`${id} ${puzzle.width}x${puzzle.height}: ${status}, budget left ${mine.left}/${startLeft}, pool left ${pool.left}`);
  }
  results.set(id, grid);
}
for (const { id, puzzle } of puzzles) {
  const grid = results.get(id)!;
  const rows: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let line = '';
    for (let x = 0; x < puzzle.width; x++) {
      line += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    }
    rows.push(line);
  }
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), rows.join('\n') + '\n');
}
