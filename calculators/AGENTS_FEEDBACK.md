# Calculator conventions awaiting review

This working file tracks proposed changes to [AGENTS.md](AGENTS.md). Remove each item once decided. The proposals below describe the implementation in [RC Timing](rc_timing.html) as of 2026-12-29.

| ID | Decision for review |
| --- | --- |
| RC-01 | Adopt the nonpolar capacitor symbol for known capacitance. Use two equal 36 px plates with a 10 px gap, or 26 px plates with an 8 px gap in compact layouts. Keep 20 px leads in both views. |
| RC-02 | For an ideal capacitor without a catalog selection, list the reference, capacitance and tolerance. Leave the footprint, part number and stresses unassigned until a physical part is specified. |
| RC-03 | For time-dependent circuits, keep the toolbar operating-point schematic and add a separate transient schematic beside the plot. Check initial conditions, current sign and threshold timing in LTspice. |
| RC-04 | Distinguish an allowable delay window from sample-time uncertainty. Allow absolute tolerances around zero volts or zero seconds, limit time to nonnegative values, and flag any tolerance combination with no finite crossing. |
