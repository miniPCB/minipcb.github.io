# Calculator notes for AI agents

Use the [shared conventions](#shared-conventions) across the calculators. Then
read the [section for the calculator](#calculator-specific-conventions) you are
changing. The calculator-specific sections define its topology, solve modes,
catalog behavior and exceptions to the shared defaults. The
[migration guide](README.md) lists the files needed to publish each tool.
Apply these conventions to calculator pages, shared JavaScript, schematics
and exports within the task's existing authorization.

## Shared conventions

### Global calculator buttons

Use these labels, locations and actions wherever the calculator supports the
corresponding feature. Keep existing export buttons available when adding
another export. Use native buttons for commands and links for file downloads
with a ready URL. Give icon-only actions accessible names and visible focus.

| Control | Placement | Action |
| --- | --- | --- |
| **Download circuit** | Top right inside the schematic frame, opposite the logo. Follow [Ohm’s Law](ohms_law.html) and [Voltage Divider](voltage_divider.html). Use a download icon and label in a 178 × 36 px desktop control, and a named 44 × 44 px icon on phones. | Open the branded format chooser for the circuit or selected preview displayed when activated. Offer SVG, PNG, JPEG and BMP and focus SVG initially. Name files from the committed title with `_circuit` and the format extension (`.svg`, `.png`, `.jpg`, `.bmp`). Close after a successful download. Close or Escape dismisses the picker, cancels pending generation and returns focus to the trigger. Show failures in the picker and let the user retry. |
| **Download SVG ↓** / **SVG ↓** | Toolbar, where a direct SVG export is provided. | Immediately download the existing SVG with its established scope and filename. Preserve this action when adding Download circuit. |
| **LTspice ↓** | Toolbar. | Download the current nominal circuit as a standalone LTspice `.asc` schematic with the [source and download box](#exports-traceability-and-verification). Download directly for a single analysis. For multiple analyses, open one simulation chooser like [RC Timing](rc_timing.html) and focus the analysis that answers the calculator's main question. Give the button an accessible name that identifies the schematic file type. |
| **Markdown ↓** | Toolbar. | Directly download a `.md` report for the current circuit, including its title, calculated results, applicable tolerance ranges and source attribution. |
| **Copy BOM** | In or next to the parts list. | Copy the displayed BOM as tab-separated text and show the manual-copy fallback when clipboard access fails. Follow the BOM conventions below. |
| **Memory** | Left edge of the page, or bottom left on phones, with an entry count. | Open or close the saved calculation drawer. The drawer’s **×** and Escape close it and return focus to the tab. |
| **Circuit Characteristics** | Right edge of the page. | Open or close the characteristics drawer. The drawer’s **×** and Escape close it and return focus to the tab. |
| **Copy** | In the Circuit Characteristics drawer header where supported. | Copy the displayed characteristics as spreadsheet-ready tab-separated text. Use an accessible name that identifies the content and show the manual-copy fallback when clipboard access fails. |
| **Desktop view** / **Fit to screen** or **Mobile view** | Above the schematic on phones where both views are supported. | Switch between the fitted phone layout and the full desktop schematic. Label the button with the view it will open and preserve the current calculation and selection. |
| **Find …** / topology choices | Mode rail next to the schematic on desktop and above it on phones. | Select the named solve mode or topology and update the circuit. Use `aria-pressed` for the active choice and identify the known quantities for solve modes. Use the calculator’s own mode names. |
| **Apply** / **Save changes**, **Cancel**, **×** | In editors and dialogs. Use the check-mark Apply button in the inline title editor. | Apply or save commits the displayed edits. Cancel and Close dismiss the editor and discard its uncommitted changes. Escape dismisses a cancellable editor and focus returns to its trigger. |

The Memory drawer uses the same actions across calculators. Click an entry
name or **Restore calculation** to recall it, its chevron to show or hide
changes, and its pencil or **Rename** to edit its name. **Save now** stores the
current valid calculation. **Autosave** toggles automatic saving. **Delete
calculation** removes the selected entry, **Delete group…** confirms removal
of a named group, and **Clear memory** clears the stored history and its
Original baseline.

Framed images include the schematic, title, embedded logo, build stamp,
operating-point tiles and keys inside the frame. Export static artwork with
the same view and values as the captured circuit. Keep page navigation,
editing controls, drawers and parts reports outside the image. Use the shared
`js/circuit-image-export.js` encoder for the four formats.

### Workflow and reference implementations

- Use [Ohm's Law](ohms_law.html) as the reference for basic schematic editing,
  the inline title and construction menus. Use [Voltage Divider](voltage_divider.html)
  for full-size resistor cards and [LED Current](led_current.html) for compact
  resistor cards, supply controls and the ratings dialog. Follow the user's
  named reference where one is specified.
- When asked to make one calculator like another, compare the title, schematic
  editors, component menus, readouts, Memory and exports before implementing.
  Inspect the reference HTML, CSS and JavaScript. Match placement, styling,
  dimensions, how controls open and apply changes, focus handling and the
  exported representation. Match unit selectors, known and calculated states,
  tolerance presets and custom entry where applicable. Use the target
  calculator's own components and topology. Keep a standalone calculator's
  implementation in its own files and use shared modules for common services
  such as Memory.
- Where the circuit supports construction, anchor a compact menu to the
  selected symbol or part control. Support the reference's click, tap, context
  menu and keyboard entry points. Apply supported series, parallel and removal
  actions directly from the menu. Protect the last required part, keep the menu
  within the viewport and return focus to the appropriate schematic control.
- Assign the lowest available reference designator within each prefix and the
  calculator's numbering scheme. With R1 and R3 in use, assign R2 next. Use the
  current topology after recall as well as after editing, and preserve the
  designators of existing parts.

### Schematic drawing

- Use blue `#54d2ff` for ordinary nets, including internal connections and
  ground. Use red `#ff8e8e` for calculated voltage nets. Keep each net's runs,
  branches, junction dots and terminal outlines consistent. Reserve neutral
  gray for text and UI borders.
- Use [Voltage Divider's VTOP](voltage_divider.html) as the shared reference
  for named voltage source symbols. Place an open chevron at the free end of
  the feed, pointing away from the circuit. Rotate the symbol to follow the
  horizontal feed or vertical rail. Draw the shaft on the wire axis from the
  tip to the open end of the chevron, followed by a 20 px symbol-colored lead.
  Leave at least 6 px of net-colored wire between the lead and the next symbol.

  | Element | Full-size schematic | Compact schematic |
  | --- | --- | --- |
  | Chevron width across the wire × depth along it | 20 × 14 px | 16 × 10 px |
  | Stroke width, with rounded caps and joins | 3 px | 2.5 px |
  | Net label font size | 20 px | 15 px |
  | Net label baseline above the arrow tip | 18 px | 14 px |

  Use `#6ee7ac` for the known source arrow and its lead, and `#ff8e8e` for
  a calculated source. Color the word label and the wire after the lead blue
  `#54d2ff` for a known net and red `#ff8e8e` for a calculated net. Set the
  label in regular-weight `Consolas, 'Courier New', monospace`. Keep text
  upright. Center it on the axis of a vertical rail, or align its near edge
  with the tip on a horizontal feed so the text extends along the feed toward
  the circuit. Choose the voltage card position from
  [component card placement](#component-card-placement). Use the same
  symbol, label, colors and placement in the circuit export.
- Use [Voltage Divider's VMID](voltage_divider.html) as the shared reference
  for a named output terminal. Draw a horizontal run ending at the left rim
  of an open circle. Fill the circle with schematic background `#101823` and
  draw the wire, outline, connected junction dot and label in the net color.
  Use `#54d2ff` for an ordinary net and `#ff8e8e` for a calculated voltage.
  Set the label in regular-weight `Consolas, 'Courier New', monospace`.

  | Element | Full-size schematic | Compact schematic |
  | --- | --- | --- |
  | Terminal radius and outline | 6 px radius, 3 px stroke | 4 px radius, 2.5 px stroke |
  | Junction dot radius | 5 px | 4 px |
  | Horizontal output wire | 3 px, or 4 px for a calculated output | 2.5 px |
  | Label size | 20 px | 14 px |
  | Label position relative to terminal center | Start-aligned, 16 px right, baseline 6 px down | End-aligned on the center x-coordinate, baseline 12 px up |

  Reserve room for the label within the frame and clear of cards and wires.
  Keep it at the terminal when an information card or operating-point block
  also displays that voltage. Carry the terminal and label into schematic
  exports with the same formatting.
- Use green `#6ee7ac` for known symbols, red `#ff8e8e` for calculated
  symbols and yellow `#ffcf73` for missing data. Transition to the net color
  at the end of the symbol lead.
- Use IEC rectangular resistors. The full-size body is 20 × 52 px and the
  compact equivalent body is 14 × 38 px. Draw 20 px leads of equal length in
  the symbol color at both ends, in full and compact schematics. These are
  drawing dimensions. Reserve space for leads, labels and reference designators.
- Align each resistor to its wire and center full-size symbols in their rows.
  Follow [component card placement](#component-card-placement) for the
  permitted positions. Grow series, parallel and mixed circuit layouts as
  needed to keep cards, wiring and labels clear.
- Avoid four-way junctions. Offset connected branches along the same net to
  form separate three-way junctions, each with its own dot in the net color.
  Leave ordinary bends and unconnected crossings without dots. Preserve
  the offsets in compact layouts and circuit exports.
- Draw LED emission as two short parallel arrows with open heads angled
  downward about 45° away from the diode.
- Use the [Optocoupler](optocoupler.html) phototransistor as the BJT
  drawing reference. In the upright layout, draw a vertical 32 px base bar
  with the base lead perpendicular to its midpoint when the pin is exposed.
  Put the collector above the emitter and use separate diagonal legs with a
  24 px horizontal run and about 14 px of rise or fall. Use 3 px symbol
  strokes at full size and 2 px strokes in the compact schematic.
- Draw the emitter arrowhead as a filled triangle in the symbol color,
  12 px long along the emitter leg and 12 px wide across it in both
  layouts. For NPN, point it away from the base with its tip at the emitter
  bend. For PNP, point it toward the base along the emitter leg and leave
  clearance to the base bar. Keep arrowheads clear of unrelated wiring and
  preserve their shape and size in exports.

### Component card placement

For new or revised schematics, choose from the following positions. The
first position is preferred. Try the remaining options in order when a
wire, label, adjacent part or frame edge would interfere. A calculator
may specify which listed option to use. Keep the same choice while values,
solve modes or selected parts change if the geometry still fits.

Measure in SVG units at 1:1 scale. Horizontal and vertical refer to the
lead axis, including for capacitors. Anchor cards to the actual symbol
coordinates. Compute those coordinates once for the drawing, editors and
exported cards. Changing the card height must preserve its anchor.

| Symbol and orientation | Allowed positions in order | Alignment and separation |
| --- | --- | --- |
| Resistor, capacitor, diode, LED or other two-terminal part, horizontal leads | Above, below | Center the card on the body midpoint in X. The nearest card edge is 48 px from the wire axis. Put the reference in the gap, centered on the same X. |
| Same parts, vertical leads | Right, left | Center the card on the body midpoint in Y. Leave 24 px from the outside of the body or plate to the card. Put the reference on the opposite side, 8 px beyond the body or plate. |
| Source chevron or terminal pointing left | Below, above, inline to the left | For below or above, align the card's left edge with the tip or terminal center in X. |
| Source chevron or terminal pointing right | Below, above, inline to the right | For below or above, align the card's right edge with the tip or terminal center in X. |
| Source chevron or terminal pointing up | Right, left, inline above | For right or left, align the card's top edge with the tip or terminal center in Y. |
| Source chevron or terminal pointing down | Right, left, inline below | For right or left, align the card's bottom edge with the tip or terminal center in Y. |
| Circular voltage or current source, horizontal leads | Above, below | Center on the circle in X, with 24 px clear of its rim. |
| Circular voltage or current source, vertical leads | Right, left | Center on the circle in Y, with 24 px clear of its rim. |
| Transistor, optocoupler or device block, principal pins on left and right | Above, below | Center on the body in X and leave 24 px clear of the body and any pin text. |
| Same devices, principal pins on top and bottom | Right, left | Center on the body in Y and leave 24 px clear of the body and any pin text. |

- A terminal points away from its incoming wire. For the first two port
  options, place the nearer card edge 32 px from the wire axis. If the
  net name occupies that side, use 48 px. For the inline option, center
  the card on the extended wire axis beyond the tip, leaving 10 px
  between the card and the outermost tip, rim or label. Keep the net
  name at the symbol. The full-size Optocoupler VDRIVER uses inline left.
- **Shared column on a vertical rail.** For a source above a series
  component and a shunt to ground, try one vertical rail with the output
  branching sideways at the junction. Place the source and series-part
  cards on opposite sides so their heights can overlap without stacking
  both above the output. Use the side opposite the output for the shunt
  card. The up-pointing source can share that column on either side.
  In this option align both card edges to the shunt card, using its
  width and body clearance in place of the usual port width and gap.
  Keep the source card top at the tip. Check the series reference fits
  between the source card and the body, and the output clears the series
  card. Mirror the entire arrangement if the output needs to exit left.
- Reserve at least 12 px between separate cards, and keep wires, dots,
  references, labels and ground symbols outside all cards. Allocate room
  for optical arrows and other symbol details before choosing a side.
  Keep cards upright in every orientation. Do not slide individual cards
  along the lead axis or move them diagonally into spare space.
- If no listed position fits, enlarge the row or column, then use the fitted
  overview when needed. In that layout keep the labeled symbols together
  above a separate editor grid. Order cards from source to load. Use two
  equal columns only when controls and stress values fit, otherwise stack
  full-width cards. Keep timing and analysis inputs in a separate group.
  Ground and junction dots have no cards.
- For any additional symbol orientation, document its permitted placements
  and reference point here when implementing it. Check both the live and
  exported coordinates to within 1 px, including the narrowest full layout,
  compact view, all solve modes and cards with extra control rows. Check
  that suggestions stay anchored to the value row after reflow.

### Circuit titles

- **Manual Title** is the default for every calculator. Show the calculator
  name when the title is blank or missing from an older save. Keep an
  applied name unchanged across mode changes, input edits and later saves.
- **Automatic Title** is optional. Enable it only where the calculator's
  section specifies how to build the title. Derive it from the active
  settings until the user applies a different, nonblank name. That switches
  the circuit to Manual Title. Opening the editor, applying unchanged text
  or canceling leaves the mode alone. Clearing the name and applying
  restores Automatic Title on calculators that opt in.
- Store the user's override separately from the generated text. Recall each
  calculation with its own title behavior. Group Memory by custom title
  only and keep automatic entries in their normal time-based sessions.
  Renaming a Memory entry changes only its label.
- Use the displayed title in export dialogs, artwork and reports. Preserve
  existing filenames for automatic titles and use the custom name for
  manually named downloads. Verify both modes through edit, save, recall
  and export on calculators that support automatic titles.
- Center the editable title in the circuit frame and edit it inline. Support
  pointer and keyboard activation, Enter or Apply to commit, and Escape or
  leaving the field to cancel. Return focus to the title on apply or Escape.
  Keep the title readable and clear of the logo, build stamp and wiring on
  phones and desktops. Wrap long titles and reserve space for extra lines
  before placing the first circuit element or readout.

### Schematic editors and readouts

- Keep active values, tolerances and package controls populated and editable
  directly on the schematic where the solve mode marks them as known. Preserve
  the selected mode and other physical parts when editing one resistor. When
  reorganizing SVG editors, preserve the active source controls and their
  labels because they carry input state and metadata. Keep required backing
  fields hidden and inert, including during validation. Remove obsolete dialog
  handlers and styles when removing their entry point. A focused part editor
  may expose catalog-specific settings.
- Accept typed unit suffixes in quantity editors. Synchronize the multiplier
  and convert to base units once before computing values or catalog matches.
  Keep the calculator's own unit and tolerance choices.
- For catalog-enabled resistor editors, open Nearest catalog values in each
  solve mode. Offer up to six distinct values from the chosen footprint and
  eligible grades, sorted by distance in ohms, with the percentage difference
  at right. Refresh the list while typing and support keyboard and touch.
  Apply a known value within the current mode. When a choice replaces the
  calculated resistance, ask which quantity to solve and preserve other parts.
- Use the [Voltage Divider](voltage_divider.html) and [LED Current](led_current.html)
  `schematic-nearby` lists as the reference for Nearest catalog values.
  Place the list 4 px below the resistance editor row. On desktop, align it
  to the full row, including the unit control, widening as needed to fit
  both columns on one line. In compact schematics, use the available
  schematic width with 12 px side insets.

  | Element | Formatting |
  | --- | --- |
  | Panel | 4 px padding, 1 px `#6a8ca5` border, 6 px corners, `#142535` background |
  | Caption | 11 px system sans-serif in `#a8bece`, padding 2 px top, 3 px sides, 5 px bottom |
  | Recommendation row | Full-width flex row with space between columns, 4 px minimum column gap, 5 px vertical and 3 px horizontal padding, 3 px corners |
  | Left column | 13 px monospace in `#c6e3ff`, resistance in engineering units with a space before the unit, such as `4.7 kΩ` |
  | Right column | 11 px monospace in `#a8bece`, right-aligned. Show `exact` for a match, otherwise show the signed percentage, typically with up to two decimal places and no trailing zeros |
  | Interaction | Transparent rows by default, `#24445a` on hover or keyboard selection. Use content-height rows on desktop and at least 44 px touch targets at viewports up to 780 px |

- Use these dimensions for detailed resistor cards, measured from the card's
  upper left.

  | Element | Full-size card | Compact card |
  | --- | --- | --- |
  | Card | 252 × 156 px where space permits, 12 px field inset | 198 px tall before extra control rows, 8 px field inset |
  | Reference | Bare ref des, 18 px monospace, 12 px from the left and baseline at 24 px | Same |
  | Value and unit | Top at 34 px, 36 px high, 24 px value, 3 px gap to a separate unit selector when present | Top at 44 px, 44 px high, 16 px native editor text |
  | Tolerance and package | Top at 82 px, 36 px high, two equal columns and a 12 px gap, 20 px text | Top at 96 px, 44 px high, 5 px gap, 16 px native editor text |
  | Stress divider | 8 px below the controls, 1 px high | Same |
  | Pstress and Vstress | 10.5 px muted labels left-aligned, 16 px percentages right-aligned, 12 px between cells | Same typography, stack cells at a 23 px pitch when the inner width is below 180 px |

  Use a borderless `#142535` card with 10 px corners. Editable controls use
  `#1e3547` fill, a 1 px `#6a8ca5` border and 6 px corners. Use `#c6d7e5`
  for tolerance, `#6ee7ac` for known values and package, and `#2b4152` for
  the stress divider. Over-limit stress uses red `#ff8e8e` and a compact FAIL
  badge beside the ref des. Keep each label and percentage on one line. Stack
  tolerance above package when the labels and arrows need more room, and grow
  the card by the added row and gap. Give each mobile control a 44 px touch
  target, including entry to the ratings dialog. Preserve the hierarchy,
  insets, alignment and colors in the schematic export. Show nominal Pstress
  and Vstress below tolerance and package, and open the ratings and design
  limits from the stress readouts.
- Follow LED Current's independently editable voltage card. Place the net
  name above the voltage and unit and put a full-width tolerance dropdown
  below it, with the same presets and Custom option. Use a 232 × 124 px
  desktop card where space permits, 34 px controls at y offsets 40 and 82,
  and 24 px value text and 20 px tolerance text, respectively. Use 44 px
  controls on phones. Carry the source tolerances into Memory and exports.
- Follow LED Current's Pstress and Vstress ratings dialog. Show the selected
  part or footprint reference, two shared percentage selectors and a live
  Part rating and Design limit table for power and working voltage. Include a
  collapsed Ratings by footprint table with the current footprint highlighted
  and a manufacturer datasheet link. Treat edited limits as a preview until
  Apply. Focus the relevant limit on open and return focus to the stress
  readout on close.
- Default to a fitted circuit and readable controls on phones. Retain the
  physical part editors when the overview uses equivalent symbols. Collapse
  secondary analysis and BOM data. Use at least 44 px touch targets and 16 px
  native input text. Support ordinary editing without sideways scrolling or a
  right click. Offer Desktop view on phones to restore the full schematic and
  information. Preserve circuit state, selected solutions, build identity and
  Memory across layout and disclosure changes. Keep touch construction menus
  accessible in either view.

#### Capacitor ratings and derating

- For every capacitor editor, use [RC Timing's C1](rc_timing.html) as the
  reference. Use the passive component card dimensions above. Add a family
  and DC voltage rating row between the footprint row and stress divider.
  Increase the height by one control row and 8 px. Use one full-width
  **Vstress** button below the divider with the label left and nominal
  percentage right. When derated, show the allowed percentage between them.
  Keep the whole row clickable, keyboard accessible and at least 44 px
  tall on phones. Give it a visible focus outline and an accessible name
  identifying the component, stress and purpose.
- Open a voltage-only dialog for that capacitor. Show its reference, part
  number or family, package, dielectric and available datasheet link.
  Focus **Voltage limit**. Reuse the resistor percentage choices and spell
  them out as **90% of rating**, for example. Start at 100% of rating,
  including for saved components with no limit setting. Omit power controls
  and Pstress. Preview the rated voltage, design limit, nominal and
  worst-case peak voltages and both stress percentages as the choice changes.
  Apply commits. Cancel and Escape discard the preview. Return focus to
  Vstress on close.
- Store the allowed percentage per capacitor, independently of the part
  rating and all resistor limits. Preserve it through part changes, solve
  modes and Memory. Compute the design limit as rated DC voltage times
  the allowed percentage divided by 100. A 25 V part at 90% allows 22.5 V.
  Compute Vstress as 100 times peak absolute voltage **across the capacitor**
  divided by that limit. Use the actual circuit model for the peak. An
  unloaded first-order step reaches its extrema at its endpoints. Check
  tolerance corners separately. Show FAIL for nominal overload and a
  separate warning when only the worst case exceeds the limit. Report the
  actual peak and the applicable design limit.
- Keep the original rating and order code in the catalog and BOM. Use
  the same stress calculation for live cards, parts lists, copied BOMs,
  circuit images, characteristics and reports. Include the allowed percentage
  and design limit with rating details. Keep derating out of the electrical
  model and LTspice parameter values. Verify preview, cancellation, recall,
  rating changes, tolerance-only warnings and exported values.

### Information blocks and standard messages

#### Operating-point tiles

- Keep four nominal operating-point tiles inside the frame under the circuit
  and above the keys, with the green Known key first and the red Calculated
  key second. Use no section heading. The default palette in reading order
  is blue `#75d5ff` on `#12354b`, green `#81e6b8`
  on `#143d35`, amber `#ffd083` on `#44331c`, and violet `#d0acff` on
  `#2c2348`. Apply each accent to the left stripe, caption and right-aligned
  monospaced value. Use the quantities and order specified for the calculator.
  When a tile shows a range, put one right-aligned line below the nominal
  value using LED Current's lower-to-upper format, such as `4.9975 mA to 5.094 mA`.
  Include the unit on each bound and use the same wording in circuit exports.
  Reflow tiles on phones and preserve the tiles and keys in framed exports.

#### Response charts and tolerance shading

Use [RC Timing](rc_timing.html) for time-domain response charts and
[Voltage Divider](voltage_divider.html) for selectable chart axes. Apply
the following defaults to new charts with continuous traces. Keep existing
scatter plots and their series keys intact.

- Use a `#142535` panel with 10 px corners. Center a 16 px `#eaf6ff`
  monospaced title in title case above the plot, such as **Capacitor
  Voltage**. Put the signal and unit at the upper left, such as **VCAP
  (V)**. Center the X-axis label below the ticks. Use 11 px `#c6e3ff`
  axis labels and 12 px `#a8bece` ticks in engineering units. For a
  single fixed signal, use its trace color and 13 px type for the Y-axis
  label and readout. Reduce tick density and round tick labels on small
  screens. Preserve the full readout precision for samples and crossings.
- Chart color identifies the physical quantity or timing event. Use blue
  `#54d2ff` for voltage, green `#6ee7ac` for current, amber `#ffd083` for
  the threshold and its nominal crossing, and violet `#d0acff` for the
  chosen sample. A shaded band uses its signal's color and shows the
  range across tolerances. Keep this convention for inputs and calculated
  results alike. Identify every signal with text as well as color.
- When the plotted quantity can change, make the title and corresponding
  axis label open the same chooser. Use `#1e3547` fill, a 1 px `#6a8ca5`
  border, 4 px corners, a down chevron and a 44 px touch target. On hover
  and keyboard focus use `#29445a` fill and `#8addff` stroke. Support click,
  touch, context menu, Enter and Space. Escape dismisses the chooser.
  Return focus to the activating control. Leave fixed axes as plain text.
- Keep the title clear of readouts. When the title and Y-axis control fit
  side by side with separate hit areas, share one header row. Stack them
  at narrower widths. Preserve the plotting height while removing unused
  legend space. Place each readout according to its signal type below.
- When a source step and its response share a time axis, align the plot
  edges, time ticks, sample cursor and sample window across panels. Draw
  both sides of a discontinuity at the same X coordinate. State the
  assumption used for any time shown before the step.

| Element in drawing order | Appearance |
| --- | --- |
| Grid | 1 px solid `#a8bece` at 12% opacity |
| Crossing-time uncertainty | Full-height vertical rectangle from earliest to latest crossing on every synchronized plot, `#ffd083` at 13% opacity. For an unbounded latest time, extend to the right edge and center two right-pointing amber chevrons in the adjacent gutter. |
| Sample-time uncertainty | Full-height vertical rectangle from earliest to latest sample, `#d0acff` at 14% opacity |
| Threshold uncertainty | Full-width horizontal rectangle between threshold limits, `#ffd083` at 13% opacity |
| Response uncertainty | Closed polygon along the upper bound and back along the lower bound, trace color at 20% opacity with no stroke |
| Nominal voltage | 2.5 px solid `#54d2ff`, no fill |
| Nominal current | 2.5 px solid `#6ee7ac`, no fill |
| Threshold | 1 px horizontal `#ffd083` line with 6 px dashes and 5 px gaps. Mark an actual crossing with a filled 4 px radius dot of the same color. |
| Nominal crossing time | On the threshold plot, extend the amber dash pattern vertically from the crossing dot to the time axis. On synchronized plots, draw the same vertical guide across the full height and mark each signal's value at that time with an amber dot. Point an 8 px wide, 6 px tall amber triangle up at that time from below each axis. |
| Sample | 1 px solid vertical `#d0acff` line. Mark the nominal response with a filled 5 px radius dot of the same color and a 1 px `#101823` outline. |

Keep strokes and markers fully opaque except for the grid. Clip bands to
the plotting area. Evaluate the response envelope at each fixed time,
including any interior extrema. Apply sampling uncertainty when reporting
sampled values. Keep the sample window separate from the response envelope.
For a positive, finite delay, show the nominal crossing time on all
synchronized plots at the same X coordinate. Draw the horizontal threshold
line, label and band only on the signal being compared. Omit the nominal
marker when the condition already holds at the start or the threshold
is unreachable. Show the crossing band whenever the modeled limits differ,
even if only some cases cross. Fit finite limits on the time axis and
identify an open end as a crossing that is not guaranteed. Preserve the
band and its open-end indicator with the traces, axes, titles, readouts
and colors in static exports. Remove interactive surfaces, menu chevrons,
focus behavior and menus from the image.

##### Chart label placement by signal type

Use 13 px monospace in the matching signal color. Draw labels after the
signals, with a 4 px chart-background stroke behind the glyphs for contrast.
Keep them inside the plotting rectangle and below the transparent hit area.

| Signal | Preferred position | Alternatives when crowded |
| --- | --- | --- |
| Horizontal threshold or limit | Right-align the value 6 px inside the plot, baseline 8 px above the line. Include the name and unit. | Use a baseline 18 px below the line near the top edge or to clear the trace. Omit the guide on an unrelated axis. |
| Off-scale threshold | On the matching chart, put an amber `#ffd083` badge on `#44331c` at the right of the header. Show the signed value, unit and an up or down triangle. Name the direction in the accessible label. | Stack the name and value on narrow screens. Keep the badge clear of controls and traces. Clip any visible tolerance band to the plot and omit the nominal guide and crossing marker. Preserve the badge in exports. |
| Vertical sample or time cursor | Place the time 8 px to the right of the cursor, baseline 8 px above the time axis. | Flip to the left when the label would run off the right edge. Clamp to the plot and move up in 22 px rows to clear other labels, guides and the waveform. |
| Nominal crossing time | Use the same placement as a time cursor. Label it `Crossing` followed by the nominal delay and unit in amber. | When close to the sample, place the times on opposite sides or stack them beside the cursors. Keep the axis pointer visible even if the dots coincide. |
| Crossing or sample dot | Keep the dot visible at the intersection. The corresponding guide carries its value. | For coincident points, retain both guides and prioritize the sample dot. Avoid duplicate labels at the intersection. |
| Continuous response | Identify the quantity and units with the chart title and axis label. | For multiple traces, use a keyed legend where the title cannot identify them all. |
| Tolerance band | Associate the band with its nominal guide or trace by color. | Show numeric bounds in the matching result tile. Avoid extra text on band edges. |

Measure the rendered text at each width. Keep threshold, crossing and sample labels
at least 20 px apart vertically where they share horizontal space. Check
both edges, coincident markers, rising and falling signals, long values,
the smallest phone layout and the exported chart. In a calculator with
independent timing questions, group the threshold and requested delay
together in amber and time-based sampling separately in violet. Identify
what each group computes in words as well as color.

#### Design messages

- Follow the [LED Current](led_current.html) design cards below the mode
  controls. Use a short heading and body in a `role="status"` region. Hide
  each card when its condition clears. Put voltage, current and stress
  warnings before informational cards. Keep cards below the mode controls
  at phone widths so they do not cover the schematic.
- Use 8 px corners, 11 px vertical and 12 px horizontal padding, a 1 px
  border and a 3 px left stripe. Leave 14 px above each card on desktop
  and 9 px on phones. Use a 14 px heading and 13 px body with 1.45 line
  height and a 5 px gap above the body.

  | Severity | Background | Border | Stripe and heading | Body |
  | --- | --- | --- | --- | --- |
  | Rated limit exceeded or at risk | `#29251f` | `#76613a` | `#ffcf73` | `#e6d9bf` |
  | Guideline or catalog information | `#142535` | `#39617a` | `#54d2ff` | `#c5dce9` |

  | Standard heading | Message contents |
  | --- | --- |
  | No exact catalog match | Name the component, configured value and footprint. Identify the catalog range or unsupported grade. Offer the smallest footprint with an exact match at the configured tolerance, then the nearest supported value in the current footprint. State any tolerance change. Offer only catalog-validated options and leave the setting for the user to apply. |
  | DC limits exceeded | Identify each affected part and show its calculated load, applicable limit and corrective action. Put the first correction ahead of follow-up checks. |
  | [Supply] too high | Name the supply, part rating and nominal target at the entered tolerance. Use “[Supply] may be too high” for a tolerance-only case and include the upper bound. |
  | Low or high [quantity] current | Identify the current and the design guideline. For a tolerance-only case, use “Possible”, show the nominal current and the corner that crosses the guideline. |
  | [Quantity] overcurrent | Identify the current, its part rating and the relevant circuit control. Give this warning priority over a high-current guideline for the same quantity. |

- The footprint-range message should give both practical options when
  available. For example, “R3 is 220 kΩ in 0402. TNPW 0402 at ±1% supports
  10 Ω to 100 kΩ. Increase the footprint to 0603 to keep this value, or
  decrease resistance to 100 kΩ.”

### Memory and Circuit Characteristics

- Keep Memory outside the SVG in a fixed left-edge pullout drawer and Circuit
  Characteristics on the right. Start Memory collapsed unless the stored
  layout has it open.
  Keep its edge tab attached, show the count, and support Close, Escape and
  focus restoration. Opening or resizing Memory leaves the circuit in place
  and preserves its rendered schematic.
  Extend the drawer from pinned navigation to the screen bottom.
- Scroll the list inside the drawer. Use a draggable, keyboard-accessible resizer
  (220–520 px, default 300 px), clamp the drawer on narrow screens and store
  its width as a browser preference. Use a bottom-left Memory tab on phones.
  Allow both drawers together where they fit and close the other drawer where
  they overlap. Keep layout and disclosure state outside circuit snapshots.
- Group entries by custom circuit title, otherwise by same-day sessions with
  at most five minutes between entries. Custom memory names label nearby
  revisions and distinct names can start a new session. Order groups by their
  most recent member, newest first. Keep groups collapsible, show accurate
  counts and reveal the recalled entry's group. Grouping only changes
  presentation, preserving every snapshot independently. Preserve pointer
  targets and keyboard focus when renaming changes the groups or headings.
- Initially show only the entry name and a separate accessible chevron for the
  full list of changes from Original. Clicking the name recalls the state.
  Preserve each disclosure through list redraws within the visit and keep it
  separate from circuit and storage state. Keep timestamps in tooltips or menu
  details and routine status screen-reader-only. Show actual storage or recall
  errors. Preserve menu focus and scroll positions when redrawing.
- Provide Save now, an autosave toggle, Delete calculation and Clear memory in
  the context menu. Support right-click, Shift+F10 or Context Menu and touch
  long press. Offer whole-group deletion on the group heading with its name
  and count in the confirmation.
  Support the pencil, Rename and F2. In the rename editor, offer an unchecked
  option to delete the other members of the original group, show the number
  of affected entries and apply it only on save.
- Use the shared memory module and a separate storage key per calculator.
  Save completed valid edits after a one-second pause. Skip drafts, invalid
  inputs and layout-only changes. Store all snapshots that fit. If a write
  fails, preserve persisted snapshots and identify recent in-memory changes
  as available for the current visit. Report blocked storage as visit-only
  Memory.
- Keep the fixed Original reference, using the oldest available entry when
  migrating history. Mark the baseline Original and keep its entry until the
  user deletes it. Default names use browser-local saved date and time. Preserve
  custom names as metadata. Show concise bullet changes to inputs, topology
  and actual part numbers, with derived outputs excluded. Editing a recalled
  state creates an independent snapshot. Deleting the Original row preserves
  the comparison reference. Clear memory resets it.
- Read older envelopes and circuit snapshots. Keep the version-2 envelope's
  names and reference metadata compatible with the version-1 circuit schema
  and storage key. Serialize inputs, physical IDs and topology, catalog and
  rating provenance and, where applicable, automatic assignments and
  environmental and load tolerances. Recalculate on recall and keep history
  out of exports.

### Parts lists, catalog ratings and BOM

- Put the parts list below the circuit frame at all widths, including wide or
  zoomed-out desktops. Center it up to 1280 px. Preserve the full page width,
  existing schematic scale and separate widths of characteristics and charts.
  Keep stable 16 px text, reflow into stacked rows as necessary and preserve
  normal zoom and complete ordering codes. Size part-number columns to their
  contents, reserve one line for Description in the column layout and spread
  spare width equally between columns.
- Keep the list a report. Select parts using schematic editors. Keep
  Use/Preview actions and nearby-value recommendations in the part-selection
  workflows outside the parts list.
  Show a dash for unmatched codes. Delimit descriptions with comma and space,
  and preserve decimal points in values. Include the resistor's physical TCR
  in ppm/C when available, with assigned catalog data taking precedence over
  a manual operating-condition default.
- Copy BOM as plain TSV with an uppercase header, including `REF DES`, and
  one row per included physical part. Honor report filters and columns, and
  keep a manual-copy fallback next to the button with identical TSV.
- Keep numerical footprint codes as text in every BOM copy path, including
  comparison tables. Prefix resistor codes with `R` (for example `R0402`)
  and numbered LED package codes with `LED` (for example `LED0402`). Drop the
  numbered LED package's SMD suffix. Use `LED` and a space before the full
  named or through-hole package. Preserve the full size code, leading zeros
  and the missing-data marker.
  Use the catalog package label in schematic controls and descriptions.
- Keep concise Pstress and Vstress readouts tied to each actual part's ratings.
  Compute P = I²R = V²/R. Divide power and absolute voltage by their respective
  design limits for Pstress and Vstress. Use the continuous working-voltage
  rating itself as the voltage basis, independent of √(Pallowed × R) and the
  insulation-test rating. Format stresses as nonnegative percentages with two
  decimals, identify nominal or worst-case results and mark missing ratings as
  unassessed. Keep raw P70 or base ratings separate from ambient derating,
  apply design percentages once, and handle zero load at zero allowance
  without NaN.
- A footprint alone identifies neither a manufacturer nor a power mode. Use
  the lowest documented package references across the calculator's supported
  families for unassigned parts, including fresh and reset 0805 defaults and
  inserted siblings. Keep package-only edits free of assigned MPNs. Preserve
  explicit family and mode selections when the footprint changes and honor
  explicit manual power and voltage overrides. Verify the original stress is
  restored after changing away from and back to a package with the same
  specification.

### Exports, traceability and verification

- Include actual LTspice schematic symbols and connections, required models,
  the chosen simulation directive and its matching measurements. Provide
  `.op` with `.meas op` for the operating point. Do not substitute a
  `.cir` text netlist. Match the committed title, nominal values, topology
  and selected parts. Keep tolerance analysis in the calculator and report.
  Where readable, frame and label the circuit and simulation directives.
- For multiple analyses, follow the branded Download circuit dialog with
  one illustrated button per supported simulation. Include the circuit
  title, plain-language descriptions and distinct filename suffixes.
  Focus the primary choice on every open. Enter activates that choice,
  and Tab reaches the alternatives. Generate the file when selected.
  Close on success, keep failures retryable, and return focus to the
  toolbar on download, Close or Escape. Opening or dismissing the chooser
  alone must not download a file.
- Use the repository's `logo.png`. Export the displayed circuit or selected
  preview with its committed title, real logo and build attribution. Embed
  assets for offline use and remove editing and action controls. Keep framed
  circuit downloads distinct from full-workspace downloads where both exist.
  Accept embedded data images in self-contained SVGs and verify the original
  logo bytes when testing branding.
- Put the published UTC time and short Git commit directly below the logo and
  link to the exact public source commit on GitHub for miniPCB. Use
  `calculators/build.json` generated from `site.time` and
  `site.github.build_revision` on GitHub Pages. Keep it fixed while inputs,
  selected solutions, filters or viewport size change. Use only the published
  timestamp and revision for the build stamp. Label local previews and
  unavailable metadata as unpublished, with analysis time shown separately
  from build time.
- For every calculator, including new ones, use [LTspiceExport.schematic](../js/ltspice-export.js)
  for the standalone source and download box at the top of each `.asc` file.
  Pass the calculator name, page filename stem and the page's validated build.
  Include miniPCB.com, the public calculator URL, the same UTC build time and
  short commit shown on the page, and the full GitHub commit URL. Without a
  verified build, show **Unpublished source** and the repository URL.
  Capture the browser's UTC date and time on each download activation,
  independently of build and analysis times. Refresh prebuilt links on use.
  Keep the box in ASCII `TEXT` comments and a graphical `RECTANGLE`. Start the
  title and drawing at y ≥ 176 so the box clears the circuit and directives.
  Check [repeated downloads and both build states](tests/ltspice_export.html)
  and verify that LTspice reports the measurements for each analysis.
- Retain the stamp and full commit metadata in both full-workspace and framed
  SVGs, and the visible timestamp and short commit in PNG, JPEG and BMP where
  supported. Reserve header space for the logo, stamp and editable title,
  including long titles and large resistor networks.
- Verify affected workflows in the reference and edited tool on desktop and
  phones. Check focus, activation, dismissal, result updates and export
  content. For schematic work check text fit, symbol size, net boundaries at
  supplies, grounds, load resistors, current sources and other components,
  and junction dots. Include single parts and nested series/parallel or mixed
  networks where supported. Verify live updates after editing value,
  tolerance or package.
  For build changes check loaded metadata, unchanged build identity after
  edits, local fallback and visible/exported content.

#### LTspice simulation chooser

Follow the [RC Timing dialog](rc_timing.html#ltspiceDialog) and the
[Download circuit styles](circuit-image-export.css). The analysis list
comes from the [Analog Devices LTspice quick reference, page 2](https://www.analog.com/media/en/news-marketing-collateral/solutions-bulletins-brochures/ltspice-keyboard-shortcuts.pdf#page=2).
Use one active analysis per file. Include only analyses that the circuit
actually supports and that answer a distinct question for the user.
Parameter stepping, measurements and Fourier processing are additions to
an analysis. They do not need separate simulation buttons.

| Button and directive | What to show in the icon | Example readout or caption | Filename suffix |
| --- | --- | --- | --- |
| Transient `.tran` | Cyan `#54d2ff` waveform over time. Follow the selected direction. Use an amber dashed threshold and dot for a real crossing. | Delay, rise time or peak voltage | `_transient` |
| Operating Point `.op` | Green `#6ee7ac` horizontal DC line with a dashed vertical guide and a ring around the bias point. | Settled voltage or current | `_operating_point` |
| AC Analysis `.ac` | Violet `#d0acff` magnitude response over log frequency. Show the circuit's passband and mark a known cutoff. | Gain or bandwidth | `_ac` |
| DC Sweep `.dc` | Amber `#ffd083` transfer curve with dots at swept source values and a highlighted transition if applicable. | Output versus input, or switching voltage | `_dc_sweep` |
| Noise `.noise` | Rose `#ff9dbb` spectral density trace with a lightly shaded integration band. | Noise density at a frequency or integrated RMS noise | `_noise` |
| DC Transfer `.tf` | Teal `#65e0d0` tangent through a marked bias point with a small rise and run triangle. | Small-signal DC gain or input and output resistance | `_dc_transfer` |
| Transient Frequency Response `.fra` | Orange `#ffba52` loop gain with a dashed phase trace and a marked unity-gain crossing if known. Include the configured analyzer in the schematic. | Crossover frequency or phase margin | `_fra` |

- Use a native modal with the miniPCB logo, named Close button, heading,
  committed circuit title and relevant mode. Arrange two equal columns
  with a 12 px gap. At 460 px and below, stack full-width buttons with
  the icon on the left. Allow vertical scrolling for long lists.
- Use inline decorative SVGs with an 80 × 48 viewBox. Use a 1.5 px grid
  in the accent color at 28% opacity, a 3 px rounded trace, 1.5 px dashed
  guides and a 3–4 px marker. Reuse the accent for the 18 px name and
  14 px monospaced readout. Use a muted 14 px description of the question
  answered. Keep the text readable without relying on the icon or color.
- Refresh previews when the chooser opens. Use the active solution for
  the readout and direction, and show unavailable or unreachable results
  honestly. When a result requires running LTspice, show the quantity to
  be measured instead of inventing a number. Test focus, dismissal,
  download names, traceability and each file's actual simulation.

## Calculator-specific conventions

### Voltage Divider

- [Voltage Divider](voltage_divider.html) keeps its main app and styles inline
  and uses the shared resistor catalog, environmental calculations and
  current-load module. Keep the hidden backing controls for the schematic
  editors and solver. Keep the whole-circuit Options dialog and experimental
  Data & comparisons interface retired, including as an optional disclosure.
  Put search limits and automatic-value controls in compact, collapsed
  disclosures and show them only when applicable.
- Use VTOP for the source and VMID for the midpoint. Keep the VMID label by
  the output terminal on desktop, phones and exports, beside any separate
  information card. Color VMID red in Find VMID and VTOP red in Find VTOP.
  Keep the resistor and load resistance multipliers from µΩ through GΩ.
- Offer Find Design Solutions only in Find real resistor combinations. Find VMID
  with single or multi-part networks and the inverse modes update directly
  from known inputs. Keep RL and signed IL as known loads with tolerances,
  without a separate Find RL/IL mode. Draw an open RL as a faint unfilled IEC
  resistor marked Open and omit it from the electrical model. Center the
  compact RL/IL reference vertically beside the load, clear of its wire and
  within the frame. Keep Desktop view available on phones.
- Keep the divider tile order as blue RTOP : RBOT, violet power, green input
  current and amber Rth. The ratio uses the nominal equivalent arm resistances,
  excludes the load and normalizes RBOT to 1. Keep the ratio color distinct
  from the calculated red net. Carry configured initial, thermal,
  radiation/aging and load uncertainty through every mode. Keep inverse
  trip-voltage ranges separate from available source tolerance budgets and
  count derived uncertainty only once.
  Preserve the stress model's interior matched-load power maximum and
  conservative network bounds.
- Preserve TNPW and M55342 / D55342 compatibility. Use
  `storeCatalogAssignment` so search Apply and automatic assignment replace
  the package reference flag and stored power allowance with the selected
  rating. This prevents a stale package reference from overriding the actual
  rating. Keep explicitly assigned catalog settings with the part. In Memory,
  retain only the selected assignment and its inputs. Offer a fresh search
  for the full solution pool and report recall as restoring the selection.
  Use Memory to retain calculations and allow browser navigation freely.
- A resistor reference in the parts list selects, focuses and reveals its
  schematic resistor card without opening the package dropdown. Keep the
  selection out of inputs, search validity and exports. Keep the whole hit
  target inside its row at desktop and compact widths using explicit row-local
  rectangles. Use a soft rounded gradient locator that fades and disappears
  after about four seconds. Restart on reactivation, preserve the deadline
  during redraws and omit gradient movement in reduced-motion mode.

### Ohm's Law

- [Ohm's Law](ohms_law.html) supports voltage and current sources with series
  and parallel resistor networks. Keep Find Current and Find Resistance tied
  to the voltage source and Find Voltage tied to the current source. Find
  Resistance scales the network values proportionally.
- Default the voltage and current dropdowns to femto through kilo and the
  resistance dropdown to micro through giga. Retain an active engineering
  unit outside those defaults when needed to fit the value. Use significant
  figures at a readable text size. Keep clockwise as the positive current
  reference when displaying signed current. Retain the electron-flow estimate
  and the standard EIA inch-based package note inside the frame.
- Keep its compact overview and Desktop view, and the framed image format
  chooser separate from the LTspice schematic and Markdown buttons.
  Use the default tile order for voltage, current, resistance and total power.

### LED Current

- [LED Current](led_current.html) is standalone. Keep Find Current, Find
  Voltage and Find Resistance, series LEDs and series/parallel limiting
  resistor networks. Keep one selected resistor information card, a clear
  schematic selection and the means to switch the selected ref des.
- Use the `parts/LEDs/` catalog for device and package choices. Preserve each
  LED's current-dependent forward-voltage model and variation control and
  evaluate the limits of each LED in the series chain. Use 1 mA and 10 mA as
  the low and high indicator-current guidelines, and use part ratings for
  over-current. Label the schematic terminal voltage Drop when the LEDs are
  off.
- Offer mV and V, µA through A, and Ω and kΩ in the respective input
  dropdowns. Keep resistor tolerance between 0.1% and 5%. Use the TNPW
  catalog for nearby resistor selections and show the manufacturer part
  number for catalog LEDs in the same PN column.
- Use the LED color as the BOM value, or the peak wavelength for a catalog
  infrared LED. Describe LEDs as LED, color, peak wavelength and package,
  omitting unavailable fields. Preserve full BOM and export data when the
  schematic shows abbreviated display values.
- Use the default tile order for supply voltage, LED current, limiting
  resistance and total power.

### Optocoupler

- [Optocoupler](optocoupler.html) is standalone and loads its device catalog
  from `parts/optocouplers/`. The rail selects output topology independently
  of the U1 device and shunt. Default to PC817 and Inverting, including
  Inverting on recall of snapshots that predate the topology setting. Show
  the device and package in U1 and offer the shunt checkbox for devices with
  an exposed base. R3 always connects from base to emitter.
- In Inverting, use R2 as the collector pull-up and VOUT at the collector.
  In Non-inverting, connect the collector directly to the output supply,
  take VOUT at the emitter, and place R2 from VOUT to output ground. Keep
  the driver resistor horizontal with its card above. Keep R2 vertical
  with its card alongside. Resistors have ratings and catalog controls, with
  construction menus reserved for circuits that support insertion.
- Use package-compatible TNPW ordering codes for nearest values and
  automatic BOM matches. Allow equal or tighter tolerances in suggestions.
  Show an automatic part number only for an exact resistance, tolerance
  and footprint match. Keep automatic matches distinct from applied parts.
- Spell out VDRIVER and VPULLUP. Draw the driver port horizontally and the
  pull-up port vertically, each with its own voltage and tolerance card.
  Leave pin numbers in the device data and label the overview with its
  device reference. Aim the two downward light arrows toward the detector
  with a clear gap to its symbol.
- Use the symbol color for its internal electrical strokes and for one 10 px
  grid step of each terminal lead beyond the outline. Transition to the
  net's blue or calculated red at the end of that lead. Keep external
  branches, junctions and ports beyond the symbol-colored leads.
- Use blue for VDRIVER, amber for LED current, green for collector current
  and violet for VOUT. Show a nominal value and range for each, with separate
  Driven and Dark ranges in the violet tile. Propagate both source tolerances, active
  resistor tolerances, exponential LED forward-voltage curves, current
  transfer ratio variation and leakage through the DC model. Use the
  device's nominal transfer ratio automatically and use its minimum and
  maximum for the driven tolerance sweep. Identify modeled bounds, the
  nominal basis, the datasheet conditions and the model temperature in the
  report. Spell out current transfer ratio in reports. Solve the output
  load line in collector-emitter voltage and reference the shunt current to
  the emitter. Report the driven collector-emitter voltage and the device's
  saturation test conditions separately from VOUT. Anchor the model to
  published test conditions where possible. Calibrate the added dark
  conductance to the device's total open-base leakage at the published test
  voltage. Use that same conductance in the DC solve and the SPICE export.
- Follow LED Current's design-alert cards below the mode controls. Use 1 mA
  as the low driver-current guideline and 10 mA as the high driven-output
  current guideline. In Inverting, flag nominal R2 values above 200 kΩ
  because a large pull-up can slow the rising edge. In Non-inverting, use
  the datasheet-calibrated leakage model to flag dark VOUT at or above 10 mV,
  including tolerance corners. Compare both nominal and modeled current
  corners to the selected device's continuous DC ratings.
  Give a rated output overcurrent warning priority over the high-current
  guideline. Report potential issues at tolerance corners separately from
  nominal issues. Give VPULLUP a dedicated warning against the selected
  device's collector-emitter rating, including the upper supply tolerance
  because the dark transistor can see the full rail. Give the nominal rail
  target for the entered tolerance. For DC stress faults, show each
  component's calculated load, applicable limit, and corrective action.
  Prioritize lowering VPULLUP when it exceeds the blocking rating and
  output-side stress is also over limit. Evaluate R3 by
  comparing the same nominal or tolerance-corner operating point with its
  shunt open. Flag when R3 lowers driven output current by at least 10% from
  an open-base current of at least 1 µA, crosses the 1 mA current comparison
  reference or raises VCE past the selected device's saturation-test reference.
  In Non-inverting, show the driven VOUT with R3 open and connected. Present
  the saturation voltage as a design reference tied to its test conditions.
- Export a standalone nominal LTspice `.asc` schematic with an `.op` command
  and operating-point `.meas` results. Keep the tolerance ranges in the
  schematic annotations and Markdown report; do not imply `.op` simulates them.

### RC Timing

- Start with [Automatic Title](#circuit-titles) for new calculations and
  older saves without a custom name. Combine direction, solve mode and
  the active threshold with centered dots, as in **Charging · Find C ·
  VCAP ≥ 1.2 V**. Use the current magnitude condition in either direction
  for current timing. On narrow screens put the condition on a second line.
  Show the small mode summary beside the keys only with a manual title.
- Offer **Transient** first in the toolbar LTspice dialog. Show the
  response direction and nominal delay, omitting the crossing marker when
  there is no positive finite crossing. The `_transient.asc` file uses
  VCAP(0) and measures the waveform with `.tran`. **Operating Point** shows
  the final capacitor voltage. Its `_operating_point.asc` file solves the
  settled DC circuit and evaluates the timing equations with `.meas op`.
  Check the initial voltage, current sign and rising and falling delays in
  LTspice. Keep both downloads in this one chooser.
- [RC Timing](rc_timing.html) places Charging and Discharging tabs along the
  top border of the solve panel. Join the selected tab to the panel. Inside,
  use the [Ohm’s Law](ohms_law.html) mode tabs with a Find label and a Given
  line. On desktop, stack the solve tabs and extend them flush to the
  schematic panel’s left edge. Keep the direction tabs and summary aligned
  to the sidebar. On phones, place the solve tabs side by side and continue
  the frame around the summary and schematic. Changing direction preserves
  the selected solve mode and vice versa.
  Find t reports the first time the selected threshold condition holds.
- In every RC mode, center the timing statement between the title and
  VSOURCE. In Find t, show the calculated delay in red (`#ff8e8e`). In
  Find R and Find C, show the entered required delay in green (`#6ee7ac`).
  Use that color for the entire line. Put the threshold inside the time expression, as in
  `t(V(C1) = 1.2 V) = 4.5199 ms` or `t(I(C1) = -100 µA) = 11.939 ms`.
  Bold just the delay. Use the applicable inequality for a condition
  already met at zero and show Never for an unreachable threshold.
  Preserve the line in circuit images and hide it for invalid inputs.
- In the inverse modes, size the nominal part from the required delay,
  then compare the actual delay range with the
  permitted time window. Keep the calculated part red and its nominal value
  read-only. When a catalog choice fixes it, ask which other quantity to solve.
- Color the **Time delay** sidebar card green when all modeled delays
  are positive, finite and within any required window, and the component
  limits hold across tolerances. Use amber for zero delay or a risk that
  arises only across tolerances. Use red for invalid inputs, a reversed
  step, an unreachable nominal threshold, a missed window or a nominal
  rating violation. State the reason in words. Assess the sample separately
  below a divider with green for met, amber for uncertain and violet for
  not yet met. Moving the sample must leave the design assessment unchanged.
- Separate the timing controls from the circuit with a vertical rule on
  desktops and a horizontal rule below the component editors on phones.
  Group the threshold selector and any required delay under **DELAY
  VARIABLES**. Put Sample time under **RANDOM SAMPLE TIME**. Give each group
  a short explanation of its purpose. Use amber and violet respectively
  for the headings, rules, chart guides and result tiles. Sampling means
  reading the waveform at a user-selected time. In Find t the
  threshold does not affect the sampled waveform. In Find R or Find C it
  can affect the waveform through the solved component. Sampling never
  sets the crossing delay.
- Retain separate voltage and current thresholds and tolerances. Switching
  threshold type moves the horizontal line, band and label or off-scale
  badge between VCAP and ICAP. Keep VSOURCE free of horizontal limits.
  Use VCAP ≥ limit for charging and VCAP ≤ limit for discharging. Current
  timing measures when |I| ≤ limit in both directions. Show negative
  discharge current on the chart and in transient measurements. Check both
  resistance solutions and the maximum delay at R = |VSOURCE − VCAP(0)| /
  (e × limit), including interior maxima in tolerance bounds.
- In **VSOURCE**, show **VCAP(0)** for the initial capacitor voltage and
  **Step to** for the source voltage applied at t = 0. Show each nominal
  value above its own tolerance range in both directions.
- Place the Known and Calculated keys under the tiles and above a horizontal
  rule. Below it, always show three fixed charts in this order. Use
  **Source Voltage** with VSOURCE (V), **Capacitor Voltage** with VCAP (V)
  and **Capacitor Current** with signed ICAP (A). Keep titles and axes
  plain and omit visibility and signal selectors. Include the rule and
  all three charts in both SVG exports.
- Use identical voltage limits for VSOURCE and VCAP. Show one grid interval
  before t = 0 on all three charts. Assume the circuit was settled at
  VCAP(0) with zero current. Keep VCAP continuous through the step. Show
  the source step endpoints, sampled voltage and initial current in the
  respective headers. Give an off-scale threshold badge priority over
  that chart's readout. Mark the nominal crossing time and shade the
  modeled **TIME DELAY** range on all three charts. Keep that range
  independent of the required delay window and sample-time tolerance.
  Start sampling at t = 0 immediately after the step. Selecting
  a time on any chart moves all three cursors.
- Show only R1 and C1 with their full ranges in **RC NETWORK**. Keep
  the time constant and its range in Circuit Characteristics and the
  Markdown report. Keep all four tile headings clear of readings. Follow with
  **TIME DELAY** and **RANDOM SAMPLE**. Label the sample rows VCAP and
  ICAP for voltage thresholds, or VCAP and V(R1) for current thresholds.
  Calculate V(R1) = I(t) × R1 = VSOURCE − VCAP.
  For current timing, show the resistor voltage polarity and label the
  signed current **I(C1) at sample** above the sample time control.
  Preserve both lines in exports.
  Pair each current with its own resistance when bounding V(R1). Carry temperature,
  aging and radiation allowances through the response and delay bounds.
  Use the shared resistor environment model and keep ordering tolerances
  and nominal components unchanged. Default additional drift to zero and
  preserve older voltage-only calculations in Memory.
- Use the [vertical rail with a shared column](#component-card-placement).
  Draw VSOURCE pointing up, R1 vertical and C1 below the VCAP branch,
  with ground at the bottom. Branch right to the output. Place VSOURCE
  and C1 in the left column, 252 px wide with a 12 px vertical gap and
  the near edge 42 px from the rail. Center R1's card to the right, 24 px
  from its body. Place R1's reference on the left and C1's on the right.
  VCAP is an ordinary blue measurement net in every mode. Its sampled value
  is a reading, while the solve targets are t, R1 and C1. Place the 232 px
  VCAP(0) card beneath the branch, right-aligned with R1 and bottom-aligned
  with C1. Group it with VSOURCE in the compact editor layout.
  Preserve the vertical circuit in the fitted overview. Use equal parallel
  plates, 36 px long with a 10 px gap at full size or 26 px long with an
  8 px gap in compact view. Center both 20 px leads on the plate pair.
- Use [the local capacitor catalog](../parts/README.md#capacitor-catalog)
  for C1. Show family, footprint, voltage rating, tolerance and voltage
  stress with [capacitor derating](#capacitor-ratings-and-derating).
  Use the resistor suggestion panel geometry, sorting by absolute
  difference in farads within the chosen family, size, voltage and equal
  or tighter tolerance. Prefix numeric capacitor sizes with C in BOM copies.
