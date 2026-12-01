# rubik-two-phase-js

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/leminhtri1/rubik-two-phase-js/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/leminhtri1/rubik-two-phase-js/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
![license: MIT](https://img.shields.io/badge/license-MIT-blue) ![node 22](https://img.shields.io/badge/node-22-green) ![deps: none](https://img.shields.io/badge/dependencies-none-lightgrey)

A deterministic 3x3x3 Rubik's cube solver in one file of plain JavaScript (`main.ts`, Node 22, no dependencies),
written for make.fun's ["Build the best Rubik's Cube solver, 29 November 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty.

## What it does

`node main.ts` reads every `/input/<id>/cube.txt` (a 54-letter facelet string, Kociemba's U R F D L B order) and
writes `/output/<id>/solution.txt`, a move string in the half-turn metric (`U`, `U2`, `U'`, ...), as short as its
search budget finds. `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` override the two directories.

## How

- **Kociemba's two-phase algorithm**, searched past the first solution: phase-1 depth grows one move at a time and
  every phase-1 solution is finished with the shortest phase-2 that beats the best answer so far. When phase-1
  depth reaches the best length less one, the answer is the shortest this search can give.
- **Pre-moves** (the idea of Chen Shuang's min2phase): phase 1 also runs on q·C for short move sequences q, so a
  solution p1 p2 q is found where the phase-2 stretch p2 sits inside it rather than at its end. On scrambles that
  two-phase alone answers two moves long, this finds the scramble's length or better several times sooner.
- **Six views of each cube**: the cube and its inverse, each seen along all three axes (rotations about the
  URF-DBL diagonal), searched in turn at each phase-1 depth.
- **A full phase-1 pruning table** built at start-up: (flip, UD-slice) reduced by the 16 symmetries that keep the
  U-D axis (64,430 classes) x twist (2,187), exact to depth 8 by a class-by-class breadth-first search (about 1 s).
- **Pruning on the whole solution length**: once a solution is known, every phase-1 node must also fit under it
  by the other two axes' phase-1 bounds and the corner-permutation distance.
- **Deterministic**: every search stops on a node count, never the clock, so two runs write the same bytes. The
  budget (300 M nodes for a set, about 16 s on a desktop) is shared across the cubes in order, and a cube that finishes early leaves its
  nodes to the next.

## Local test

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out SOLVER_VERBOSE=1 node main.ts
node tools/eval.mjs 3 7      # 3 random sets of 10 scrambles, scored as the contest's checker scores them
node tools/practice.mjs <kit> # the kit's practice set, scored against its pars
```

Licence: MIT (LICENSE). Credits: NOTICE.
