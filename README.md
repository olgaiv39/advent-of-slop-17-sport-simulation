# The Grandmaster’s Table

*The Physics of Time Pressure* is a playable chess table and experimental laboratory for [Advent of AI Slop, Day 17](https://advent-of-slop.quesma.com/day/17/). [Open the live application](https://olgaiv39.github.io/advent-of-slop-17-sport-simulation/).

## At the table

- **Play.** Select or drag a piece, or enter SAN or coordinate notation in Position & notation. Match settings configure local play, an opponent or a demonstration using Stockfish, Fischer time controls, the manual clock, board materials and graphics quality. A manual placement takes effect on the board immediately, and pressing the active side starts the opponent’s clock. Space also presses the clock while focus is outside a control. The board supports a keyboard square grid, four camera angles, flipping and a 2D view.
- **Last 10 Seconds.** Start one of 15 endgame positions on a short clock and convert against Stockfish. Best remaining times are stored locally. Move telemetry and tape replay are available after an attempt.
- **Physics Lab.** Thirteen deterministic trial configurations run in Rapier at 240 Hz. Run, pause, step, replay, compare, and export a trace. The lab separates reaction, pickup, transport, placement, special handling and clock reach. The press marker shows a modelled 3 mm button stroke. The reference trace freezes the currently recorded sample.
- **Simulation.** Compare rating gaps, 0/1/2/3/5-second increments, hand and clock side, speed and recovery, move classes, or a supplied PGN. The supplied PGN uses the same profile for each colour across both clock positions. Export a report PNG, chart PNG, CSV or full JSON configuration. The engine demonstration plays complete legal moves on a single shared Stockfish worker.

## Models and references

- [FIDE Laws of Chess](https://handbook.fide.com/chapter/e012023) and [FIDE equipment specifications](https://handbook.fide.com/chapter/ChessEquipmentWithoutElectronicComponenets032026). Tournament dimensions inform the artwork and physics. The illustrative mass, friction and restitution ranges are experimental inputs.
- [MacKenzie’s review of Fitts’ Law](https://www.yorku.ca/mack/hci1992.html) and [Flash & Hogan’s minimum-jerk model](https://doi.org/10.1523/JNEUROSCI.05-07-01688.1985). Physical execution uses (a+b\log_2(1+D/W)) for individual reaches, lifts to a configurable clearance, and accounts for additional handling. Coefficients and clock-reaching assumptions are editable and have not been calibrated to player measurements.
- [FIDE rating regulations](https://handbook.fide.com/chapter/B022024) and [Van Harreveld et al., chess under time pressure](https://ejwagenmakers.com/2007/HarreveldEtAl2007.pdf). The surrogate uses separately sampled move schedules and rating outcomes, with flags replacing rating outcomes when clocks expire first. Expected score includes draws. Seeds and common random numbers reproduce paired comparisons. Wilson intervals describe proportions and Hoeffding bounds describe mean score and paired differences conditional on the specified model.
- [Rapier](https://rapier.rs/docs/user_guides/javascript/rigid_bodies/) integrates SI-unit compounds, Coulomb contact and continuous collision detection. The held piece follows separate minimum-jerk lift, horizontal transport and descent segments. It becomes dynamic on release. Capture removal and castling’s second piece have their own segments. Board square size and piece scale are independent controls. The energy residual includes friction, impacts, damping and solver error. The angular energy plot uses a mean principal inertia.
- Challenge positions are original study exercises verified by Stockfish. The sample PGN is an illustrative sequence. The Monte Carlo move mix and match length are synthetic. Online game timestamps are not used as over-the-board measurements.

## Architecture and licenses

Local Three.js 0.180.0 (MIT) renders original procedural Staunton-inspired geometry, wood textures and tournament lighting. Rapier 0.19.3 (Apache-2.0) is lazy-loaded for physics. chess.js 1.4.0 (BSD-2-Clause) handles legality. A dedicated Web Worker lazily serves locally hosted Stockfish 17.1 NNUE Lite single-threaded WebAssembly. `scripts/engine.mjs` copies the pinned upstream binary and GPL notices at build time. [Complete browser-engine source and build scripts](https://github.com/nmrugg/stockfish.js/tree/v17.1.0) · [Engine provenance](public/engine/PROVENANCE.md).

The statistical worker can be terminated and recreated without affecting the active board. The chess clock uses elapsed monotonic time and the game state is separate from physics. On return from a saved session, clocks resume on explicit input. Board artwork, symbols, physical models, procedural audio and presentation were authored for this project.

### Known scope

The standard dead-material cases and most ordinary timeout scenarios are handled. Arbitrary dead positions, conditional claims, tournament penalties and arbiter decisions are outside the training rules. The visual knight, centre of mass, friction, clearance and motor trajectories are approximations. The movement marker does not simulate human anatomy. Practice supports pauses. The clock recovers large suspension gaps by comparing the monotonic and wall clocks. Large forward wall-clock corrections are indistinguishable from sleep. The browser’s interaction timings and simulated times are separate datasets.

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

Codex implemented the project with an OpenAI GPT-6 family coding model. The exact model variant and token-usage measurement were unavailable.

### Release verification

The completion run passed 16 automated tests and Chromium interaction tests at ten viewport sizes. Stockfish reported a winning line or evaluation for each of the 15 positions at a 140,000-node search budget. Bounded exhaustive legal-move tests also checked the exact mate-in-two and mate-in-three positions and confirmed a study with multiple mating moves. The [position audit](qa/challenge-verification.json) records the UCI moves and evaluations. [Release validation logs](https://github.com/olgaiv39/advent-of-slop-17-sport-simulation/actions/runs/50274111652)

In the Ubuntu Chromium runner with SwiftShader, the 1440 × 900 board canvas was ready at 833 ms. Initial resources transferred 654,119 bytes over loopback, excluding the HTML document. An observed camera transition averaged 39 ms over 20 animation frames. The desktop JavaScript heap sample was 6.44 MB. The lazy Stockfish loader and WASM total 7,301,413 bytes. The browser’s opening-pawn trial took 4.33 s wall time under software rendering. A five-condition Monte Carlo experiment with 10,000 samples per condition took 3.34 s in the worker. Peak memory and measurements on the older Intel MacBook were unavailable.
