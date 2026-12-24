# Chess rules, physical models and references

[The Grandmaster’s Table](../README.md)

## Models and references

- [FIDE Laws of Chess](https://handbook.fide.com/chapter/e012023) and [FIDE equipment specifications](https://handbook.fide.com/chapter/ChessEquipmentWithoutElectronicComponenets032026). Tournament dimensions inform the artwork and physics. The illustrative mass, friction and restitution ranges are experimental inputs.
- [MacKenzie’s review of Fitts’ Law](https://www.yorku.ca/mack/hci1992.html) and [Flash & Hogan’s minimum-jerk model](https://doi.org/10.1523/JNEUROSCI.05-07-01688.1985). Physical execution uses (a+b\log_2(1+D/W)) for individual reaches, lifts to a configurable clearance, and accounts for additional handling. Coefficients and clock-reaching assumptions are editable and have not been calibrated to player measurements.
- [FIDE rating regulations](https://handbook.fide.com/chapter/B022024) and [Van Harreveld et al., chess under time pressure](https://ejwagenmakers.com/2007/HarreveldEtAl2007.pdf). The surrogate uses separately sampled move schedules and rating outcomes, with flags replacing rating outcomes when clocks expire first. Expected score includes draws. Seeds and common random numbers reproduce paired comparisons. Wilson intervals describe proportions and Hoeffding bounds describe mean score and paired differences conditional on the specified model.
- [Rapier](https://rapier.rs/docs/user_guides/javascript/rigid_bodies/) integrates SI-unit compounds, Coulomb contact and continuous collision detection. The held piece follows separate minimum-jerk lift, horizontal transport and descent segments. It becomes dynamic on release. Capture removal and castling’s second piece have their own segments. Board square size and piece scale are independent controls. The energy residual includes friction, impacts, damping and solver error. The angular energy plot uses a mean principal inertia.
- Challenge positions are original study exercises verified by Stockfish. The sample PGN is an illustrative sequence. The Monte Carlo move mix and match length are synthetic. Online game timestamps are not used as over-the-board measurements.
