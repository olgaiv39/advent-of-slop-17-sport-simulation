# Stockfish 17.1 · lite-single

The build copies an unmodified lite single-threaded WebAssembly engine from npm `stockfish@17.1.0`.
It runs as a separate program in a dedicated Worker and exchanges UCI messages with the application.

- [Exact browser port source and build scripts, v17.1.0](https://github.com/nmrugg/stockfish.js/tree/v17.1.0)
- [Source archive for the browser port](https://github.com/nmrugg/stockfish.js/archive/refs/tags/v17.1.0.tar.gz)
- [Stockfish 17.1 upstream source](https://github.com/official-stockfish/Stockfish/tree/sf_17.1)
- [GPLv3 license distributed with the engine](./COPYING.txt)

The exact packages, integrity, browser bundle, and neural network are pinned by the package lock and the upstream release.
