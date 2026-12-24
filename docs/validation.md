# Local setup, numerical tests and release verification

[The Grandmaster’s Table](../README.md)

## Development and validation

Use the repository’s Node and pnpm versions.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm preview
```

The numerical tests cover legal moves, flags and increments, FEN/PGN, free fall, friction, controlled collisions, angular motion, toppling and fixed-step reproducibility. The statistical tests check probability bounds, symmetry, paired seeds and time accounting. `qa/day17.cjs` runs the browser tests with Playwright, validates Stockfish against the challenge positions, and captures the preview from the built site. GitHub Pages serves the normal Vite build at the repository subpath.



### Release verification

The completion run passed 16 automated tests and Chromium interaction tests at ten viewport sizes. Stockfish reported a winning line or evaluation for each of the 15 positions at a 140,000-node search budget. Bounded exhaustive legal-move tests also checked the exact mate-in-two and mate-in-three positions and confirmed a study with multiple mating moves. The [position audit](../qa/challenge-verification.json) records the UCI moves and evaluations. [Release validation logs](https://github.com/olgaiv39/advent-of-slop-17-sport-simulation/actions/runs/50274111652)

In the Ubuntu Chromium runner with SwiftShader, the 1440 × 900 board canvas was ready at 833 ms. Initial resources transferred 654,119 bytes over loopback, excluding the HTML document. An observed camera transition averaged 39 ms over 20 animation frames. The desktop JavaScript heap sample was 6.44 MB. The lazy Stockfish loader and WASM total 7,301,413 bytes. The browser’s opening-pawn trial took 4.33 s wall time under software rendering. A five-condition Monte Carlo experiment with 10,000 samples per condition took 3.34 s in the worker. Peak memory and measurements on the older Intel MacBook were unavailable.
