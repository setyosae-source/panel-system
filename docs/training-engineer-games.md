# Production engineer games

The training menu now contains only Belanja Engineer, Setting Unit, Monitoring & Alarm, Perawatan Unit, and Safety & APD. Legacy templates are marked inactive; historic rounds and stored results are retained. The four engineer games reuse the approved standalone demo's questions and SVG illustrations, with production renderers and server-owned progress instead of demo scoring.

- Shopping: five specification-selection missions, with multi-selection and cart drag/drop.
- Setup: four numeric HMI missions, decimal comma entry, slider and increment controls.
- Monitoring: seven alarm simulations, each requiring an inspection before a corrective-action choice. Earth fault and inverter fault are included; battery test is excluded.
- Care: five mock-up tasks. Correct cleaning tools are required before dust can be removed; replacement parts require removal of the old component and matching the supplied specification card.

Each game is a trainer-released round with the existing five-second participant Start window. Only the server validates stage progression and completion. Wrong checks retain the existing two-second penalty. A completed round contributes 100 points and server elapsed time including penalties to the final training ranking. The final three-minute attendance/scoreboard window is unchanged.

Validation uses an isolated session with rollback: all 21 missions, tool/removal gates, monitor inspection gates, retry handling, completion and combined scoreboard totals. DOM tests cover the four renderers and their real submission payloads. No production round is automatically started and no participant answer or score is changed by deployment.
