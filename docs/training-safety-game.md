# Safety & APD training game

The trainer prepares the `safety` template and explicitly releases it. Day-two attendance, the existing five-second start window, server timestamps and +2-second wrong-check penalties apply. The single mission completes only after all five server-validated stages. A completed mission contributes 100 game points under the existing final ranking, with server elapsed time including penalties added once. No attendance or completed assessment results are fabricated.

The final board uses the existing order: attendance/participation points, total pre/post/game results, then total completion time. It remains locked until the trainer opens the three-minute claim window. At its end a snapshot is saved once; repeat reads use that snapshot. An index supports completed-response lookups. The current 12-participant ranking took approximately 7.4 ms in a database EXPLAIN ANALYZE; network and page-rendering time are additional.

The content is a general-awareness simulation, not a site-specific switching/LOTO procedure. PPE selection is tied to the stated material-handling task and area signs, not a universal electrical PPE list. Damaged PPE is rejected. Work requiring energy isolation is referred to authorized personnel and site procedures, including all energy sources, stored energy and verification.

Content references:
- https://www.osha.gov/personal-protective-equipment
- https://www.osha.gov/etools/lockout-tagout/tutorial/application-energy-control

Validation:
- `tests/training-safety.sql`: isolated session and rollback; stages cannot be skipped; wrong checks, retries, elapsed time and final combined ranking verified.
- `tests/training-safety.dom.cjs`: hazard hotspots, APD selection, sequence controls, decisions, server-stage resume and legacy game renderer.

No production round is launched, no final board is opened, and no real participant record is modified during validation.
