# Calculator notes for AI agents

These are established miniPCB calculator conventions. Preserve them when making
changes to calculator pages, shared JavaScript, schematics and exports. They do
not add a permission or confirmation step to an authorized task.

## Using an existing calculator as a reference

- Use [Ohm's Law](ohms_law.html) as the default reference for basic schematic
  editing and construction menus. Follow the user's named reference where one
  is specified.
- A request to make a calculator like an existing one includes the reference's
  standard controls and interactions. Check the title, schematic editors,
  component menus, readouts, Memory and exports against the reference before
  implementing. Verify the applicable workflows on desktop and phones.
- Inspect the reference calculator's HTML, CSS, and JavaScript for the relevant
  controls before implementing them. Match where the controls appear, how they
  open, and how users apply changes. Use the reference implementation as the
  baseline for layout, styling, and behavior.
- Place resistor values and tolerance dropdowns on the schematic. Use the
  reference calculator's percentage choices and custom-entry behavior. Match
  field sizes, unit selectors, and known and calculated states.
- Open construction actions in a compact menu anchored to the selected symbol
  or part control. Match the reference's click, tap, context menu, and keyboard
  entry points. Apply supported series, parallel, and removal actions directly
  from the menu. Protect the last required part, keep the menu in the viewport,
  and return focus to the appropriate schematic control.
- Default to the lowest available reference designator for each inserted component,
  within its prefix and the calculator's numbering scheme. With R1 and R3 in use,
  assign R2 to the next resistor. Use the current circuit, including after Memory
  recall, and preserve the designators of existing components.
- Port the relevant implementation into the new calculator's own files when
  the calculator is standalone. Verify the affected workflows in both pages
  at desktop and phone widths, including layout, activation, dismissal, focus,
  and result updates. Use the new circuit's own components and supported topology.

## Schematic drawing

- Use blue `#54d2ff` for ordinary nets, including internal connections and ground.
  Never use grey for electrical wiring. Neutral text and UI borders may stay grey.
- When a supply is represented by a named net, draw its arrow along the incoming
  wire, pointing into the circuit. Place its label beside the arrow and its
  editable voltage card beside the port. Use horizontal arrows on horizontal
  feed lines and vertical arrows on vertical rails.
- A calculated voltage net uses red: VMID in Find VMID, VTOP in Find VTOP.
  Keep an entire net, its branches, junction dots and terminal outlines consistent.
  Put the VMID net label beside the output terminal in desktop/mobile drawings
  and exports; the separate voltage information box does not replace that label.
- Component symbols retain their role colors: green for known, red for calculated,
  yellow for missing data. Do not extend symbol color along arbitrary wire runs.
  For an optocoupler, use the symbol color for its internal electrical strokes
  and the first grid step (10 px) of each terminal lead outside the outline.
  Change to the net's blue or calculated red at the end of that lead. Keep
  external branches, junction dots, and ports beyond the symbol-colored leads.
- Draw LED emission as two short, parallel arrows beside the diode, angled
  downward about 45° away from it with open arrowheads, as in LED Current.
  In optocouplers, aim toward the detector and leave a clear gap between the
  arrowheads and the detector symbol. Keep terminal numbering in the device
  data for circuit modeling. Use the device reference on the overview.
- Use European (IEC rectangular) resistor symbols for miniPCB calculator drawings,
  including divider parts and the load. Keep an open load visible as a faint,
  unfilled resistor with its Open label; it remains electrically absent.
- Use 20 px symbol leads before changing to net color in full and compact mobile
  schematics. Compact equivalent-resistor bodies remain 14 × 38 px; grow the
  overview vertically to keep all leads, net segments and labels separate.
  Position the mobile RL/IL reference beside its load body, centered vertically,
  clear of its wire and within the frame. This is the calculator's
  drawing convention, not a physical lead-length specification. Full-view resistor
  bodies are 52 px tall; keep both leads equal and the rectangle at its normal size.
- Center full-view resistor symbols within their allocated rows. Use vertical
  symbols on vertical rails and horizontal symbols on horizontal feed lines.
  Center a horizontal resistor's information card above its body. For vertical
  resistors, align the adjacent card to the body. Grow the drawing for series,
  parallel and mixed networks and leave clearance around reference designators.
- Draw connection dots at real three-way and four-way junctions. Do not add dots
  at ordinary bends or at unconnected crossings.
- Check supply, ground, load resistor and current-source boundaries as well as
  divider resistors. Check both a single part and nested series/parallel networks.

## Interaction and information

- Every calculator has an editable circuit title in its schematic frame. Follow
  Ohm's Law's centered title and inline editor. Support pointer and keyboard
  activation, Enter or Apply to commit, and Escape or leaving the field to cancel.
  Return focus to the title on apply or Escape. Keep the title readable on phones
  and clear of the logo, build stamp and wiring. Carry the committed title into
  Memory and circuit exports, with the calculator name as the default for blank
  titles and older saves.
- Keep Value, Tolerance and Package directly editable on the diagram, populated
  and easy to use. Do not restore the whole-circuit Options dialog. Keep unique
  search limits and automatic-value controls in compact, collapsed sections;
  show search and automatic controls only when applicable. The experimental
  Data & comparisons interface is excluded, not an optional disclosure.
  Retain the backing source fields required by direct editors and the solver,
  with their container hidden and inert; do not expose it during validation.
  A part's focused Options editor may still expose its catalog-specific settings.
- Use Voltage Divider's full-size resistor card and LED Current's compact card
  as the formatting references. Measure offsets from the upper left of the card.

  | Element | Full-size card | Compact card |
  | --- | --- | --- |
  | Card | 252 × 156 px where space permits, 12 px field inset | 198 px tall before any extra control rows, 8 px field inset |
  | Reference | Bare ref des, 18 px monospace, 12 px from the left and baseline at 24 px | Same |
  | Value and unit | Top at 34 px, 36 px high, 24 px value, 3 px gap to a separate unit selector when present | Top at 44 px, 44 px high, 16 px native editor text |
  | Tolerance and package | Top at 82 px, 36 px high, two equal columns and a 12 px gap, 20 px text | Top at 96 px, 44 px high, 5 px gap, 16 px native editor text |
  | Stress divider | 8 px below the controls, 1 px high | Same |
  | Pstress and Vstress | 10.5 px muted labels left-aligned, 16 px percentages right-aligned, 12 px between cells | Same typography, stack cells at a 23 px pitch when the inner width is below 180 px |

  Use a borderless `#142535` card with 10 px corners. Use `#1e3547` fill,
  `#6a8ca5` 1 px borders, and 6 px corners for editable controls. Use `#c6d7e5`
  for tolerance, `#6ee7ac` for known values and package, and `#2b4152` for
  the stress divider. Over-limit stresses use red `#ff8e8e` and a compact
  FAIL badge beside the ref des. Keep each label and percentage on one line.
  Stack tolerance above package where the labels and dropdown arrows cannot
  fit in two columns, and grow the card by the added row and gap. Give each
  mobile control a 44 px touch target, including entry to the ratings dialog.
  Keep card edges clear of wiring and labels. Carry the same hierarchy,
  insets, alignment, and colors into the exported schematic.
- Use LED Current's voltage editor convention for each independently editable
  supply. Put the net name above the value and unit, then add a full-width
  tolerance dropdown with the same presets and Custom option. Use a 232 ×
  124 px desktop card where space permits, 34 px controls at y offsets 40 and
  82, and respectively 24 px value text and 20 px tolerance text. Use 44 px
  controls on phones. Save each tolerance with its source in Memory and
  include it in exported schematic readouts.
- Use LED Current's ratings dialog for Pstress and Vstress. Show the selected
  part or footprint reference, the two shared percentage selectors, and a live
  Part rating and Design limit table for power and working voltage. Include a
  collapsed Ratings by footprint table with the current footprint highlighted
  and the manufacturer datasheet link. Apply limits only on Apply. Focus the
  relevant limit when opening and return focus to the stress readout on close.
- Put the green Known and red Calculated keys in that order inside the circuit
  frame so circuit-image exports retain them. Keep the four nominal operating-point
  blocks inside the frame, beneath the circuit and above the keys, without a
  section heading. Reflow them on phones and include them in framed image exports.
  Match Ohm's Law and LED Current's readout palette in reading order: blue
  `#75d5ff` on `#12354b`, green `#81e6b8` on `#143d35`, amber `#ffd083` on
  `#44331c`, and violet `#d0acff` on `#2c2348`. Use each accent for its left
  stripe, caption, and value, with the monospaced value right-aligned. Use
  the calculator's own quantities, typically voltage, current, resistance,
  and power. The blue RTOP : RBOT tile uses the nominal equivalent arm
  resistances, excludes the load, and normalizes RBOT to 1. Keep its information
  color distinct from the red Calculated role. For Optocoupler, use blue for
  VDRIVER, amber for LED current, green for collector current, and violet for
  VOUT. Show minimum and maximum values for each, including separate Driven
  and Dark ranges in the VOUT tile. Carry both supply tolerances, the active
  resistor tolerances, and the relevant device variation through the DC
  calculation. Identify estimated device bounds and model temperature. Spell
  out current transfer ratio in controls and circuit reports.
- Offer Find Design Solutions only in Find real resistor combinations.
  Find VMID, including multi-part networks, and calculated inverse quantities
  update directly from their known inputs without an unrelated search action.
- Preserve the active source controls and their labels when reorganizing direct
  SVG editors; these supply input state and metadata. Remove obsolete dialog
  handlers and styling when removing their entry point.
- On phones, default to a fitted compact circuit overview and readable settings
  cards. Equivalent-arm symbols may be smaller; retain every physical part's
  editable value, tolerance and package. Collapse secondary analysis and BOM data.
  Use at least 44 px touch targets and 16 px native input text; ordinary input
  configuration must not require sideways scrolling or a right click.
- Offer Desktop view on phones to restore the complete schematic and information.
  Layout/disclosure changes preserve circuit state, selected solutions, build
  identity and memory. Keep touch construction menus accessible.
- Calculation memory belongs outside the SVG in a fixed left-edge pullout drawer,
  matching Circuit Characteristics on the right. Start collapsed unless the browser
  remembers an open drawer; keep an attached edge tab with the memory count, a Close
  button and Escape/focus handling. Opening or resizing it must not move or redraw
  the circuit. Extend the drawer from the pinned navigation to the screen bottom;
  scroll the list within it, including on phones. Provide a draggable,
  keyboard-accessible desktop width separator (220–520 px, default 300 px), clamp
  the drawer to narrow screens and persist its width as a browser preference.
  Keep layout changes out of circuit snapshots. Allow both side drawers when they
  fit; otherwise opening one closes the other.
  Group memories by a shared custom circuit title, otherwise by same-day sessions
  with at most five minutes between entries. Custom memory names label nearby
  revisions and distinct names can start new sessions. Keep groups collapsible,
  ordered by most recent member, with accurate counts. Grouping never merges or
  rewrites snapshots. Reveal a recalled entry's group and preserve pointer targets
  and keyboard focus when renaming updates group membership or headings.
  Put the collapsed Memory tab at the bottom-left edge on phones. Each entry starts with
  only its name and a separate accessible chevron to show all changes from the
  original; clicking the name recalls the circuit. Keep disclosure state separate
  from circuit/storage state, and preserve it during list redraws within a visit.
  Put save/autosave/delete/clear in a context menu
  available by right-click, Shift+F10/Context Menu key and touch long press.
  Offer whole-group deletion from the group's heading menu and confirm the
  group name and member count before removing its snapshots.
  Keep timestamps in tooltips/menu details and routine status screen-reader-only;
  show actual storage or recall failures. Preserve menu focus and scrolling.
  Group completed valid edits after a one-second pause; skip drafts, invalid
  inputs and layout-only changes. Keep Save now and autosave on/off. Use the
  shared calculator memory module with an independent storage key per calculator.
  Retain all snapshots that fit in browser-local storage. When a write runs out
  of space, preserve previously persisted snapshots and visibly identify recent
  changes as available for the current visit.
  Keep a fixed Original state as the comparison reference (the oldest available
  entry when migrating existing history). Show concise bullet changes to inputs,
  topology and actual part numbers; exclude derived output changes. Keep the
  full list available behind each entry's disclosure. Default names use each
  snapshot's saved date/time in the browser's local timezone, with Original marked
  on the baseline. Preserve custom names. Offer one-click pencil renaming as well
  as Rename in the context menu or F2; names are metadata, not circuit inputs.
  In the rename editor, offer an unchecked option to delete the other members
  of the group shown before renaming. Show the count and require explicit save
  to apply deletion.
  Preserve full independent snapshots: editing a recalled named state saves a
  new state and never overwrites its prior version. Keep the original entry
  unless explicitly deleted; deleting its row must not rebase
  descriptions. Clear memory resets the reference. Read old storage envelopes;
  the version-2 envelope adds names/reference metadata without changing the
  version-1 circuit snapshot schema or local-storage key.
  Serialize input values, physical IDs/topology, catalog/rating provenance,
  automatic assignments and environmental/load tolerances; recalculate on recall.
  A search snapshot retains its selected assignment, not the full solution pool;
  allow a fresh full search and do not claim those results were all recalled.
  Keep history out of exports. The Voltage Divider uses memory to retain
  calculations and allows the browser to navigate freely. Report blocked
  storage as visit-only memory rather than implying it survived reload.
- Resistance value editors use a multiplier dropdown (µΩ, mΩ, Ω, kΩ, MΩ, GΩ).
  Continue accepting typed unit suffixes, synchronize the selected multiplier,
  and compute nearest suggestions in ohms without applying a multiplier twice.
- Let known/calculated roles determine editability in every mode. Preserve the
  selected mode and other physical parts when editing one resistor.
- Use the Voltage Divider resistor card as the reference across calculators. Put the
  resistance value above side-by-side Tolerance and Footprint controls, with nominal
  Pstress and Vstress below. Open ratings and design limits from the stress readouts.
  Retain each calculator's supported families and electrical settings.
- Open the inline Nearest catalog values list from each resistor value in every solve
  mode. Use up to six distinct values from the selected footprint and eligible grades,
  ordered by distance in ohms, with the percentage difference at the right. Update the
  list while the user types and support keyboard and touch selection. Adopt a known
  value within the current mode. For a calculated value, ask which quantity to solve
  after adoption and preserve the other physical resistor values.
- Do not restore Find RL/IL as a calculator mode. Resistor and current loads,
  including their tolerances, remain known inputs in the other modes.
- Keep the parts list below the circuit frame at every viewport width, including
  wide or zoomed-out desktop views. Keep the page full width and the schematic
  at its existing scale; do not move the table beside the circuit to use space.
  Cap the parts list at 1280 px and center it within the available viewport;
  smaller screens still use a fitted width. This cap must not constrain the page,
  circuit frame, characteristics or design-solution charts.
  Keep each parts-list reference and its entire selection target within its row.
  Reference activation selects, focuses and reveals that physical resistor block;
  it does not open the package dropdown. Keep selection separate from circuit
  inputs, search validity and exported diagrams, including on compact phones.
  Use a soft rounded gradient locator that fades after about four seconds;
  do not leave a persistent outline. Repeated activation restarts the effect,
  redraws preserve its deadline, and reduced-motion mode omits gradient movement.
  Use explicit row-local rectangles rather than text decoration that can extend
  beyond the row. Size part-number columns to their contents, reserve a single
  line for Description in the column layout, and distribute spare width equally
  between columns rather than assigning it to one column.
  Keep the list a report: no Use/Preview buttons or nearby-value recommendations;
  select parts with the circuit editors above. Unmatched catalog codes show a dash.
  Keep parts-list text at a stable 16 px across viewport sizes; reflow columns
  into stacked rows when needed rather than scaling text to fit the screen.
  Preserve ordinary browser zoom and complete part numbers on phones.
  Resistor descriptions include the physical part's TCR in ppm/C (assigned catalog TCR takes
  precedence over the manual operating-condition default). LED parts-list descriptions list LED,
  color, peak wavelength, and package in that order, with unavailable fields omitted.
  Label the schematic terminal voltage as Drop when the LEDs are off. Preserve full BOM/export data.
