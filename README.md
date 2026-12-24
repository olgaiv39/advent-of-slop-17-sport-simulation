# The Grandmaster’s Table

*The Physics of Time Pressure* is a playable chess table and experimental laboratory for [Advent of AI Slop, Day 17](https://advent-of-slop.quesma.com/day/17/). [Open the live application](https://olgaiv39.github.io/advent-of-slop-17-sport-simulation/).

## At the table

- **Play.** Select or drag a piece, or enter SAN or coordinate notation in Position & notation. Match settings configure local play, an opponent or a demonstration using Stockfish, Fischer time controls, the manual clock, board materials and graphics quality. A manual placement takes effect on the board immediately, and pressing the active side starts the opponent’s clock. Space also presses the clock while focus is outside a control. The board supports a keyboard square grid, four camera angles, flipping and a 2D view.
- **Last 10 Seconds.** Start one of 15 endgame positions on a short clock and convert against Stockfish. Best remaining times are stored locally. Move telemetry and tape replay are available after an attempt.
- **Physics Lab.** Thirteen deterministic trial configurations run in Rapier at 240 Hz. Run, pause, step, replay, compare, and export a trace. The lab separates reaction, pickup, transport, placement, special handling and clock reach. The press marker shows a modelled 3 mm button stroke. The reference trace freezes the currently recorded sample.
- **Simulation.** Compare rating gaps, 0/1/2/3/5-second increments, hand and clock side, speed and recovery, move classes, or a supplied PGN. The supplied PGN uses the same profile for each colour across both clock positions. Export a report PNG, chart PNG, CSV or full JSON configuration. The engine demonstration plays complete legal moves on a single shared Stockfish worker.

## Local development

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
```

## Documentation

- [Chess rules, physical models and references](docs/models.md)
- [Rendering, engine integration and licences](docs/architecture.md)
- [Local setup, numerical tests and release verification](docs/validation.md)

## How it was made

Codex implemented the project with an OpenAI GPT-6 family coding model. The exact model variant and token-usage measurement were unavailable.

## Docker

Run `docker compose up --build` to serve the production build locally. See the [Docker guide](docs/docker.md) for the port, development and validation commands.
