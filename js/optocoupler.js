(() => {
  "use strict";

  const titleDefault = "Optocoupler Calculator";
  const starts = {
    version: 1, title: "", device: "pc817", drive: 3.3, pullup: 5, ctr: "estimatePct", baseConnected: false,
    powerLimit: 100, voltageLimit: 100,
    resistors: [
      { value: 430, tolerance: 1, footprint: "0805" },
      { value: 4700, tolerance: 1, footprint: "0805" },
      { value: 47000, tolerance: 1, footprint: "0805" }
    ]
  };
  const toleranceChoices = [0.1, 0.25, 0.5, 1, 2, 5];
  const ratingPercentages = [100, 90, 80, 75, 60, 50, 40, 25, 20, 10, 5, 1];
  const stressMetrics = [["p", "Pstress"], ["v", "Vstress"]];
  const tnpwId = "vishay-tnpw-e3";
  const net = "#54d2ff", known = "#6ee7ac", calculated = "#ff8e8e", muted = "#a8bece";
  const lead = 20, photoKneeV = 0.001;
  const thermalVoltage = temperature => 8.617333262e-5 * (temperature + 273.15);
  const positive = value => Number.isFinite(value) && value > 0;
  const nonnegative = value => Number.isFinite(value) && value >= 0;
  const catalog = new Map();
  let state = structuredClone(starts), result, resistorCatalog, memory, logo, build;

  function diodeParameters(device) {
    const { referenceMa, referenceV, ideality, seriesOhms } = device.led;
    const current = referenceMa / 1000, slope = thermalVoltage(device.temperatureC) * ideality;
    return { slope, saturation: current / Math.expm1((referenceV - current * seriesOhms) / slope), seriesOhms };
  }

  function root(low, high, above) {
    for (let i = 0; i < 68; i++) {
      const middle = low + (high - low) / 2;
      if (above(middle)) high = middle;
      else low = middle;
    }
    return low + (high - low) / 2;
  }

  function ledCurrent(supply, resistance, diode) {
    if (!supply) return 0;
    const voltageAt = current => diode.slope * Math.log1p(current / diode.saturation) + current * (resistance + diode.seriesOhms);
    // Logarithmic bracketing also resolves the sub-microampere part of the load line.
    return Math.exp(root(Math.log(Number.MIN_VALUE), Math.log(supply / (resistance + diode.seriesOhms)),
      x => voltageAt(Math.exp(x)) > supply));
  }

  function relativeCtr(current, { referenceMa, lowKneeMa, highKneeMa }) {
    const response = ma => ma / (ma + lowKneeMa) / (1 + ma / highKneeMa);
    return response(current * 1000) / response(referenceMa);
  }

  function transistorPoint(device, vce, forward, ctrPct, shunt) {
    const { forwardBeta, reverseBeta, saturationA, leakageMaxNa, leakageReferenceV } = device.transistor;
    const vt = thermalVoltage(device.temperatureC), { referenceV } = device.ctr;
    // A small collection knee keeps the optical source passive at zero collector voltage.
    const photo = forward * ctrPct / (100 * (forwardBeta + 1))
      * (vce / (vce + photoKneeV)) * (1 + photoKneeV / referenceV);
    const baseConductance = shunt ? 1 / shunt : 0;
    const junction = volts => saturationA * Math.expm1(volts / vt);
    const baseHigh = vt * Math.log1p(forwardBeta * (photo + saturationA / reverseBeta) / saturationA);
    const base = root(0, baseHigh, voltage =>
      junction(voltage) / forwardBeta + junction(voltage - vce) / reverseBeta + voltage * baseConductance > photo);
    // Ebers–Moll collector current includes reverse transport when the base–collector junction conducts.
    const collector = junction(base) - (1 + 1 / reverseBeta) * junction(base - vce) + photo
      + vce * leakageMaxNa * 1e-9 / leakageReferenceV;
    return { base, collector };
  }

  function outputPoint(device, supply, pullup, forward, ctrPct, shunt) {
    if (!supply) return { voltage: 0, collector: 0, base: 0 };
    const rc = device.transistor.collectorOhms;
    const internal = root(0, supply, vce =>
      transistorPoint(device, vce, forward, ctrPct, shunt).collector > (supply - vce) / (pullup + rc));
    const collector = (supply - internal) / (pullup + rc);
    return { voltage: internal + collector * rc, collector, base: transistorPoint(device, internal, forward, ctrPct, shunt).base };
  }

  function solve(snapshot, device) {
    const [series, pull, base] = snapshot.resistors;
    const shunt = device.pins.base && snapshot.baseConnected ? base.value : 0;
    const diode = diodeParameters(device);
    const forward = ledCurrent(snapshot.drive, series.value, diode);
    const vf = diode.slope * Math.log1p(forward / diode.saturation) + forward * diode.seriesOhms;
    const ctr = device.ctr[snapshot.ctr] * relativeCtr(forward, device.ctr);
    const on = outputPoint(device, snapshot.pullup, pull.value, forward, ctr, shunt);
    const off = outputPoint(device, snapshot.pullup, pull.value, 0, 0, shunt);
    const bounds = resistor => [-1, 1].map(sign => resistor.value * (1 + sign * resistor.tolerance / 100));
    const outputs = [];
    for (const seriesOhms of bounds(series)) {
      const current = ledCurrent(snapshot.drive, seriesOhms, diode);
      for (const pullOhms of bounds(pull)) for (const baseOhms of shunt ? bounds(base) : [0]) {
        for (const pct of [device.ctr.minPct, device.ctr.maxPct]) {
          outputs.push(outputPoint(device, snapshot.pullup, pullOhms, current, pct * relativeCtr(current, device.ctr), baseOhms).voltage);
        }
      }
    }
    return { forward, vf, ctr, on, off, shunt, diode, onRange: [Math.min(...outputs), Math.max(...outputs)] };
  }

  const get = id => document.getElementById(id);
  const schematic = get("schematic"), viewport = schematic.parentElement;
  const modes = Array.from(document.querySelectorAll("[data-exposed]"));
  const artwork = svg(schematic, "g"), editors = svg(schematic, "g", { "data-schematic-editors": "" });
  const drafts = new Set();
  const titleEditor = get("titleEditor"), titleInput = get("titleInput");
  const title = (snapshot = state) => snapshot.title || titleDefault;
  const activeDevice = () => catalog.get(state.device);
  const activeResistors = () => state.resistors.slice(0, result?.shunt ? 3 : 2);
  const format = (value, unit) => {
    if (!Number.isFinite(value)) return "—";
    if (!value) return `0 ${unit}`;
    const scaled = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"]]
      .find(([factor]) => Math.abs(value) >= factor);
    return scaled ? `${Number((value / scaled[0]).toPrecision(5))} ${scaled[1]}${unit}` : `${value.toExponential(3)} ${unit}`;
  };
  const percent = value => Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
  const scales = { "mV": 1e-3, "V": 1, "Ω": 1, "kΩ": 1000, "MΩ": 1000000 };
  const ctrModes = ["estimatePct", "minPct", "maxPct"];
  const ctrLabels = ["Nominal", "Minimum", "Maximum"];

  function svg(host, name, attrs = {}, content) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    host.append(node);
    return node;
  }

  function put(host, name, className, content) {
    const node = document.createElement(name);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    host.append(node);
    return node;
  }

  function options(select, values, labels = values) {
    select.replaceChildren(...values.map((value, index) => new Option(labels[index], value)));
  }

  function card() {
    const host = svg(editors, "foreignObject");
    return { host, body: put(host, "div", "schematic-card") };
  }

  function position(node, x, y, width, height) {
    for (const [key, value] of Object.entries({ x, y, width, height })) node.setAttribute(key, value);
  }

  function parseValue(text, unit) {
    const match = text.trim().match(/^([+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?)\s*(mV|V|[kM]?(?:Ω|ohms?)|[kM])?$/i);
    if (!match) return NaN;
    const suffix = match[2];
    const key = suffix ? (unit.endsWith("V") ? (/^mv$/i.test(suffix) ? "mV" : /^v$/i.test(suffix) ? "V" : "")
      : /v$/i.test(suffix) ? "" : suffix.startsWith("M") ? "MΩ" : /^k/i.test(suffix) ? "kΩ" : "Ω") : unit;
    return Number(match[1]) * scales[key];
  }

  function quantity(body, id, label, units, read, write, resistorIndex) {
    const row = put(body, "div", "quantity"), input = put(row, "input"), select = put(row, "select");
    input.id = id;
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", label);
    select.setAttribute("aria-label", `${label} unit`);
    options(select, units);
    const valid = resistorIndex === undefined ? value => nonnegative(value) && value <= 1e6 : value => positive(value) && value >= 1e-6 && value <= 1e12;
    const readInput = () => parseValue(input.value, select.value);
    function update() {
      if (drafts.has(input)) return;
      const value = read();
      select.value = units.findLast(unit => value >= scales[unit]) ?? (units.includes("V") ? "V" : "Ω");
      input.value = Number((value / scales[select.value]).toPrecision(8));
      input.removeAttribute("aria-invalid");
    }
    function commit() {
      const value = readInput();
      if (!valid(value)) {
        drafts.add(input);
        input.setAttribute("aria-invalid", "true");
        get("calculationStatus").textContent = resistorIndex === undefined
          ? "Enter a nonnegative voltage up to 1 MV." : "Enter a positive resistance from 1 µΩ through 1 TΩ.";
        refresh(false);
        return false;
      }
      drafts.delete(input);
      write(value);
      refresh();
      return true;
    }
    input.addEventListener("input", () => {
      drafts.add(input);
      if (valid(readInput())) input.removeAttribute("aria-invalid");
      else input.setAttribute("aria-invalid", "true");
      if (resistorIndex !== undefined) showSuggestions(resistorIndex);
    });
    input.addEventListener("change", commit);
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        drafts.delete(input);
        refresh(false);
        hideSuggestions();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (commit()) hideSuggestions();
      }
    });
    select.addEventListener("change", () => {
      if (commit() && resistorIndex !== undefined) showSuggestions(resistorIndex);
    });
    if (resistorIndex !== undefined) {
      input.setAttribute("aria-controls", "resistorSuggestions");
      input.addEventListener("focus", () => showSuggestions(resistorIndex));
      input.addEventListener("keydown", event => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        showSuggestions(resistorIndex);
        get("resistorSuggestions").firstElementChild?.focus();
      });
    }
    return { input, select, update, readInput };
  }

  function supplyCard(name, caption, role) {
    const field = card();
    const label = put(field.body, "label", "component-header", name);
    label.htmlFor = role;
    return { ...field, q: quantity(field.body, role, caption, ["mV", "V"], () => state[role], value => { state[role] = value; }) };
  }

  const driverCard = supplyCard("VDRV", "Driver voltage", "drive");
  const pullupCard = supplyCard("VPULL", "Pull-up voltage", "pullup");
  const resistorCards = state.resistors.map((_, index) => {
    const field = card(), id = `R${index + 1}`;
    field.body.classList.add("resistor-card");
    put(field.body, "div", "component-header", id);
    const failure = put(field.body, "span", "resistor-failure", "FAIL");
    failure.hidden = true;
    failure.title = "Nominal resistor stress exceeds the design limit";
    const q = quantity(field.body, `resistance-${index + 1}`, `${id} resistance`, ["Ω", "kΩ", "MΩ"],
      () => state.resistors[index].value, value => updateResistor(index, { value }), index);
    const meta = put(field.body, "div", "resistor-meta"), tolerance = put(meta, "select"), footprint = put(meta, "select");
    tolerance.setAttribute("aria-label", `${id} tolerance`);
    footprint.setAttribute("aria-label", `${id} footprint`);
    options(tolerance, toleranceChoices, toleranceChoices.map(value => `±${value}%`));
    options(footprint, ["0805"]);
    tolerance.addEventListener("change", () => { updateResistor(index, { tolerance: Number(tolerance.value) }); refresh(); });
    footprint.addEventListener("change", () => { updateResistor(index, { footprint: footprint.value }); refresh(); });
    const ratingButton = put(field.body, "button", "part-stress");
    ratingButton.type = "button";
    ratingButton.setAttribute("aria-label", `${id} Pstress and Vstress ratings and design limits`);
    ratingButton.setAttribute("aria-haspopup", "dialog");
    ratingButton.setAttribute("aria-controls", "resistorRatings");
    ratingButton.addEventListener("click", () => openRatings(index));
    const stats = stressMetrics.map(([, label]) => {
      const cell = put(ratingButton, "span", "stress-cell");
      put(cell, "span", "stress-label", label);
      return put(cell, "span", "stress-value", "—");
    });
    return { ...field, id, q, tolerance, footprint, stats, failure, ratingButton };
  });
  const deviceCard = card(), deviceFields = put(deviceCard.body, "div", "device-fields");
  const partLabel = put(deviceFields, "label"), partHeading = put(partLabel, "span", "component-header", "U1 ");
  put(partHeading, "span", "component-role", "Device");
  const partSelect = put(partLabel, "select");
  partSelect.id = "optocouplerPart";
  const ctrLabel = put(deviceFields, "label", "", "CTR"), ctrSelect = put(ctrLabel, "select");
  ctrSelect.id = "ctrAssumption";
  ctrSelect.setAttribute("aria-label", "CTR assumption");
  options(ctrSelect, ctrModes, ctrLabels);
  const baseLabel = put(deviceCard.body, "label", "base-field"), baseControl = put(baseLabel, "input");
  baseControl.type = "checkbox";
  baseControl.id = "baseShunt";
  baseLabel.append("Connect base shunt");
  partSelect.addEventListener("change", () => { state.device = partSelect.value; refresh(); });
  ctrSelect.addEventListener("change", () => { state.ctr = ctrSelect.value; refresh(); });
  baseControl.addEventListener("change", () => { state.baseConnected = baseControl.checked; refresh(); });
  modes.forEach(button => button.addEventListener("click", () => {
    const selected = [...catalog.values()].find(part => Boolean(part.pins.base) === (button.dataset.exposed === "true"));
    if (selected && Boolean(activeDevice().pins.base) !== Boolean(selected.pins.base)) {
      state.device = selected.id;
      refresh();
    }
  }));

  function updateResistor(index, changes, catalogPart) {
    const part = state.resistors[index];
    if (Object.entries(changes).some(([key, value]) => part[key] !== value)) {
      delete part.mpn;
      delete part.tcrPpm;
    }
    Object.assign(part, changes);
    if (catalogPart) {
      part.mpn = catalogPart.mpn;
      part.tcrPpm = catalogPart.tcrPpm;
    }
  }

  function family() {
    return resistorCatalog?.families.find(entry => entry.id === tnpwId);
  }

  function partRating(index) {
    const part = state.resistors[index], catalogFamily = family();
    const pkg = catalogFamily?.packages.find(entry => entry.case === part.footprint);
    return { power: pkg?.powerW[catalogFamily.defaults.mode], voltage: pkg?.workingVoltageV };
  }

  let suggestionFor = null, ratingIndex = 0;
  const suggestionPanel = get("resistorOptions"), suggestionList = get("resistorSuggestions");

  function hideSuggestions() {
    suggestionPanel.hidden = true;
    suggestionFor = null;
  }

  function showSuggestions(index) {
    const field = resistorCards[index], part = state.resistors[index], pkg = family()?.packages.find(entry => entry.case === part.footprint);
    const value = field.q.readInput();
    suggestionFor = index;
    suggestionList.replaceChildren();
    if (!pkg || !positive(value)) { hideSuggestions(); return; }
    const choices = ResistorParts.suggest(resistorCatalog, tnpwId, { package: pkg.code, resistanceOhms: value,
      tolerancePct: part.tolerance, maxErrorPct: 50, limit: 48 });
    const distinct = [...new Map(choices.reverse().map(choice => [choice.resistanceOhms, choice])).values()]
      .sort((a, b) => Math.abs(a.errorPct) - Math.abs(b.errorPct)).slice(0, 6);
    if (!distinct.length) { hideSuggestions(); return; }
    for (const choice of distinct) {
      const button = put(suggestionList, "button", "", format(choice.resistanceOhms, "Ω"));
      button.type = "button";
      button.setAttribute("role", "option");
      button.title = choice.mpn;
      put(button, "span", "", `${choice.errorPct > 0 ? "+" : ""}${choice.errorPct.toFixed(2)}%`);
      button.addEventListener("pointerdown", event => event.preventDefault());
      button.addEventListener("click", () => {
        drafts.delete(field.q.input);
        updateResistor(index, { value: choice.resistanceOhms, tolerance: choice.tolerancePct }, choice);
        refresh();
        field.q.input.focus({ preventScroll: true });
        hideSuggestions();
      });
    }
    const target = field.q.input.getBoundingClientRect(), frame = viewport.getBoundingClientRect();
    suggestionPanel.style.width = `${Math.min(Math.max(180, target.width + 44), frame.width - 16)}px`;
    suggestionPanel.style.left = `${Math.min(target.left - frame.left, frame.width - parseFloat(suggestionPanel.style.width) - 8)}px`;
    suggestionPanel.style.top = `${target.bottom - frame.top + 4}px`;
    suggestionPanel.hidden = false;
  }
  document.addEventListener("pointerdown", event => {
    if (suggestionFor !== null && !resistorCards[suggestionFor].host.contains(event.target) && !suggestionPanel.contains(event.target)) hideSuggestions();
  });
  document.addEventListener("focusin", event => {
    if (suggestionFor !== null && !resistorCards[suggestionFor].host.contains(event.target) && !suggestionPanel.contains(event.target)) hideSuggestions();
  });
  suggestionList.addEventListener("keydown", event => {
    if (suggestionFor === null) return;
    if (event.key === "Escape") {
      const input = resistorCards[suggestionFor].q.input;
      input.focus();
      hideSuggestions();
    } else if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      (event.key === "ArrowUp" ? event.target.previousElementSibling : event.target.nextElementSibling)?.focus();
    } else return;
    event.preventDefault();
  });

  function openRatings(index) {
    hideSuggestions();
    ratingIndex = index;
    const field = resistorCards[index], rating = partRating(index);
    get("resistorRatingsTitle").textContent = `${field.id} · ${state.resistors[index].footprint} ratings`;
    get("resistorRatingsBasis").textContent = `TNPW package reference · ${format(rating.power, "W")} at 70 °C · ${format(rating.voltage, "V")} working voltage`;
    get("resistorPowerLimit").value = state.powerLimit;
    get("resistorVoltageLimit").value = state.voltageLimit;
    get("resistorRatings").showModal();
  }
  for (const id of ["resistorPowerLimit", "resistorVoltageLimit"]) options(get(id), ratingPercentages, ratingPercentages.map(value => `${value}%`));
  get("resistorRatingsCancel").addEventListener("click", () => get("resistorRatings").close());
  get("resistorRatingsForm").addEventListener("submit", event => {
    event.preventDefault();
    state.powerLimit = Number(get("resistorPowerLimit").value);
    state.voltageLimit = Number(get("resistorVoltageLimit").value);
    get("resistorRatings").close();
    refresh();
    resistorCards[ratingIndex].ratingButton.focus();
  });

  function label(host, x, y, content, size, fill = muted, attrs = {}) {
    return svg(host, "text", { x, y, fill, "font-size": size, "font-family": "Consolas, monospace", ...attrs }, content);
  }

  function fit(text, width) {
    const length = text.getComputedTextLength();
    if (length > width) text.setAttribute("font-size", Number(text.getAttribute("font-size")) * width / length);
  }

  function wire(host, x1, y1, x2, y2, stroke = net) {
    svg(host, "line", { x1, y1, x2, y2, stroke });
  }

  const resistorHalfLength = narrow => narrow ? 19 : 26;

  function resistor(host, x, y, name, narrow, failed, horizontal = false) {
    const half = resistorHalfLength(narrow), body = narrow ? 14 : 20;
    const dx = horizontal ? 1 : 0, dy = 1 - dx;
    wire(host, x - dx * (half + lead), y - dy * (half + lead), x - dx * half, y - dy * half, known);
    wire(host, x + dx * half, y + dy * half, x + dx * (half + lead), y + dy * (half + lead), known);
    svg(host, "rect", { x: x - (horizontal ? half : body / 2), y: y - (horizontal ? body / 2 : half),
      width: horizontal ? half * 2 : body, height: horizontal ? body : half * 2, rx: 2,
      fill: failed ? "#a32d3c" : "#13202c", stroke: known, "data-resistor-symbol": name });
    const base = name === "R3";
    label(host, x + (horizontal ? 0 : base ? -14 : 14), y + (horizontal ? 28 : 5), name, 16, known,
      { "text-anchor": horizontal ? "middle" : base ? "end" : "start" });
  }

  function supplyNet(host, x1, y1, x2, y2, name) {
    const vertical = x1 === x2, port = svg(host, "g", { "data-net-arrow": name });
    arrow(port, x1, y1, x2, y2, net);
    label(port, (x1 + x2) / 2 - (vertical ? 9 : 0), vertical ? (y1 + y2) / 2 + 4 : y1 - 10, name, 15, net,
      { "text-anchor": vertical ? "end" : "middle", "data-net-label": name });
  }

  function ground(host, x, y, name, narrow) {
    wire(host, x, y, x, y + 15);
    [13, 8, 3].forEach((half, index) => wire(host, x - half, y + 15 + index * 5, x + half, y + 15 + index * 5));
    label(host, x, y + 42, name, narrow ? 11 : 14, net, { "text-anchor": "middle" });
  }

  function arrow(host, x1, y1, x2, y2, color) {
    wire(host, x1, y1, x2, y2, color);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    svg(host, "path", { d: "M-7 -4 L0 0 L-7 4 Z", fill: color, stroke: "none",
      transform: `translate(${x2} ${y2}) rotate(${angle * 180 / Math.PI})` });
  }

  function resistorCardLayout(width, narrow) {
    const compact = narrow || width < 240;
    const inset = compact ? 8 : 12, controlHeight = compact ? 44 : 36;
    const valueTop = compact ? 44 : 34, metaGap = compact ? 5 : 12;
    const metaTop = valueTop + controlHeight + (compact ? 8 : 12);
    const stackedMeta = width < 172, stackedStress = width - 2 * inset < 180;
    const extraRow = stackedMeta ? controlHeight + metaGap : 0;
    const stressTop = metaTop + controlHeight + extraRow + 8;
    const height = (compact ? 198 : 156) + extraRow;
    return { compact, inset, controlHeight, valueTop, metaTop, metaGap, stackedMeta, stackedStress, stressTop, height };
  }

  function circuitLayout(width, narrow, hasBase, shunt) {
    const drawingWidth = Math.min(width, 920), margin = 12 + (width - drawingWidth) / 2;
    const top = 140, supplyHeight = 86, symbolReach = lead + resistorHalfLength(narrow);
    const deviceHeight = hasBase ? 142 : 94;
    const driverWidth = narrow ? Math.min(186, Math.max(106, width * .28)) : Math.min(212, Math.max(150, drawingWidth * .19));
    const narrowSeriesWidth = Math.min(252, width - driverWidth - 2 * margin - 8);
    const railWidth = Math.min(252, drawingWidth * .28, drawingWidth - 490), railGap = narrow ? 34 : 44;
    const pinSpacing = narrow ? Math.min(136, Math.max(64, width * .25)) : 136;
    const a = narrow ? Math.max(24, margin + narrowSeriesWidth / 2 - symbolReach) : width - margin - railWidth - railGap - pinSpacing;
    const c = a + pinSpacing;
    const driverX = narrow ? width - margin - driverWidth : margin;
    const driverStart = narrow ? width - margin - 9 : driverX + driverWidth + 10;
    const seriesX = narrow ? a + symbolReach : (a + driverStart + 28) / 2;
    const seriesWidth = narrow ? narrowSeriesWidth : Math.min(252, 2 * (seriesX - driverX - driverWidth - 8));
    const seriesCard = resistorCardLayout(seriesWidth, narrow);
    const seriesTop = narrow ? top + deviceHeight + 12 : top;
    const driverY = seriesTop + seriesCard.height + 29;
    const driverEnd = narrow ? seriesX + symbolReach : seriesX - symbolReach;
    const right = c + railGap, rightWidth = Math.min(252, width - margin - right);
    const pullupTop = narrow ? driverY + 43 : top;
    const pullupStart = pullupTop + 20, pullupEnd = pullupTop + 65;
    const pullupResistorTop = pullupTop + supplyHeight + 8;
    const railCard = resistorCardLayout(rightWidth, narrow);
    const pullupResistorHeight = railCard.height;
    const r2Y = pullupResistorTop + pullupResistorHeight / 2;
    const upper = pullupResistorTop + pullupResistorHeight + 34;
    const lower = upper + 102, baseTop = lower + 30;
    const r3Y = baseTop + pullupResistorHeight / 2;
    const groundY = shunt ? r3Y + symbolReach + 20 : lower + 55;
    const bottom = Math.max(groundY + 48, shunt ? baseTop + pullupResistorHeight : 0);
    const deviceWidth = narrow ? Math.min(420, width - 2 * margin) : Math.min(276, a - margin - 38);
    return {
      a, c, driverStart, driverEnd, driverY, seriesX, pullupStart, pullupEnd, r2Y, r3Y, upper, lower, groundY, bottom,
      deviceBox: { x: narrow ? (width - deviceWidth) / 2 : a - 38 - deviceWidth,
        y: narrow ? top : upper - 10, width: deviceWidth, height: deviceHeight },
      driverBox: { x: driverX, y: narrow ? driverY - 29 - supplyHeight : driverY - supplyHeight / 2, width: driverWidth, height: supplyHeight },
      seriesBox: { x: seriesX - seriesWidth / 2, y: seriesTop, width: seriesWidth, ...seriesCard },
      pullupBox: { x: right, y: pullupTop, width: rightWidth, height: supplyHeight },
      pullupResistorBox: { x: right, y: pullupResistorTop, width: rightWidth, ...railCard },
      baseBox: { x: right, y: baseTop, width: rightWidth, ...railCard }
    };
  }

  function drawCircuit(device, layout, narrow, stresses) {
    const circuit = svg(artwork, "g", { "stroke-width": narrow ? 2 : 3, "stroke-linecap": "round", "stroke-linejoin": "round" });
    const { a, c, driverStart, driverEnd, driverY, seriesX, pullupStart, pullupEnd, r2Y, r3Y, upper, lower, groundY } = layout;
    const middle = (a + c) / 2, b = c - 24, y = upper + 51;
    const reach = lead + resistorHalfLength(narrow);
    const driverArrowEnd = narrow ? Math.max(driverEnd, driverStart - 46) : Math.min(driverEnd, driverStart + 46);
    supplyNet(circuit, driverStart, driverY, driverArrowEnd, driverY, "VDRV");
    wire(circuit, driverArrowEnd, driverY, driverEnd, driverY);
    resistor(circuit, seriesX, driverY, "R1", narrow, stresses[0].failed, true);
    if (!narrow) wire(circuit, seriesX + reach, driverY, a, driverY);
    wire(circuit, a, driverY, a, upper);
    supplyNet(circuit, c, pullupStart, c, pullupEnd, "VPULL");
    wire(circuit, c, pullupEnd, c, r2Y - reach);
    resistor(circuit, c, r2Y, "R2", narrow, stresses[1].failed);
    wire(circuit, c, r2Y + reach, c, upper, calculated);
    const coupler = svg(circuit, "g", { "data-optocoupler": device.id, role: "img", "aria-label": `${device.name} optocoupler pinout` });
    svg(coupler, "rect", { x: a - 22, y: upper, width: c - a + 44, height: lower - upper,
      rx: 12, fill: "#142535", stroke: "#638ba5", "stroke-width": 1.5 });
    svg(coupler, "line", { x1: middle, y1: upper + 25, x2: middle, y2: lower - 8,
      stroke: "#638ba5", "stroke-width": 1, "stroke-dasharray": "3 5" });
    const captionBeside = c - a < 100;
    label(coupler, captionBeside ? c + 31 : middle, upper + 16, `U1 · ${device.name}`, narrow ? 13 : 16, "#eaf6ff",
      { "text-anchor": captionBeside ? "start" : "middle" });
    const pin = (x, pinY, mark, terminal) => label(coupler, x, pinY, `${mark}${device.pins[terminal]}`, 12, muted,
      { "data-terminal": terminal, "text-anchor": "end" });
    wire(coupler, a, upper, a, y - 10);
    svg(coupler, "path", { d: `M${a - 10} ${y - 10}h20l-10 20z`, fill: "#13202c", stroke: known });
    wire(coupler, a - 10, y + 10, a + 10, y + 10, known);
    wire(coupler, a, y + 10, a, lower);
    pin(a - 4, upper + 33, "A", "anode");
    pin(a - 4, lower - 8, "K", "cathode");
    wire(coupler, b, y - 16, b, y + 16, known);
    wire(coupler, c, upper, c, y - 22, calculated);
    wire(coupler, c, y - 22, b, y - 9, known);
    arrow(coupler, b, y + 8, c, y + 22, known);
    wire(coupler, c, y + 22, c, lower);
    pin(c - 4, upper + 33, "C", "collector");
    pin(c - 4, lower - 8, "E", "emitter");
    const light = svg(coupler, "g", { "data-led-emission": "", fill: "none", stroke: "#ffcf73", "stroke-width": 1.7 });
    for (const offset of [-7, 3]) {
      const tipX = a + 27, tipY = y + offset - 13;
      wire(light, a + 14, y + offset, tipX, tipY, "#ffcf73");
      svg(light, "path", { d: `M${tipX - 6} ${tipY}h6v6` });
    }
    wire(circuit, a, lower, a, groundY);
    wire(circuit, c, lower, c, groundY);
    const outputY = upper - 12, terminal = c + (narrow ? 45 : 60);
    wire(circuit, c, outputY, terminal, outputY, calculated);
    svg(circuit, "circle", { cx: c, cy: outputY, r: 3, fill: calculated });
    svg(circuit, "circle", { cx: terminal, cy: outputY, r: 4, fill: "#101823", stroke: calculated });
    label(circuit, terminal, outputY - 10, "VOUT", 13, calculated, { "text-anchor": "middle" });
    if (device.pins.base) {
      const baseX = middle + 9, baseY = lower + 19;
      const base = svg(circuit, "g", { "data-base-pin": device.pins.base });
      wire(base, b, y, baseX, y);
      wire(base, baseX, y, baseX, baseY);
      label(base, baseX - 8, baseY - 3, `B${device.pins.base}`, 13, net, { "text-anchor": "end" });
      if (result.shunt) {
        wire(base, baseX, baseY, baseX, r3Y - reach);
        resistor(base, baseX, r3Y, "R3", narrow, stresses[2].failed);
        wire(base, baseX, r3Y + reach, baseX, groundY);
        wire(base, baseX, groundY, c, groundY);
        svg(base, "circle", { cx: c, cy: groundY, r: 3.5, fill: net });
      } else svg(base, "circle", { cx: baseX, cy: baseY, r: 4, fill: "#101823", stroke: net });
    }
    ground(circuit, a, groundY, "IN GND", narrow);
    ground(circuit, c, groundY, "OUT GND", narrow);
  }

  function exportCard(name, value, { x, y, width, height }) {
    const group = svg(artwork, "g", { "data-export-card": "" });
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535", stroke: "#2b475b" });
    fit(label(group, x + 8, y + 24, name, 16, known), width - 16);
    svg(group, "rect", { x: x + 8, y: y + 33, width: width - 16, height: 44, rx: 8, fill: "#1e3547", stroke: "#6a8ca5" });
    fit(label(group, x + 14, y + 61, value, 16, known), width - 28);
  }

  function stressColor(value) {
    if (!Number.isFinite(value)) return muted;
    if (value > 100 * (1 + 1e-12)) return calculated;
    return value >= 100 ? "#ffba52" : known;
  }

  function exportResistorCard(id, part, stress, box) {
    const { x, y, width, height, compact, inset, controlHeight, valueTop, metaTop, metaGap, stackedMeta, stackedStress, stressTop } = box;
    const group = svg(artwork, "g", { "data-export-card": "", "data-resistor-card": id });
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535" });
    label(group, x + 12, y + 24, id, 18, known);
    if (stress.failed) {
      svg(group, "rect", { x: x + width - 58, y: y + 6, width: 46, height: 22, rx: 6, fill: "#502b35", stroke: calculated });
      label(group, x + width - 35, y + 21, "FAIL", 12, calculated, { "text-anchor": "middle" });
    }
    const left = x + inset, inner = width - 2 * inset, column = stackedMeta ? inner : (inner - metaGap) / 2;
    const controls = [
      [format(part.value, "Ω"), left, valueTop, inner, compact ? 18 : 24, known],
      [`±${part.tolerance}%`, left, metaTop, column, compact ? 16 : 20, "#c6d7e5"],
      [part.footprint, stackedMeta ? left : left + column + metaGap,
        stackedMeta ? metaTop + controlHeight + metaGap : metaTop, column, compact ? 16 : 20, known]
    ];
    for (const [content, fieldX, top, fieldWidth, size, color] of controls) {
      svg(group, "rect", { x: fieldX, y: y + top, width: fieldWidth, height: controlHeight, rx: 6, fill: "#1e3547", stroke: "#6a8ca5" });
      fit(label(group, fieldX + 9, y + top + controlHeight / 2, content, size, color,
        { "dominant-baseline": "central" }), fieldWidth - 18);
    }
    wire(group, left, y + stressTop, left + inner, y + stressTop, "#2b4152");
    const cellWidth = stackedStress ? inner : (inner - 12) / 2;
    stressMetrics.forEach(([key, name], index) => {
      const cellX = left + (stackedStress ? 0 : index * (cellWidth + 12));
      const baseline = y + stressTop + 17 + (stackedStress ? index * 23 : 0);
      label(group, cellX, baseline, name, 10.5);
      fit(label(group, cellX + cellWidth, baseline, percent(stress[key]), 16, stressColor(stress[key]),
        { "text-anchor": "end" }), cellWidth - 47);
    });
  }

  function draw(stresses) {
    const device = activeDevice();
    if (!device) return;
    const width = Math.max(232, viewport.clientWidth), narrow = width < 630;
    const margin = 12, gap = 8;
    const layout = circuitLayout(width, narrow, Boolean(device.pins.base), Boolean(result.shunt));
    const { deviceBox, driverBox, seriesBox, pullupBox, pullupResistorBox, baseBox } = layout;
    const tilesTop = layout.bottom + 8;
    const tileWidth = (width - 2 * margin - gap) / 2, rowHeight = 72;
    const footer = tilesTop + 2 * rowHeight + gap + 12, height = footer + 42;
    const focusedTitle = document.activeElement?.id === "schematicTitle";
    artwork.replaceChildren();
    schematic.setAttribute("viewBox", `0 0 ${width} ${height}`);
    schematic.setAttribute("width", width);
    schematic.setAttribute("height", height);
    schematic.toggleAttribute("data-compact", narrow);
    schematic.setAttribute("aria-label", `${title()} · ${device.name} · output ${format(result.on.voltage, "V")}`);
    svg(artwork, "rect", { x: 1, y: 1, width: width - 2, height: height - 2, rx: 12, fill: "#101823", stroke: "#39586f" });
    svg(artwork, "image", { x: 16, y: 13, width: 112, height: 36, href: logo || "../logo.png", "data-circuit-logo": "" });
    const stamp = build ? svg(artwork, "a", { href: `https://github.com/miniPCB/minipcb.github.io/commit/${build.commit}`,
      target: "_blank", rel: "noopener", "data-build-commit": build.commit, "data-built-at": build.builtAt }) : artwork;
    label(stamp, 16, 64, build ? `${build.builtAt.slice(0, 19).replace("T", " ")} UTC · ${build.commit.slice(0, 7)}` : "Unpublished source",
      11, muted, { "data-circuit-build-label": "" });
    const titleButton = svg(artwork, "g", { id: "schematicTitle", tabindex: 0, role: "button", "aria-label": "Edit circuit title",
      "aria-controls": "titleEditor", "data-circuit-title": "" });
    svg(titleButton, "rect", { x: 12, y: 80, width: width - 24, height: 48, rx: 8, fill: "transparent", "data-editor-only": "" });
    fit(label(titleButton, width / 2, 112, title(), narrow ? 23 : 34, "#eaf6ff", { "text-anchor": "middle", "font-weight": 600 }), width - 44);
    titleButton.addEventListener("click", openTitle);
    titleButton.addEventListener("keydown", event => {
      if (["Enter", " "].includes(event.key)) { event.preventDefault(); openTitle(); }
    });
    if (focusedTitle) titleButton.focus({ preventScroll: true });
    function place(field, box) {
      position(field.host, box.x, box.y, box.width, box.height);
      field.body.toggleAttribute("data-slim", box.width < 152);
    }
    place(deviceCard, deviceBox);
    exportCard(`U1 · ${device.name}`, `${device.partNumber} · ${ctrLabels[ctrModes.indexOf(state.ctr)]}`,
      deviceBox);
    place(driverCard, driverBox);
    place(pullupCard, pullupBox);
    exportCard("VDRV", format(state.drive, "V"), driverBox);
    exportCard("VPULL", format(state.pullup, "V"), pullupBox);
    const resistorBoxes = [seriesBox, pullupResistorBox, baseBox];
    resistorCards.forEach((field, index) => {
      const visible = index < 2 || Boolean(result.shunt);
      field.host.style.display = visible ? "" : "none";
      if (!visible) return;
      const box = resistorBoxes[index], part = state.resistors[index];
      position(field.host, box.x, box.y, box.width, box.height);
      field.body.toggleAttribute("data-compact-card", box.compact);
      field.body.toggleAttribute("data-stacked-meta", box.stackedMeta);
      field.body.toggleAttribute("data-stacked-stress", box.stackedStress);
      for (const [name, property] of [["inset", "inset"], ["row-height", "controlHeight"], ["value-top", "valueTop"],
        ["meta-top", "metaTop"], ["meta-gap", "metaGap"], ["stress-top", "stressTop"]]) {
        field.body.style.setProperty(`--card-${name}`, `${box[property]}px`);
      }
      exportResistorCard(field.id, part, stresses[index], box);
    });
    drawCircuit(device, layout, narrow, stresses);
    const tiles = [
      ["on", "VOUT · Driven", result.on.voltage, "V", "#75d5ff", "#12354b"],
      ["forward", "LED current", result.forward, "A", "#81e6b8", "#143d35"],
      ["collector", "Collector current", result.on.collector, "A", "#ffd083", "#44331c"],
      ["off", "VOUT · Dark", result.off.voltage, "V", "#d0acff", "#2c2348"]
    ];
    tiles.forEach(([key, caption, value, unit, accent, fill], index) => {
      const x = margin + index % 2 * (tileWidth + gap), y = tilesTop + Math.floor(index / 2) * (rowHeight + gap);
      const tile = svg(artwork, "g", { "data-operating-point": key });
      svg(tile, "rect", { x, y, width: tileWidth, height: rowHeight, rx: 8, fill });
      svg(tile, "rect", { x, y: y + 8, width: 4, height: rowHeight - 16, rx: 2, fill: accent });
      fit(label(tile, x + 10, y + 20, caption, 15, accent), tileWidth - 20);
      fit(label(tile, x + tileWidth - 10, y + 51, format(value, unit), narrow ? 23 : 30, accent,
        { "text-anchor": "end", "font-weight": 700, "data-operating-value": key }), tileWidth - 20);
    });
    for (const [x, width, text, color, fill] of [[margin, 79, "Known", known, "#173b31"], [margin + 87, 112, "Calculated", calculated, "#462b32"]]) {
      svg(artwork, "rect", { x, y: footer, width, height: 28, rx: 8, fill });
      label(artwork, x + 10, footer + 19, text, 14, color);
    }
    titleEditor.style.left = "12px";
    titleEditor.style.top = "80px";
    titleEditor.style.width = `${width - 24}px`;
  }

  function openTitle() {
    hideSuggestions();
    titleInput.value = title();
    titleEditor.hidden = false;
    titleInput.focus();
    titleInput.select();
  }

  function closeTitle(refocus) {
    titleEditor.hidden = true;
    if (refocus) get("schematicTitle")?.focus({ preventScroll: true });
  }
  titleEditor.addEventListener("submit", event => {
    event.preventDefault();
    state.title = titleInput.value.trim();
    closeTitle(false);
    refresh();
    get("schematicTitle")?.focus({ preventScroll: true });
  });
  titleEditor.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); closeTitle(true); }
  });
  titleEditor.addEventListener("focusout", event => {
    if (!titleEditor.contains(event.relatedTarget)) closeTitle(false);
  });

  function stressReadings() {
    const voltages = [result.forward * state.resistors[0].value, result.on.collector * state.resistors[1].value, result.on.base];
    return activeResistors().map((part, index) => {
      const rating = partRating(index), voltage = voltages[index], power = voltage ** 2 / part.value;
      const p = 100 * power / (rating.power * state.powerLimit / 100);
      const v = 100 * voltage / (rating.voltage * state.voltageLimit / 100);
      return { voltage, power, p, v, failed: p > 100 * (1 + 1e-12) || v > 100 * (1 + 1e-12) };
    });
  }

  function operatingRows(device) {
    const rows = [
      ["Driver voltage", format(state.drive, "V")],
      ["Pull-up voltage", format(state.pullup, "V")],
      ["LED forward current", format(result.forward, "A")],
      ["LED forward voltage", format(result.vf, "V")],
      ["Active-region CTR estimate", percent(result.ctr)],
      ["Datasheet CTR range", `${device.ctr.minPct}% to ${device.ctr.maxPct}% at ${device.ctr.referenceMa} mA, ${device.ctr.referenceV} V`],
      ["Collector current", format(result.on.collector, "A")],
      ["Driven output", format(result.on.voltage, "V")],
      ["Driven output range", result.onRange.map(value => format(value, "V")).join(" to ")],
      ["Dark output", format(result.off.voltage, "V")],
      ["Output DC power", format(result.on.voltage * result.on.collector, "W")]
    ];
    if (device.pins.base) rows.push(["Base voltage", format(result.on.base, "V")],
      ["Base shunt current", format(result.shunt ? result.on.base / result.shunt : 0, "A")]);
    return rows;
  }

  const bomHeader = ["REF DES", "QTY", "VALUE", "TOLERANCE", "FOOTPRINT", "PN", "DESCRIPTION", "PSTRESS", "VSTRESS", "PART STATUS"];
  let bom = [];

  function renderReports(device, stresses) {
    const table = get("characteristicsTable").tBodies[0], source = get("deviceSource");
    table.replaceChildren();
    for (const [name, value] of operatingRows(device)) {
      const row = table.insertRow(), heading = put(row, "th", "", name);
      heading.scope = "row";
      row.insertCell().textContent = value;
    }
    source.replaceChildren();
    const link = put(source, "a", "", `${device.manufacturer} datasheet · ${device.source.document}`);
    link.href = device.source.url;
    link.target = "_blank";
    link.rel = "noopener";
    source.append(document.createElement("br"), device.led.voltageBasis, " · ", device.ctr.basis);
    const data = activeResistors().map((part, index) => {
      const { p, v } = stresses[index], value = format(part.value, "Ω"), tol = `±${part.tolerance}%`;
      return [`R${index + 1}`, "1", value, tol, `R${part.footprint}`, part.mpn ?? "—",
        `Resistor, ${value}, ${tol}, ${part.footprint}${Number.isFinite(part.tcrPpm) ? `, ${part.tcrPpm} ppm` : ""}`,
        percent(p), percent(v), part.mpn ? "Applied" : "Unassigned"];
    });
    data.push(["U1", "1", device.name, "—", device.package, device.partNumber,
      `Optocoupler, phototransistor, ${device.package}, ${device.pins.base ? "exposed base" : "internal base"}`, "—", "—", "Applied"]);
    const body = get("partsListRows"), headers = ["PN", "Description", "Pstress", "Vstress"];
    body.replaceChildren();
    for (const part of data) {
      const row = body.insertRow(), heading = put(row, "th", "", part[0]);
      heading.scope = "row";
      part.slice(5, 9).forEach((value, index) => {
        const cell = row.insertCell();
        cell.dataset.label = headers[index];
        cell.textContent = value;
      });
    }
    const nextBom = [bomHeader, ...data];
    if (JSON.stringify(nextBom) !== JSON.stringify(bom)) {
      get("partsListStatus").hidden = true;
      get("partsListCopyFallback").hidden = true;
    }
    bom = nextBom;
  }

  function refresh(save = true) {
    const device = activeDevice();
    if (!device) return;
    result = solve(state, device);
    if (!result.shunt) drafts.delete(resistorCards[2].q.input);
    const stresses = stressReadings(), invalid = [...drafts].some(input => input.hasAttribute("aria-invalid"));
    const faults = [
      result.forward * 1000 > device.limits.forwardMa && "LED forward current",
      result.forward * result.vf * 1000 > device.limits.inputMw && "LED dissipation",
      result.on.collector * 1000 > device.limits.collectorMa && "collector current",
      Math.max(result.on.voltage, result.off.voltage) > device.limits.collectorV && "collector-emitter voltage",
      result.on.voltage * result.on.collector * 1000 > device.limits.outputMw && "phototransistor dissipation",
      (result.forward * result.vf + result.on.voltage * result.on.collector) * 1000 > device.limits.totalMw && "combined device dissipation",
      ...stresses.map((stress, index) => stress.failed && `R${index + 1} design stress`)
    ].filter(Boolean);
    get("calculationStatus").hidden = !invalid;
    const prompt = get("designPrompt");
    prompt.hidden = !faults.length && result.forward >= 1e-6;
    get("designPromptTitle").textContent = faults.length ? "DC limits exceeded" : "Input LED off";
    get("designPromptText").textContent = faults.length ? `Check ${faults.join(", ")} against the selected ratings.`
      : "The input current is below 1 µA. Check the driver voltage and series resistance.";
    for (const button of modes) {
      const exposed = button.dataset.exposed === "true";
      button.disabled = ![...catalog.values()].some(part => Boolean(part.pins.base) === exposed);
      button.setAttribute("aria-pressed", String(Boolean(device.pins.base) === exposed));
    }
    partSelect.value = device.id;
    ctrSelect.value = state.ctr;
    baseLabel.hidden = !device.pins.base;
    baseControl.checked = state.baseConnected;
    driverCard.q.update();
    pullupCard.q.update();
    resistorCards.forEach((field, index) => {
      const part = state.resistors[index], stress = stresses[index];
      field.q.update();
      field.tolerance.value = part.tolerance;
      field.footprint.value = part.footprint;
      field.failure.hidden = !stress?.failed;
      stressMetrics.forEach(([key], at) => {
        const value = stress?.[key], display = field.stats[at];
        display.textContent = display.title = percent(value);
        display.style.color = stressColor(value);
      });
    });
    draw(stresses);
    renderReports(device, stresses);
    for (const id of ["ltspiceDownload", "markdownDownload", "downloadCircuit", "copyPartsList"]) get(id).disabled = invalid;
    if (save) memory?.schedule();
  }

  get("copyPartsList").addEventListener("click", async () => {
    const snapshot = bom;
    const content = snapshot.map(row => row.map(value => String(value).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\r\n") + "\r\n";
    const status = get("partsListStatus"), fallback = get("partsListCopyFallback");
    try {
      await navigator.clipboard.writeText(content);
      if (JSON.stringify(snapshot) !== JSON.stringify(bom)) return;
      status.textContent = "BOM copied.";
      fallback.hidden = true;
    } catch (_) {
      if (JSON.stringify(snapshot) !== JSON.stringify(bom)) return;
      fallback.value = content;
      fallback.hidden = false;
      fallback.select();
      status.textContent = "Copy the selected BOM text.";
    }
    status.hidden = false;
  });

  const drawer = get("characteristicsDrawer"), drawerToggle = get("characteristicsToggle"), memoryPanel = get("calculatorMemory");
  function showCharacteristics(open, focus = false) {
    if (open && window.innerWidth < 1000 && memoryPanel.open) memoryPanel.open = false;
    drawer.classList.toggle("is-open", open);
    drawer.inert = !open;
    drawer.setAttribute("aria-hidden", String(!open));
    drawerToggle.setAttribute("aria-expanded", String(open));
    if (focus) (open ? get("characteristicsClose") : drawerToggle).focus({ preventScroll: true });
  }
  drawerToggle.addEventListener("click", () => showCharacteristics(drawer.inert, true));
  get("characteristicsClose").addEventListener("click", () => showCharacteristics(false, true));
  drawer.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); showCharacteristics(false, true); }
  });
  memoryPanel.addEventListener("toggle", () => {
    if (memoryPanel.open && window.innerWidth < 1000) showCharacteristics(false);
  });
  function viewportChanged() {
    document.documentElement.style.setProperty("--nav-height", `${get("toolNav").offsetHeight}px`);
    if (!result) return;
    if (suggestionFor !== null) hideSuggestions();
    draw(stressReadings());
  }
  new ResizeObserver(() => {
    if (Math.max(232, viewport.clientWidth) !== Number(schematic.getAttribute("width"))
      || get("toolNav").offsetHeight !== parseFloat(document.documentElement.style.getPropertyValue("--nav-height"))) viewportChanged();
  }).observe(viewport);

  function spiceNetlist(device) {
    const { diode } = result, { forwardBeta, reverseBeta, saturationA, collectorOhms, leakageReferenceV, leakageMaxNa } = device.transistor;
    const { lowKneeMa, highKneeMa, referenceMa, referenceV } = device.ctr;
    const normalized = (referenceMa / (referenceMa + lowKneeMa)) / (1 + referenceMa / highKneeMa);
    const factor = device.ctr[state.ctr] / (100 * (forwardBeta + 1) * normalized) * (1 + photoKneeV / referenceV);
    const led = "max(V(VDRV,ANODE)/RIN,0)", vc = "max(V(C_INTERNAL),0)";
    const drive = `${factor}*${led}*(${led}/(${led}+${lowKneeMa / 1000}))/(1+${led}/${highKneeMa / 1000})*${vc}/(${vc}+${photoKneeV})`;
    return [
      `* ${title().replace(/[^\x20-\x7e]/g, "")} | ${device.partNumber}`,
      "* DC estimation model; RREF provides a numerical reference for the isolated input.",
      `.param RIN=${state.resistors[0].value}`,
      `VDRV VDRV IN_GND DC ${state.drive}`, "R1 VDRV SENSE {RIN}", "VSENSE SENSE ANODE 0",
      "DLED ANODE IN_GND INPUT_LED", "RREF IN_GND 0 1e6",
      `VPULL VPULL 0 DC ${state.pullup}`, `R2 VPULL OUT ${state.resistors[1].value}`, `RC OUT C_INTERNAL ${collectorOhms}`,
      "QPHOTO C_INTERNAL BASE 0 PHOTO_NPN", `BPHOTO C_INTERNAL BASE I={${drive}}`,
      `RDARK C_INTERNAL 0 ${leakageReferenceV / (leakageMaxNa * 1e-9)}`,
      ...(result.shunt ? [`R3 BASE 0 ${result.shunt}`] : []),
      `.model INPUT_LED D(IS=${diode.saturation} N=${device.led.ideality} RS=${diode.seriesOhms} TNOM=${device.temperatureC})`,
      `.model PHOTO_NPN NPN(IS=${saturationA} BF=${forwardBeta} BR=${reverseBeta} TNOM=${device.temperatureC})`,
      `.temp ${device.temperatureC}`, ".options gmin=1e-13 abstol=1e-11 reltol=1e-4",
      ".op", ".meas op LED_current_A PARAM I(VSENSE)", ".meas op Collector_current_A PARAM -I(VPULL)",
      ".meas op Output_V PARAM V(OUT)", ".end", ""
    ].join("\n");
  }

  const mdEscape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replaceAll("|", "\\|");
  function markdownTable(headers, rows) {
    return [headers, headers.map(() => "---"), ...rows].map(row => `| ${row.map(mdEscape).join(" | ")} |`).join("\n");
  }

  function markdownReport(device) {
    const stamp = build ? `Calculator build ${build.builtAt} · [${build.commit}](https://github.com/miniPCB/minipcb.github.io/commit/${build.commit})`
      : "Calculator build unpublished";
    return [`# ${mdEscape(title())}`, stamp, `Device · ${device.manufacturer} ${device.partNumber}`,
      `[${device.source.document} datasheet](${device.source.url})`, "## Circuit characteristics",
      markdownTable(["Measurement", "Value"], operatingRows(device)), "## Parts list", markdownTable(bomHeader, bom.slice(1)),
      "## DC model", "The LED uses the Shockley equation with series resistance. Current-dependent optical injection drives an Ebers–Moll BJT. The output is found at the pull-up load-line intersection. CTR bounds and resistor tolerances are estimated at 25 °C.",
      "## LTspice netlist", `\`\`\`spice\n${spiceNetlist(device)}\`\`\``, ""].join("\n\n");
  }

  function download(content, extension, type) {
    const stem = title().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "optocoupler";
    const url = URL.createObjectURL(new Blob([content], { type })), anchor = put(document.body, "a");
    anchor.href = url;
    anchor.download = `${stem}.${extension}`;
    anchor.hidden = true;
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  get("ltspiceDownload").addEventListener("click", () => download(spiceNetlist(activeDevice()), "cir", "text/plain;charset=utf-8"));
  get("markdownDownload").addEventListener("click", () => download(markdownReport(activeDevice()), "md", "text/markdown;charset=utf-8"));
  const logoReady = fetch("../logo.png").then(response => {
    if (!response.ok) return null;
    return response.blob().then(blob => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    }));
  }).then(data => {
    logo = data;
    if (result) draw(stressReadings());
  }).catch(() => {});
  get("downloadCircuit").addEventListener("click", async () => {
    const copy = schematic.cloneNode(true);
    await logoReady;
    if (!logo) {
      get("calculationStatus").textContent = "The miniPCB logo could not be embedded in the export.";
      get("calculationStatus").hidden = false;
      return;
    }
    copy.removeAttribute("id");
    copy.setAttribute("role", "img");
    copy.querySelectorAll("[data-schematic-editors], [data-editor-only]").forEach(node => node.remove());
    copy.querySelectorAll("[data-export-card]").forEach(node => node.removeAttribute("data-export-card"));
    const heading = copy.querySelector("#schematicTitle");
    for (const attribute of ["id", "role", "tabindex", "aria-controls", "aria-label", "data-circuit-title"]) heading.removeAttribute(attribute);
    copy.querySelector("[data-circuit-logo]").setAttribute("href", logo);
    download(new XMLSerializer().serializeToString(copy), "svg", "image/svg+xml;charset=utf-8");
  });

  function describe(snapshot) {
    const device = catalog.get(snapshot.device);
    const fields = [
      { id: "title", label: "Circuit title", value: title(snapshot) },
      { id: "drive", label: "Driver voltage", value: format(snapshot.drive, "V") },
      { id: "pullup", label: "Pull-up voltage", value: format(snapshot.pullup, "V") },
      { id: "ctr", label: "CTR assumption", value: ctrLabels[ctrModes.indexOf(snapshot.ctr)] },
      { id: "powerLimit", label: "Resistor power limit", value: `${snapshot.powerLimit}%` },
      { id: "voltageLimit", label: "Resistor voltage limit", value: `${snapshot.voltageLimit}%` }
    ];
    const parts = snapshot.resistors.slice(0, snapshot.baseConnected && device?.pins.base ? 3 : 2).map((part, index) => ({
      name: `R${index + 1}`, summary: `${format(part.value, "Ω")}, ±${part.tolerance}%, ${part.footprint}`,
      values: { resistance: { label: "resistance", value: format(part.value, "Ω") }, tolerance: { label: "tolerance", value: `±${part.tolerance}%` },
        footprint: { label: "footprint", value: part.footprint }, pn: { label: "part number", value: part.mpn ?? "—" } }
    }));
    parts.push({ name: "U1", summary: device?.partNumber ?? snapshot.device,
      values: { pn: { label: "part number", value: device?.partNumber ?? snapshot.device } } });
    return { fields, parts };
  }

  function restore(snapshot) {
    if (snapshot?.version !== 1 || !catalog.has(snapshot.device) || typeof snapshot.title !== "string"
      || ![snapshot.drive, snapshot.pullup].every(value => nonnegative(value) && value <= 1e6)
      || !ctrModes.includes(snapshot.ctr) || typeof snapshot.baseConnected !== "boolean"
      || ![snapshot.powerLimit, snapshot.voltageLimit].every(value => ratingPercentages.includes(value))
      || !Array.isArray(snapshot.resistors) || snapshot.resistors.length !== 3
      || !snapshot.resistors.every(part => part && part.value >= 1e-6 && part.value <= 1e12
        && toleranceChoices.includes(part.tolerance) && /^\d{4}$/.test(part.footprint))) throw new Error("The saved optocoupler circuit is invalid.");
    state = snapshot;
    drafts.clear();
    closeTitle(false);
    hideSuggestions();
    setFootprints();
    refresh(false);
  }

  function setFootprints() {
    const cases = family()?.packages.map(pkg => pkg.case) ?? ["0805"];
    resistorCards.forEach((field, index) => options(field.footprint, [...new Set([...cases, state.resistors[index].footprint])]));
  }

  async function loadDevices() {
    async function read(file) {
      const response = await fetch(`../parts/optocouplers/${file}`);
      if (!response.ok) throw new Error("Catalog file unavailable.");
      return response.json();
    }
    const index = await read("index.json");
    if (index.schemaVersion !== 1 || !Array.isArray(index.files) || !index.files.every(file => /^[a-z0-9-]+\.json$/.test(file))) {
      throw new Error("Invalid catalog index.");
    }
    const parts = await Promise.all(index.files.map(read));
    for (const part of parts) {
      const { pins, led, ctr, transistor, limits } = part;
      if (!/^[a-z0-9-]+$/.test(part.id) || catalog.has(part.id)
        || ![part.name, part.partNumber, part.manufacturer, part.package, part.source?.document].every(value => typeof value === "string" && value.trim())
        || !/^https:\/\//.test(part.source?.url) || !Number.isFinite(part.temperatureC)
        || !["anode", "cathode", "collector", "emitter"].every(key => Number.isSafeInteger(pins?.[key]) && pins[key] > 0)
        || (pins.base !== undefined && (!Number.isSafeInteger(pins.base) || pins.base < 1))
        || ![led?.referenceMa, led?.referenceV, led?.ideality, led?.seriesOhms, ctr?.referenceMa, ctr?.referenceV, ctr?.minPct, ctr?.estimatePct,
          ctr?.maxPct, ctr?.lowKneeMa, ctr?.highKneeMa, transistor?.forwardBeta, transistor?.reverseBeta, transistor?.collectorOhms,
          transistor?.saturationA, transistor?.leakageMaxNa, transistor?.leakageReferenceV, limits?.forwardMa, limits?.inputMw,
          limits?.collectorMa, limits?.collectorV, limits?.outputMw].every(positive)
        || !positive(diodeParameters(part).saturation) || ctr.minPct > ctr.estimatePct || ctr.estimatePct > ctr.maxPct) throw new Error("Invalid optocoupler entry.");
      catalog.set(part.id, part);
    }
    if (!catalog.has(state.device)) throw new Error("Default device missing.");
    options(partSelect, parts.map(part => part.id), parts.map(part => part.name));
    resistorCatalog = await ResistorParts.load().catch(() => null);
    setFootprints();
    viewportChanged();
    refresh(false);
    memory = CalculatorMemory.create({
      storageKey: "minipcb-optocoupler-memory-v1", defaultTitle: titleDefault, circuitTitle: title, describe, restore,
      capture: () => result && !drafts.size ? { title: title(), summary: `${activeDevice().name} · ${format(result.forward, "A")} · ${format(result.on.voltage, "V")}`, state } : null
    });
    const compact = matchMedia("(max-width: 650px)");
    get("partsList").open = !compact.matches;
    compact.addEventListener("change", () => { get("partsList").open = !compact.matches; });
  }

  window.optocouplerReady = loadDevices().catch(() => {
    get("calculationStatus").textContent = "The optocoupler catalog could not be loaded. Reload the calculator to try again.";
    get("calculationStatus").hidden = false;
  });
  fetch("build.json", { cache: "no-cache" }).then(response => response.ok ? response.json() : null).then(metadata => {
    if (metadata && /^[a-f0-9]{40}$/i.test(metadata.commit) && Number.isFinite(Date.parse(metadata.builtAt))) {
      build = { commit: metadata.commit.toLowerCase(), builtAt: new Date(metadata.builtAt).toISOString() };
      if (result) draw(stressReadings());
    }
  }).catch(() => {});
})();