- Copy BOM writes plain tab-separated text with a header and one row per physical
  component in the current report. Use uppercase column headings and label the
  reference designator column `REF DES`. Honor report filters and column settings.
  Place any manual-copy fallback next to the button and use the same TSV.
- In the copied Footprint column, keep size codes as text by adding `R` for resistors
  (for example `R0402`) and `LED` for LEDs (for example `LED0402`). For numbered LED
  packages, drop the `SMD` suffix. For named or through-hole LED packages, use `LED`
  followed by a space and the full package label. Keep the full size code, including
  leading zeros, and preserve the missing-data marker. Apply this convention to
  every BOM copy path, including comparison tables. Use the catalog package label
  in schematic controls and parts-list descriptions.
- Keep Pstress and Vstress compact and tied to each actual part's ratings. Label
  nominal versus worst-case results accurately. Format stress as nonnegative
  percentages with two decimals; missing ratings are unassessed, not zero.
- A footprint alone does not identify a manufacturer or power mode. Unassigned
  parts, including fresh/reset 0805 defaults and inserted siblings, use the lowest
  documented package references across supported families. A package-only edit
  must not assign an MPN. Preserve an explicitly assigned family/mode when its
  footprint changes, and honor explicit manual power/voltage overrides.
  Route assignments through `storeCatalogAssignment` to replace the package
  reference flag and stored power allowance together, including search Apply
  and automatic values; a stale reference flag can overwrite a real rating.
