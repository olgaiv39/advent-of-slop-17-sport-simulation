# Rendering, engine integration and licences

[The Grandmaster’s Table](../README.md)

## Architecture and licenses

Local Three.js 0.180.0 (MIT) renders original procedural Staunton-inspired geometry, wood textures and tournament lighting. Rapier 0.19.3 (Apache-2.0) is lazy-loaded for physics. chess.js 1.4.0 (BSD-2-Clause) handles legality. A dedicated Web Worker lazily serves locally hosted Stockfish 17.1 NNUE Lite single-threaded WebAssembly. `scripts/engine.mjs` copies the pinned upstream binary and GPL notices at build time. [Complete browser-engine source and build scripts](https://github.com/nmrugg/stockfish.js/tree/v17.1.0) · [Engine provenance](../public/engine/PROVENANCE.md).

The statistical worker can be terminated and recreated without affecting the active board. The chess clock uses elapsed monotonic time and the game state is separate from physics. On return from a saved session, clocks resume on explicit input. Board artwork, symbols, physical models, procedural audio and presentation were authored for this project.

### Known scope

The standard dead-material cases and most ordinary timeout scenarios are handled. Arbitrary dead positions, conditional claims, tournament penalties and arbiter decisions are outside the training rules. The visual knight, centre of mass, friction, clearance and motor trajectories are approximations. The movement marker does not simulate human anatomy. Practice supports pauses. The clock recovers large suspension gaps by comparing the monotonic and wall clocks. Large forward wall-clock corrections are indistinguishable from sleep. The browser’s interaction timings and simulated times are separate datasets.
