# Calculator conventions awaiting review

This working file tracks proposed changes to [AGENTS.md](AGENTS.md). Remove each item once decided. The proposals below describe the implementation in [RC Timing](rc_timing.html) as of 2026-12-29.

| ID | Decision for review |
| --- | --- |
| RC-03 | For time-dependent circuits, keep the toolbar operating-point schematic and add a separate transient schematic beside the plot. Check initial conditions, current sign and threshold timing in LTspice. |
| RC-04 | Distinguish an allowable delay window from sample-time uncertainty. Allow absolute tolerances around zero volts or zero seconds, limit time to nonnegative values, and flag any tolerance combination with no finite crossing. |