- Compute each physical part's P = I²R = V²/R. Pstress and Vstress divide that
  part's power and absolute voltage by independent design limits; never replace
  continuous working voltage with sqrt(Pallowed*R) or the insulation-test rating.
  Keep raw P70/base ratings separate from ambient derating, apply shared design
  percentages once, and verify fresh -> other package -> original package gives
  identical stresses when the part specification is unchanged. Interior
  matched-load power maxima and conservative network bounds are documented by
  the stress functions; zero load at zero allowance must not produce NaN.
- Carry configured initial, thermal, radiation/aging and load uncertainty through
  every mode. Distinguish inverse trip-voltage ranges from allowable source
  tolerance budgets; avoid counting derived uncertainty twice.
- Use the real repository `logo.png`; do not invent or redraw miniPCB branding.
- Export the currently displayed circuit or selected preview. Preserve the title
  and real logo, embed assets for offline use, and remove editing/action controls.
  Keep framed-circuit downloads distinct from full-workspace downloads.
- Accept embedded data images in self-contained SVGs; verify their original asset
  bytes when testing branding.
- Verify visual changes on desktop and phone, in series/parallel/mixed circuits,
  and in exported images. Check text fit, symbol size, lead boundaries, node dots
  and live updates after a value, tolerance or package change.

## Analysis traceability

- Put the published UTC build date/time and short Git commit ID directly beneath
  the miniPCB logo on calculator diagrams. Link the stamp to the exact public
  GitHub commit so an exported analysis can be traced to its calculator source.
- Use the shared `calculators/build.json` metadata generated by GitHub Pages from
  `site.time` and `site.github.build_revision`. Keep this build identity fixed
  while inputs, selected solutions, filters or viewport size change. Do not use
  the current clock or the repository's latest commit as the published revision.
- Keep the analysis date/time separate from the build date/time. Local previews
  or unavailable build metadata must be labeled as unpublished; never invent a
  commit ID or present an analysis timestamp as a published build timestamp.
- Preserve the stamp and full commit metadata in full-workspace and framed SVG
  downloads, and keep the date/time and short commit visible in PNG, JPEG and BMP
  exports. Leave enough header space for the logo, stamp and editable circuit
  title without overlap, including long titles and large resistor networks.
- Verify metadata loading, unchanged build identity after edits, local fallback,
  desktop/phone fit and exported stamp content when changing this feature.
