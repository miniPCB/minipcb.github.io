(() => {
  "use strict";

  const titleDefault = "Optocoupler Calculator";
  const topologyLabels = { inverting: "Inverting", "non-inverting": "Non-inverting" };
  const starts = {
    version: 1, title: "", topology: "inverting", device: "pc817", drive: 3.3, pullup: 5, baseConnected: false,
    driveTolerance: 0, pullupTolerance: 0, powerLimit: 100, voltageLimit: 100,
    resistors: [
      { value: 430, tolerance: 1, footprint: "0805" },
      { value: 4700, tolerance: 1, footprint: "0805" },
      { value: 220000, tolerance: 1, footprint: "0805" }
    ]
  };
  const toleranceChoices = [0.1, 0.25, 0.5, 1, 2, 5];
  const supplyToleranceChoices = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const ratingPercentages = [100, 90, 80, 75, 60, 50, 40, 25, 20, 10, 5, 1];
  const stressMetrics = [["p", "Pstress"], ["v", "Vstress"]];
  const tnpwId = "vishay-tnpw-e3";
  const net = "#54d2ff", known = "#6ee7ac", calculated = "#ff8e8e", muted = "#a8bece";
  const lead = 20, optocouplerLead = 10, photoKneeV = 0.001;
  const negligibleCurrent = 1e-6, lowCurrentGuideline = 1e-3, highOutputGuideline = 0.01;
  const pullupResistanceGuideline = 200e3, darkOutputTarget = 0.01;
  const shuntLossGuideline = 0.10;
  const thermalVoltage = temperature => 8.617333262e-5 * (temperature + 273.15);
  const positive = value => Number.isFinite(value) && value > 0;
  const nonnegative = value => Number.isFinite(value) && value >= 0;
  const validSupplyTolerance = value => nonnegative(value) && value < 100;
  const toleranceRange = (value, tolerance) => [value * (1 - tolerance / 100), value * (1 + tolerance / 100)];
  const extrema = values => [Math.min(...values), Math.max(...values)];
  const catalog = new Map();
  let state = structuredClone(starts), result, resistorCatalog, memory, logo, build;

  function diodeParameters(device, referenceV = device.led.referenceV) {
    const { referenceMa, ideality, seriesOhms } = device.led;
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
    const seriesOhms = resistance + diode.seriesOhms;
    const upper = supply / seriesOhms;
    if (!upper) return 0;
    const voltageAt = current => diode.slope * Math.log1p(current / diode.saturation) + current * seriesOhms;
    // Logarithmic bracketing also resolves the sub-microampere part of the load line.
    return Math.exp(root(Math.log(Number.MIN_VALUE), Math.log(upper),
      x => voltageAt(Math.exp(x)) > supply));
  }

  function relativeCtr(current, { referenceMa, lowKneeMa, highKneeMa }, kneeMa = lowKneeMa) {
    const response = ma => ma / (ma + kneeMa) / (1 + ma / highKneeMa);
    return response(current * 1000) / response(referenceMa);
  }

  function transistorPoint(device, vce, forward, ctrPct, shunt, leakageFraction) {
    const { forwardBeta, reverseBeta, saturationA } = device.transistor;
    const { leakageConductance = 0 } = device;
    const vt = thermalVoltage(device.temperatureC), { referenceV } = device.ctr;
    // A small collection knee keeps the optical source passive at zero collector voltage.
    const photo = forward * ctrPct / (100 * (forwardBeta + 1))
      * (vce / (vce + photoKneeV)) * (1 + photoKneeV / referenceV);
    const baseConductance = shunt ? 1 / shunt : 0;
    const junction = volts => saturationA * Math.expm1(volts / vt);
    const baseHigh = vt * Math.log1p(forwardBeta * (photo + saturationA / reverseBeta) / saturationA);
    const vbe = root(0, baseHigh, voltage =>
      junction(voltage) / forwardBeta + junction(voltage - vce) / reverseBeta + voltage * baseConductance > photo);
    // Ebers–Moll collector current includes reverse transport when the base–collector junction conducts.
    const collector = junction(vbe) - (1 + 1 / reverseBeta) * junction(vbe - vce) + photo
      + leakageFraction * vce * leakageConductance;
    return { vbe, photo, collector };
  }

  function darkConductance(device) {
    const { leakageMaxNa, leakageReferenceV, collectorOhms } = device.transistor;
    const ratedCurrent = leakageMaxNa * 1e-9;
    const internalVce = leakageReferenceV - ratedCurrent * collectorOhms;
    if (!positive(internalVce)) throw new Error("Invalid dark-current reference.");
    // The datasheet rating is total terminal current with the LED off and the base open.
    const intrinsic = transistorPoint(device, internalVce, 0, 0, 0, 0).collector;
    return Math.max(0, (ratedCurrent - intrinsic) / internalVce);
  }

  function outputPoint(device, supply, load, forward, ctrPct, shunt, nonInverting, leakageFraction = 1) {
    if (!supply) return { voltage: 0, vce: 0, vbe: 0, photo: 0, collector: 0, shuntCurrent: 0, dissipation: 0 };
    const rc = device.transistor.collectorOhms;
    const at = vce => transistorPoint(device, vce, forward, ctrPct, shunt, leakageFraction);
    // R2 is in series with the two-terminal output stage in both circuits.
    const internal = root(0, supply, vce => at(vce).collector > (supply - vce) / (load + rc));
    const collector = (supply - internal) / (load + rc);
    const vce = internal + collector * rc, { vbe, photo } = at(internal);
    const shuntCurrent = shunt ? vbe / shunt : 0;
    const dissipation = Math.max(0, vce * collector - vbe * shuntCurrent);
    return { voltage: nonInverting ? collector * load : vce, vce, vbe, photo, collector, shuntCurrent, dissipation };
  }

  function solve(snapshot, device) {
    const [series, load, base] = snapshot.resistors;
    const { ctr } = device;
    const nonInverting = snapshot.topology === "non-inverting";
    const shunt = device.pins.base && snapshot.baseConnected ? base.value : 0;
    const diode = diodeParameters(device);
    const forward = ledCurrent(snapshot.drive, series.value, diode);
    const vf = diode.slope * Math.log1p(forward / diode.saturation) + forward * diode.seriesOhms;
    const nominalCtr = ctr.estimatePct * relativeCtr(forward, ctr);
    const on = outputPoint(device, snapshot.pullup, load.value, forward, nominalCtr, shunt, nonInverting);
    const off = outputPoint(device, snapshot.pullup, load.value, 0, 0, shunt, nonInverting);
    const openBase = shunt ? outputPoint(device, snapshot.pullup, load.value, forward, nominalCtr, 0, nonInverting) : on;
    const resistorRange = part => toleranceRange(part.value, part.tolerance);
    const driveRange = toleranceRange(snapshot.drive, snapshot.driveTolerance);
    const pullupRange = toleranceRange(snapshot.pullup, snapshot.pullupTolerance);
    const [seriesLow, seriesHigh] = resistorRange(series);
    // Every I-V curve is monotone. The low-current corner uses the high Vf curve and the high series resistance.
    const forwardRange = [ledCurrent(driveRange[0], seriesHigh, diodeParameters(device, device.led.maxV)),
      ledCurrent(driveRange[1], seriesLow, diodeParameters(device, device.led.minV))];
    // Optical injection increases with LED current on both curves even when the ratio rolls off.
    const drivenInputs = [...new Set(forwardRange)].flatMap(current => [
      [current, ctr.minPct * relativeCtr(current, ctr, ctr.minLowKneeMa)],
      [current, ctr.maxPct * relativeCtr(current, ctr)]
    ]);
    const driven = [{ ...on, supply: snapshot.pullup, loadOhms: load.value, forward, transferPct: nominalCtr, baseOhms: shunt, leakage: 1 }];
    const dark = [off];
    for (const supply of new Set(pullupRange)) for (const loadOhms of resistorRange(load)) {
      for (const baseOhms of shunt ? resistorRange(base) : [0]) for (const leakage of [0, 1]) {
        dark.push(outputPoint(device, supply, loadOhms, 0, 0, baseOhms, nonInverting, leakage));
        for (const [current, transferPct] of drivenInputs) {
          const point = outputPoint(device, supply, loadOhms, current, transferPct, baseOhms, nonInverting, leakage);
          driven.push({ ...point, supply, loadOhms, forward: current, transferPct, baseOhms, leakage });
        }
      }
    }
    const lowOutput = driven.reduce((low, point) => point.collector < low.collector ? point : low);
    const highOutput = driven.reduce((high, point) => point.collector > high.collector ? point : high);
    const highDrivenVce = driven.reduce((high, point) => point.vce > high.vce ? point : high);
    return { forward, vf, nominalCtr, on, off, openBase, shunt, nonInverting, diode, driveRange, pullupRange, forwardRange,
      driven, highOutput, highDrivenVce,
      collectorRange: [lowOutput.collector, highOutput.collector], onRange: extrema(driven.map(point => point.voltage)),
      vceRange: [Math.min(...driven.map(point => point.vce)), highDrivenVce.vce],
      offRange: extrema(dark.map(point => point.voltage)) };
  }

  const get = id => document.getElementById(id);
  const schematic = get("schematic"), viewport = schematic.parentElement;
  const modes = Array.from(document.querySelectorAll(".mode-choice[data-topology]"));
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
  const formatRange = (bounds, unit) => bounds?.every(Number.isFinite)
    ? `${format(bounds[0], unit)} to ${format(bounds[1], unit)}` : "—";
  const percent = value => Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
  const scales = { "mV": 1e-3, "V": 1, "Ω": 1, "kΩ": 1000, "MΩ": 1000000 };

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
    return { row, input, select, update, readInput };
  }

  const toleranceDialog = get("customTolerance"), toleranceInput = get("customToleranceInput");
  let toleranceTarget;
  function supplyCard(name, caption, role) {
    const field = card();
    field.body.classList.add("supply-card");
    const label = put(field.body, "label", "component-header", name);
    label.htmlFor = role;
    const q = quantity(field.body, role, caption, ["mV", "V"], () => state[role], value => { state[role] = value; });
    const tolerance = put(field.body, "select", "supply-tolerance"), toleranceKey = `${role}Tolerance`;
    tolerance.id = toleranceKey;
    tolerance.setAttribute("aria-label", `${caption} tolerance (%)`);
    function update() {
      q.update();
      const value = state[toleranceKey];
      const choices = [...new Set([...supplyToleranceChoices, value])].sort((a, b) => a - b);
      tolerance.replaceChildren(...choices.map(entry => new Option(`±${entry}%`, entry)), new Option("Custom…", "custom"));
      tolerance.value = value;
    }
    tolerance.addEventListener("change", () => {
      if (tolerance.value === "custom") {
        tolerance.value = state[toleranceKey];
        toleranceTarget = { key: toleranceKey, select: tolerance };
        toleranceInput.value = state[toleranceKey];
        toleranceInput.setCustomValidity("");
        toleranceDialog.showModal();
        toleranceInput.select();
      } else {
        state[toleranceKey] = Number(tolerance.value);
        refresh();
      }
    });
    return { ...field, name, update };
  }

  const driverCard = supplyCard("VDRIVER", "Driver voltage", "drive");
  const pullupCard = supplyCard("VPULLUP", "Pull-up voltage", "pullup");
  toleranceInput.addEventListener("input", () => toleranceInput.setCustomValidity(""));
  get("cancelTolerance").addEventListener("click", () => toleranceDialog.close());
  toleranceDialog.addEventListener("close", () => {
    if (toleranceDialog.open) return;
    toleranceTarget?.select.focus({ preventScroll: true });
    toleranceTarget = undefined;
  });
  get("customToleranceForm").addEventListener("submit", event => {
    event.preventDefault();
    if (!toleranceTarget) return;
    const value = toleranceInput.valueAsNumber;
    if (!validSupplyTolerance(value)) {
      toleranceInput.setCustomValidity("Enter a tolerance from 0% up to, but below, 100%.");
      toleranceInput.reportValidity();
      return;
    }
    state[toleranceTarget.key] = value;
    refresh();
    toleranceDialog.close();
  });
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
    tolerance.addEventListener("change", () => {
      updateResistor(index, { tolerance: Number(tolerance.value) });
      refresh();
      if (suggestionFor === index) showSuggestions(index);
    });
    footprint.addEventListener("change", () => {
      updateResistor(index, { footprint: footprint.value });
      refresh();
      if (suggestionFor === index) showSuggestions(index);
    });
    const ratingButton = put(field.body, "button", "part-stress");
    ratingButton.type = "button";
    ratingButton.setAttribute("aria-label", `${id} Pstress and Vstress ratings and design limits`);
    ratingButton.setAttribute("aria-haspopup", "dialog");
    ratingButton.setAttribute("aria-controls", "resistorRatings");
    ratingButton.addEventListener("click", event => openRatings(index, event.target.closest("[data-stress-metric]")?.dataset.stressMetric));
    const stats = stressMetrics.map(([key, label]) => {
      const cell = put(ratingButton, "span", "stress-cell");
      cell.dataset.stressMetric = key;
      put(cell, "span", "stress-label", label);
      return put(cell, "span", "stress-value", "—");
    });
    return { ...field, id, q, tolerance, footprint, stats, failure, ratingButton };
  });
  const deviceCard = card(), partLabel = put(deviceCard.body, "label", "device-field");
  const partHeading = put(partLabel, "span", "component-header", "U1 ");
  put(partHeading, "span", "component-role", "Device");
  const partSelect = put(partLabel, "select");
  partSelect.id = "optocouplerPart";
  const baseLabel = put(deviceCard.body, "label", "base-field"), baseControl = put(baseLabel, "input");
  baseControl.type = "checkbox";
  baseControl.id = "baseShunt";
  baseLabel.append("Connect base-emitter shunt");
  partSelect.addEventListener("change", () => { state.device = partSelect.value; refresh(); });
  baseControl.addEventListener("change", () => { state.baseConnected = baseControl.checked; refresh(); });
  modes.forEach(button => button.addEventListener("click", () => {
    if (activeDevice() && state.topology !== button.dataset.topology) {
      state.topology = button.dataset.topology;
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

  function resistorCatalogOptions(footprint) {
    const catalogFamily = family(), pkg = catalogFamily?.packages.find(entry => entry.case === footprint);
    if (!pkg) return null;
    const { defaults } = catalogFamily;
    const tcrCode = pkg.limits.some(limit => limit.tcrCodes.includes(defaults.tcrCode))
      ? defaults.tcrCode : pkg.limits[0]?.tcrCodes[0];
    const packaging = catalogFamily.packaging.filter(entry =>
      pkg.packagingCodes.includes(entry.code) && (!entry.tcrCodes || entry.tcrCodes.includes(tcrCode)));
    const packing = packaging.find(entry => entry.code === defaults.packaging) ?? packaging[0];
    return packing && tcrCode ? { package: pkg.code, tcrCode, packaging: packing.code } : null;
  }

  function exactResistorPart(part, footprint = part.footprint) {
    const options = resistorCatalogOptions(footprint);
    if (!options) return null;
    try {
      return ResistorParts.evaluate(resistorCatalog, tnpwId, { ...options, resistanceOhms: part.value, tolerancePct: part.tolerance });
    } catch (_) { return null; }
  }

  function partRating(index) {
    const part = state.resistors[index], catalogFamily = family();
    if (part.mpn && catalogFamily) {
      try {
        const decoded = ResistorParts.decode(resistorCatalog, tnpwId, part.mpn);
        if (decoded.case === part.footprint && decoded.resistanceOhms === part.value && decoded.tolerancePct === part.tolerance) {
          return { power: decoded.powerW, voltage: decoded.workingVoltageV, mpn: decoded.mpn, tcrPpm: decoded.tcrPpm };
        }
      } catch (_) { /* Older saved ordering codes fall back to the package rating. */ }
    }
    const pkg = catalogFamily?.packages.find(entry => entry.case === part.footprint);
    return { power: pkg?.powerW[catalogFamily.defaults.mode], voltage: pkg?.workingVoltageV };
  }

  let suggestionFor = null, ratingIndex;
  const suggestionPools = new Map();
  const suggestionPanel = get("resistorOptions"), suggestionList = get("resistorSuggestions");

  function hideSuggestions() {
    suggestionPanel.hidden = true;
    suggestionFor = null;
  }

  function nearestResistorParts(part, value) {
    const options = resistorCatalogOptions(part.footprint);
    if (!options || !positive(value)) return [];
    const tolerances = family().toleranceCodes.map(entry => entry.pct)
      .filter(tolerance => tolerance <= part.tolerance).sort((a, b) => b - a);
    const poolKey = `${options.package}/${tolerances.join(",")}`;
    if (!suggestionPools.has(poolKey)) {
      const distinct = new Map();
      for (const tolerancePct of tolerances) {
        const matches = ResistorParts.enumerate(resistorCatalog, tnpwId, { ...options, tolerancePct, minOhms: 1e-6, maxOhms: 1e12 });
        for (const match of matches) {
          if (!distinct.has(match.resistanceOhms)) distinct.set(match.resistanceOhms, match);
        }
      }
      suggestionPools.set(poolKey, [...distinct.values()]);
    }
    return [...suggestionPools.get(poolKey)].sort((a, b) =>
      Math.abs(a.resistanceOhms - value) - Math.abs(b.resistanceOhms - value) || a.resistanceOhms - b.resistanceOhms).slice(0, 6);
  }

  function showSuggestions(index) {
    const field = resistorCards[index], part = state.resistors[index];
    const value = field.q.readInput();
    suggestionFor = index;
    suggestionList.replaceChildren();
    const choices = nearestResistorParts(part, value);
    if (!choices.length) { hideSuggestions(); return; }
    for (const choice of choices) {
      const button = put(suggestionList, "button");
      button.type = "button";
      button.setAttribute("role", "option");
      button.title = choice.mpn;
      put(button, "span", "", format(choice.resistanceOhms, "Ω"));
      const difference = (choice.resistanceOhms / value - 1) * 100;
      put(button, "small", "", Math.abs(difference) < 1e-9 ? "exact"
        : Math.abs(difference) < 1000 ? `${difference > 0 ? "+" : "−"}${Number(Math.abs(difference).toFixed(2))}%` : "");
      button.addEventListener("pointerdown", event => event.preventDefault());
      button.addEventListener("click", () => {
        drafts.delete(field.q.input);
        updateResistor(index, { value: choice.resistanceOhms, tolerance: choice.tolerancePct }, choice);
        refresh();
        field.q.input.focus({ preventScroll: true });
        hideSuggestions();
      });
    }
    const target = field.q.row.getBoundingClientRect(), frame = viewport.getBoundingClientRect();
    const compact = schematic.hasAttribute("data-compact");
    const width = compact ? frame.width - 24 : Math.min(Math.max(180, target.width), frame.width - 16);
    const left = compact ? 12 : Math.min(target.left - frame.left, frame.width - width - 8);
    suggestionPanel.style.width = `${width}px`;
    suggestionPanel.style.left = `${left}px`;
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

  const ratingsDialog = get("resistorRatings");
  const powerLimit = get("resistorPowerLimit"), voltageLimit = get("resistorVoltageLimit");
  function ratingRow(table, heading, power, voltage) {
    const row = table.insertRow();
    put(row, "th", "", heading).scope = "row";
    row.insertCell().textContent = power;
    row.insertCell().textContent = voltage;
    return row;
  }

  function updateRatingLimits() {
    const { power, voltage } = partRating(ratingIndex), table = get("resistorRatingLimits");
    table.replaceChildren();
    ratingRow(table, "Power", format(power, "W"), format(power * Number(powerLimit.value) / 100, "W"));
    ratingRow(table, "Working voltage", format(voltage, "V"), format(voltage * Number(voltageLimit.value) / 100, "V"));
  }

  function openRatings(index, metric = "p") {
    hideSuggestions();
    ratingIndex = index;
    const field = resistorCards[index], rating = partRating(index);
    const { footprint } = state.resistors[index], catalogFamily = family();
    get("resistorRatingsTitle").textContent = `${field.id} ${footprint} ratings`;
    get("resistorRatingsPart").textContent = rating.mpn ?? (catalogFamily ? `TNPW ${footprint} package reference at 70 °C` : "Package ratings unavailable");
    powerLimit.value = state.powerLimit;
    voltageLimit.value = state.voltageLimit;
    updateRatingLimits();
    const reference = get("resistorRatingReference"), rows = get("resistorReferenceRows"), link = get("resistorRatingSource");
    reference.open = false;
    reference.hidden = !catalogFamily;
    rows.replaceChildren();
    for (const pkg of catalogFamily?.packages ?? []) {
      const row = ratingRow(rows, pkg.case, format(pkg.powerW[catalogFamily.defaults.mode], "W"), format(pkg.workingVoltageV, "V"));
      if (pkg.case === footprint) row.setAttribute("aria-current", "true");
    }
    const source = catalogFamily?.sources.find(entry => entry.category === "datasheet");
    link.hidden = !source;
    if (source) link.href = source.url;
    ratingsDialog.showModal();
    (metric === "v" ? voltageLimit : powerLimit).focus();
  }
  for (const select of [powerLimit, voltageLimit]) {
    options(select, ratingPercentages, ratingPercentages.map(value => `${value}% of rating`));
    select.addEventListener("change", updateRatingLimits);
  }
  get("resistorRatingsCancel").addEventListener("click", () => ratingsDialog.close());
  ratingsDialog.addEventListener("close", () => {
    if (ratingsDialog.open) return;
    resistorCards[ratingIndex]?.ratingButton.focus({ preventScroll: true });
    ratingIndex = undefined;
  });
  get("resistorRatingsForm").addEventListener("submit", event => {
    event.preventDefault();
    state.powerLimit = Number(powerLimit.value);
    state.voltageLimit = Number(voltageLimit.value);
    refresh();
    ratingsDialog.close();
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

  const supplyHeadDepth = narrow => narrow ? 10 : 14;

  function supplyNet(host, tipX, tipY, endX, endY, name, narrow) {
    const dx = Math.sign(endX - tipX), dy = Math.sign(endY - tipY);
    const depth = supplyHeadDepth(narrow), halfWidth = narrow ? 8 : 10;
    const baseX = tipX + dx * depth, baseY = tipY + dy * depth;
    const leadX = baseX + dx * lead, leadY = baseY + dy * lead;
    const wingX = dy * halfWidth, wingY = dx * halfWidth;
    const port = svg(host, "g", { "data-net-arrow": name, "stroke-width": narrow ? 2.5 : 3 });
    const symbol = svg(port, "g", { "data-supply-symbol": "", stroke: known, fill: "none" });
    svg(symbol, "line", { x1: baseX, y1: baseY, x2: tipX, y2: tipY });
    svg(symbol, "path", { d: `M${baseX - wingX} ${baseY - wingY}L${tipX} ${tipY}L${baseX + wingX} ${baseY + wingY}` });
    svg(symbol, "line", { x1: baseX, y1: baseY, x2: leadX, y2: leadY, "data-symbol-lead": "supply" });
    wire(port, leadX, leadY, endX, endY);
    label(port, tipX, tipY - (narrow ? 14 : 18), name, narrow ? 15 : 20, net, {
      "text-anchor": dy ? "middle" : dx < 0 ? "end" : "start",
      "font-family": "Consolas, 'Courier New', monospace", "data-net-label": name
    });
  }

  function ground(host, x, y, name, narrow) {
    wire(host, x, y, x, y + 15);
    [13, 8, 3].forEach((half, index) => wire(host, x - half, y + 15 + index * 5, x + half, y + 15 + index * 5));
    label(host, x, y + 42, name, narrow ? 11 : 14, net, { "text-anchor": "middle" });
  }

  function arrow(host, x1, y1, x2, y2, color) {
    wire(host, x1, y1, x2, y2, color);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    svg(host, "path", { d: "M-12 -6 L0 0 L-12 6 Z", fill: color, stroke: "none",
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

  function circuitLayout(width, narrow, hasBase, { shunt, nonInverting }) {
    const drawingWidth = Math.min(width, 920), margin = 12 + (width - drawingWidth) / 2;
    const top = 140, supplyHeight = narrow ? 148 : 124, symbolReach = lead + resistorHalfLength(narrow);
    const supplyReach = lead + supplyHeadDepth(narrow);
    const driverWidth = narrow ? Math.min(186, Math.max(106, width * .28)) : Math.min(232, Math.max(150, drawingWidth - 660));
    const narrowSeriesWidth = Math.min(252, width - driverWidth - 2 * margin - 8);
    const railGap = narrow ? 34 : 44, driverCardGap = 10;
    const pinSpacing = narrow ? Math.min(136, Math.max(64, width * .25)) : 136;
    // Leave room for both symbols and 6 px of net at each end of the resistor.
    const driverRun = supplyReach + 2 * symbolReach + 12;
    const railWidth = Math.min(252, drawingWidth * .28, width - 2 * margin - railGap - pinSpacing - driverWidth - driverCardGap - driverRun);
    const a = narrow ? Math.max(24, margin + narrowSeriesWidth / 2 - symbolReach) : width - margin - railWidth - railGap - pinSpacing;
    const c = a + pinSpacing;
    const deviceWidth = narrow ? Math.min(420, width - 2 * margin) : Math.min(276, a - margin - 38);
    const deviceHeight = hasBase ? 142 : 94;
    const driverX = narrow ? width - margin - driverWidth : margin;
    const driverStart = narrow ? width - margin - 9 : driverX + driverWidth + driverCardGap;
    const seriesX = narrow ? a + symbolReach : (a + driverStart + supplyReach) / 2;
    const seriesWidth = narrow ? narrowSeriesWidth : Math.min(252, 2 * (seriesX - driverX - driverWidth - 8));
    const seriesCard = resistorCardLayout(seriesWidth, narrow);
    const seriesTop = narrow ? top + deviceHeight + 12 : top;
    const driverLabelSpace = narrow ? 34 : 38;
    const driverY = seriesTop + seriesCard.height + driverLabelSpace;
    const driverEnd = narrow ? seriesX + symbolReach : seriesX - symbolReach;
    const right = c + railGap, rightWidth = Math.min(252, width - margin - right);
    const pullupTop = narrow ? driverY + 43 : top;
    const pullupStart = pullupTop + (supplyHeight - supplyReach) / 2;
    const railCard = resistorCardLayout(rightWidth, narrow);
    const upper = nonInverting
      ? Math.max(driverY + 34, pullupTop + supplyHeight + 24)
      : pullupTop + supplyHeight + 8 + railCard.height + (narrow ? 46 : 42);
    const lower = upper + 102, baseTop = lower + 30;
    const r3Y = baseTop + railCard.height / 2;
    const outputY = nonInverting ? (shunt ? baseTop + railCard.height + 24 : lower + 31) : upper - 18;
    const loadTop = nonInverting ? outputY + 30 : pullupTop + supplyHeight + 8;
    const r2Y = loadTop + railCard.height / 2;
    const groundY = nonInverting ? Math.max(r2Y + symbolReach + 20, loadTop + railCard.height)
      : shunt ? r3Y + symbolReach + 20 : lower + 55;
    const inputGroundY = nonInverting ? lower + 55 : groundY;
    const deviceTop = nonInverting ? Math.max(upper - 10, driverY + supplyHeight / 2 + 12) : upper - 10;
    const bottom = Math.max(groundY + 48, shunt ? baseTop + railCard.height : 0);
    return {
      a, c, driverStart, driverEnd, driverY, seriesX, pullupStart, r2Y, r3Y, upper, lower, outputY, groundY, inputGroundY, bottom,
      deviceBox: { x: narrow ? (width - deviceWidth) / 2 : a - 38 - deviceWidth,
        y: narrow ? top : deviceTop, width: deviceWidth, height: deviceHeight },
      driverBox: { x: driverX, y: narrow ? driverY - driverLabelSpace - supplyHeight : driverY - supplyHeight / 2, width: driverWidth, height: supplyHeight },
      seriesBox: { x: seriesX - seriesWidth / 2, y: seriesTop, width: seriesWidth, ...seriesCard },
      pullupBox: { x: right, y: pullupTop, width: Math.min(232, rightWidth), height: supplyHeight },
      loadBox: { x: right, y: loadTop, width: rightWidth, ...railCard },
      baseBox: { x: right, y: baseTop, width: rightWidth, ...railCard }
    };
  }

  function drawCircuit(device, layout, narrow, stresses) {
    const { nonInverting, shunt } = result;
    const circuit = svg(artwork, "g", { "stroke-width": narrow ? 2 : 3, "stroke-linecap": "round", "stroke-linejoin": "round",
      "data-output-topology": state.topology });
    const { a, c, driverStart, driverEnd, driverY, seriesX, pullupStart, r2Y, r3Y, upper, lower, outputY, groundY, inputGroundY } = layout;
    const middle = (a + c) / 2, b = c - 24, y = upper + 51;
    const reach = lead + resistorHalfLength(narrow);
    supplyNet(circuit, driverStart, driverY, driverEnd, driverY, driverCard.name, narrow);
    resistor(circuit, seriesX, driverY, "R1", narrow, stresses[0].failed, true);
    if (!narrow) wire(circuit, seriesX + reach, driverY, a, driverY);
    wire(circuit, a, driverY, a, upper - optocouplerLead);
    supplyNet(circuit, c, pullupStart, c, nonInverting ? upper - optocouplerLead : r2Y - reach, pullupCard.name, narrow);
    resistor(circuit, c, r2Y, "R2", narrow, stresses[1].failed);
    const outputNet = { stroke: calculated, "stroke-width": narrow ? 2.5 : 3, "data-wire-net": "VOUT" };
    svg(circuit, "line", { x1: c, y1: nonInverting ? lower + optocouplerLead : r2Y + reach,
      x2: c, y2: nonInverting ? r2Y - reach : upper - optocouplerLead, ...outputNet });
    const coupler = svg(circuit, "g", { "data-optocoupler": device.id, role: "img", "aria-label": `${device.name} optocoupler` });
    svg(coupler, "rect", { x: a - 22, y: upper, width: c - a + 44, height: lower - upper,
      rx: 12, fill: "#142535", stroke: "#638ba5", "stroke-width": 1.5 });
    svg(coupler, "line", { x1: middle, y1: upper + 25, x2: middle, y2: lower - 8,
      stroke: "#638ba5", "stroke-width": 1, "stroke-dasharray": "3 5" });
    const captionBeside = c - a < 100;
    label(coupler, captionBeside ? c + 31 : middle, upper + 16, `U1 · ${device.name}`, narrow ? 13 : 16, "#eaf6ff",
      { "text-anchor": captionBeside ? "start" : "middle" });
    wire(coupler, a, upper - optocouplerLead, a, y - 10, known);
    svg(coupler, "path", { d: `M${a - 10} ${y - 10}h20l-10 20z`, fill: "#13202c", stroke: known });
    wire(coupler, a - 10, y + 10, a + 10, y + 10, known);
    wire(coupler, a, y + 10, a, lower + optocouplerLead, known);
    wire(coupler, b, y - 16, b, y + 16, known);
    wire(coupler, c, upper - optocouplerLead, c, y - 22, known);
    wire(coupler, c, y - 22, b, y - 9, known);
    arrow(coupler, b, y + 8, c, y + 22, known);
    wire(coupler, c, y + 22, c, lower + optocouplerLead, known);
    const light = svg(coupler, "g", { "data-led-emission": "", fill: "none", stroke: known, "stroke-width": 1.7 });
    for (const offset of [-7, 3]) {
      const tipX = a + 27, tipY = y + offset + 13;
      wire(light, a + 14, y + offset, tipX, tipY, known);
      svg(light, "path", { d: `M${tipX - 6} ${tipY}h6v-6` });
    }
    wire(circuit, a, lower + optocouplerLead, a, inputGroundY);
    wire(circuit, c, nonInverting ? r2Y + reach : lower + optocouplerLead, c, groundY);
    const terminal = c + (narrow ? 45 : 60), terminalRadius = narrow ? 4 : 6, junctionRadius = narrow ? 4 : 5;
    svg(circuit, "line", { x1: c, y1: outputY, x2: terminal - terminalRadius, y2: outputY, ...outputNet,
      "stroke-width": narrow ? 2.5 : 4, "data-output-net": "VOUT" });
    svg(circuit, "circle", { cx: c, cy: outputY, r: junctionRadius, fill: calculated,
      "data-wire-junction": "", "data-wire-net": "VOUT" });
    svg(circuit, "circle", { cx: terminal, cy: outputY, r: terminalRadius, fill: "#101823", ...outputNet,
      "data-output-terminal": "VOUT" });
    label(circuit, terminal + (narrow ? 0 : 16), outputY + (narrow ? -12 : 6), "VOUT", narrow ? 14 : 20, calculated, {
      "text-anchor": narrow ? "end" : "start", "font-family": "Consolas, 'Courier New', monospace", "data-net-label": "VOUT"
    });
    if (device.pins.base) {
      const baseX = middle + 9, baseY = lower + 19;
      const base = svg(circuit, "g", { "data-base-pin": device.pins.base });
      wire(coupler, b, y, baseX, y, known);
      wire(coupler, baseX, y, baseX, lower + optocouplerLead, known);
      wire(base, baseX, lower + optocouplerLead, baseX, baseY);
      if (shunt) {
        const returnY = nonInverting ? r3Y + reach + 12 : groundY;
        wire(base, baseX, baseY, baseX, r3Y - reach);
        resistor(base, baseX, r3Y, "R3", narrow, stresses[2].failed);
        const returnNet = nonInverting ? outputNet : { stroke: net };
        svg(base, "line", { x1: baseX, y1: r3Y + reach, x2: baseX, y2: returnY, ...returnNet });
        svg(base, "line", { x1: baseX, y1: returnY, x2: c, y2: returnY, ...returnNet });
        if (nonInverting) {
          svg(base, "circle", { cx: c, cy: returnY, r: junctionRadius, fill: calculated,
            "data-wire-junction": "", "data-wire-net": "VOUT" });
        } else svg(base, "circle", { cx: c, cy: returnY, r: 3.5, fill: net });
      } else svg(base, "circle", { cx: baseX, cy: baseY, r: 4, fill: "#101823", stroke: net });
    }
    ground(circuit, a, inputGroundY, "IN GND", narrow);
    ground(circuit, c, groundY, "OUT GND", narrow);
  }

  function exportCard(name, value, { x, y, width, height }) {
    const group = svg(artwork, "g", { "data-export-card": "" });
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535", stroke: "#2b475b" });
    fit(label(group, x + 8, y + 24, name, 16, known), width - 16);
    svg(group, "rect", { x: x + 8, y: y + 33, width: width - 16, height: 44, rx: 8, fill: "#1e3547", stroke: "#6a8ca5" });
    fit(label(group, x + 14, y + 61, value, 16, known), width - 28);
  }

  function exportSupplyCard(name, value, tolerance, { x, y, width, height }, narrow) {
    const group = svg(artwork, "g", { "data-export-card": "", "data-supply-card": name });
    const inset = narrow ? 8 : 12, controlHeight = narrow ? 44 : 34;
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535", stroke: "#39586f" });
    label(group, x + 12, y + 28, name, 17, known, { "font-weight": 700 });
    for (const [top, content, color, size] of [[narrow ? 44 : 40, format(value, "V"), known, 24],
      [narrow ? 96 : 82, `±${tolerance}%`, "#c6d7e5", 20]]) {
      svg(group, "rect", { x: x + inset, y: y + top, width: width - 2 * inset, height: controlHeight, rx: 6,
        fill: "#1e3547", stroke: "#6a8ca5" });
      fit(label(group, x + inset + 8, y + top + controlHeight / 2, content, narrow ? 16 : size, color,
        { "dominant-baseline": "central" }), width - 2 * inset - 16);
    }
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
    const layout = circuitLayout(width, narrow, Boolean(device.pins.base), result);
    const { deviceBox, driverBox, seriesBox, pullupBox, loadBox, baseBox } = layout;
    const tilesTop = layout.bottom + 8;
    const tileColumns = width < 460 ? 1 : 2;
    const tileWidth = (width - 2 * margin - (tileColumns - 1) * gap) / tileColumns;
    const tileStep = 92 + gap, outputHeight = 134;
    const footer = tilesTop + (4 / tileColumns - 1) * tileStep + outputHeight + 12, height = footer + 42;
    const focusedTitle = document.activeElement?.id === "schematicTitle";
    artwork.replaceChildren();
    schematic.setAttribute("viewBox", `0 0 ${width} ${height}`);
    schematic.setAttribute("width", width);
    schematic.setAttribute("height", height);
    schematic.toggleAttribute("data-compact", narrow);
    schematic.setAttribute("aria-label", `${title()} · ${topologyLabels[state.topology]} · ${device.name} · output ${format(result.on.voltage, "V")}`);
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
    exportCard(`U1 · ${device.name}`, device.partNumber, deviceBox);
    place(driverCard, driverBox);
    place(pullupCard, pullupBox);
    exportSupplyCard(driverCard.name, state.drive, state.driveTolerance, driverBox, narrow);
    exportSupplyCard(pullupCard.name, state.pullup, state.pullupTolerance, pullupBox, narrow);
    const resistorBoxes = [seriesBox, loadBox, baseBox];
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
      ["drive", driverCard.name, "#75d5ff", "#12354b", [{ key: "drive", value: state.drive, bounds: result.driveRange, unit: "V" }]],
      ["forward", "LED current", "#ffd083", "#44331c", [{ key: "forward", value: result.forward, bounds: result.forwardRange, unit: "A" }]],
      ["collector", "Collector current", "#81e6b8", "#143d35", [{ key: "collector", value: result.on.collector, bounds: result.collectorRange, unit: "A" }]],
      ["output", "VOUT", "#d0acff", "#2c2348", [
        { key: "on", name: "Driven", value: result.on.voltage, bounds: result.onRange, unit: "V" },
        { key: "off", name: "Dark", value: result.off.voltage, bounds: result.offRange, unit: "V" }]]
    ];
    tiles.forEach(([key, caption, accent, fill, readings], index) => {
      const column = index % tileColumns, row = Math.floor(index / tileColumns);
      const x = margin + column * (tileWidth + gap), y = tilesTop + row * tileStep;
      const height = row === 4 / tileColumns - 1 ? outputHeight : tileStep - gap;
      const paired = readings.length > 1, start = x + 12, end = x + tileWidth - 12;
      const tile = svg(artwork, "g", { "data-operating-point": key });
      svg(tile, "rect", { x, y, width: tileWidth, height, rx: 8, fill });
      svg(tile, "rect", { x, y: y + 8, width: 4, height: height - 16, rx: 2, fill: accent });
      label(tile, start, y + 21, caption, 16, accent);
      readings.forEach(({ key, name, value, bounds, unit }, index) => {
        const valueY = y + (paired ? 48 + index * 53 : height / 2 + 8);
        if (name) label(tile, start, valueY, name, 15, accent);
        fit(label(tile, end, valueY, format(value, unit), paired ? 22 : narrow ? 25 : 30, accent,
          { "text-anchor": "end", "font-weight": 700, "data-operating-value": key }), end - start - (name ? 70 : 0));
        const boundsY = valueY + (paired ? 20 : 24);
        fit(label(tile, end, boundsY, formatRange(bounds, unit), 14, accent,
          { "text-anchor": "end", "data-operating-range": key }), end - start);
      });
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
    const voltages = [result.forward * state.resistors[0].value, result.on.collector * state.resistors[1].value, result.on.vbe];
    return activeResistors().map((part, index) => {
      const rating = partRating(index), voltage = voltages[index], power = voltage ** 2 / part.value;
      const powerLimit = rating.power * state.powerLimit / 100, voltageLimit = rating.voltage * state.voltageLimit / 100;
      const p = 100 * power / powerLimit, v = 100 * voltage / voltageLimit;
      const catalogPart = rating.mpn ? rating : exactResistorPart(part);
      return { voltage, power, powerLimit, voltageLimit, p, v, rating, catalogPart, failed: above(p, 100) || above(v, 100) };
    });
  }

  function operatingRows(device) {
    const { led, ctr, temperatureC, transistor: { saturationTest } } = device;
    const rows = [
      ["Output topology", topologyLabels[state.topology]],
      [driverCard.name, `${format(state.drive, "V")} (±${state.driveTolerance}%)`],
      [`${driverCard.name} range`, formatRange(result.driveRange, "V")],
      [pullupCard.name, `${format(state.pullup, "V")} (±${state.pullupTolerance}%)`],
      [`${pullupCard.name} range`, formatRange(result.pullupRange, "V")],
      ["LED forward current", format(result.forward, "A")],
      ["LED forward current range", formatRange(result.forwardRange, "A")],
      ["LED forward voltage", format(result.vf, "V")],
      [`LED Vf model anchors at ${led.referenceMa} mA`, formatRange([led.minV, led.maxV], "V")],
      ["Nominal active-region current transfer ratio at operating LED current", percent(result.nominalCtr)],
      ["Nominal current transfer ratio at datasheet conditions", `${ctr.estimatePct}%`],
      ["Datasheet current transfer ratio range", `${ctr.minPct}% to ${ctr.maxPct}% at ${ctr.referenceMa} mA LED current, ${ctr.referenceV} V collector-emitter, ${temperatureC} °C`],
      ["Collector current", format(result.on.collector, "A")],
      ["Collector current range", formatRange(result.collectorRange, "A")],
      ["Driven output", format(result.on.voltage, "V")],
      ["Driven output range", formatRange(result.onRange, "V")],
      ["Dark output", format(result.off.voltage, "V")],
      ["Dark output range", formatRange(result.offRange, "V")],
      ["Driven collector-emitter voltage", format(result.on.vce, "V")],
      ["Driven collector-emitter voltage range", formatRange(result.vceRange, "V")],
      ["Phototransistor DC dissipation", format(result.on.dissipation, "W")]
    ];
    if (saturationTest) {
      const { forwardMa, collectorMa, typicalV, maxV } = saturationTest;
      const typical = typicalV === undefined ? "" : `${format(typicalV, "V")} typical, `;
      rows.push(["Datasheet saturation voltage", `${typical}${format(maxV, "V")} max at ${forwardMa} mA LED, ${collectorMa} mA collector`]);
    }
    if (result.shunt) rows.push(
      ["Driven collector-emitter voltage with R3 open", format(result.openBase.vce, "V")],
      ["Base-emitter voltage", format(result.on.vbe, "V")],
      ["Base shunt current", format(result.on.shuntCurrent, "A")],
      ["Modeled photocurrent", format(result.on.photo, "A")]);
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
    source.append(document.createElement("br"), device.led.voltageBasis, " · ", device.ctr.basis,
      document.createElement("br"), `Operating ranges are modeled at ${device.temperatureC} °C.`);
    if (device.transistor.baseDriveBasis) source.append(document.createElement("br"), device.transistor.baseDriveBasis);
    const data = activeResistors().map((part, index) => {
      const { p, v, rating, catalogPart } = stresses[index], value = format(part.value, "Ω"), tol = `±${part.tolerance}%`;
      const { mpn, tcrPpm } = catalogPart ?? {};
      return [`R${index + 1}`, "1", value, tol, `R${part.footprint}`, mpn ?? "—",
        `Resistor, ${value}, ${tol}, ${part.footprint}${Number.isFinite(tcrPpm) ? `, ${tcrPpm} ppm` : ""}`,
        percent(p), percent(v), rating.mpn ? "Applied" : mpn ? "Exact-value match" : "Unassigned"];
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

  const above = (value, limit) => value > limit * (1 + 1e-12);
  const below = (value, limit) => value < limit * (1 - 1e-12);

  function setPrompt(id, heading, message) {
    const prompt = get(id), [title, body] = prompt.children;
    prompt.hidden = !message;
    if (!message) return false;
    if (title.textContent !== heading) title.textContent = heading;
    if (body.textContent !== message) body.textContent = message;
    return true;
  }

  function currentPrompt(id, { title, nominal, extreme, limit, higher, rating, corner, advice }) {
    const outOfBounds = higher ? above : below;
    if (!outOfBounds(extreme, limit)) return setPrompt(id);
    const reading = `Nominal current is ${format(nominal, "A")}`;
    const threshold = `${format(limit, "A")} ${rating ?? "guideline"}`;
    if (outOfBounds(nominal, limit)) {
      return setPrompt(id, title, `${reading}, ${higher ? "above" : "below"} the ${threshold}. ${advice}`);
    }
    const change = higher ? "rise" : "fall";
    return setPrompt(id, `Possible ${title.toLowerCase()}`,
      `${reading} and meets the ${threshold}. At ${corner}, it could ${change} to ${format(extreme, "A")}. ${advice}`);
  }

  function driverCorner(index) {
    const series = state.resistors[0];
    const resistance = toleranceRange(series.value, series.tolerance)[1 - index];
    return `${format(result.driveRange[index], "V")} VDRIVER and ${format(resistance, "Ω")} R1 with ${index === 0 ? "high" : "low"} LED Vf`;
  }

  const outputCorner = point => `${format(point.supply, "V")} VPULLUP, ${format(point.loadOhms, "Ω")} R2, and ${format(point.forward, "A")} LED current`;

  function baseDriveIssue(device, reference) {
    if (!result.shunt) return null;
    const openByCorner = new Map();
    for (const [index, point] of result.driven.entries()) {
      if (!point.supply || below(point.forward, negligibleCurrent)) continue;
      // Both R3 tolerance extremes share the same open-base operating point.
      const { supply, loadOhms, forward, transferPct, leakage } = point;
      const key = `${supply}/${loadOhms}/${forward}/${transferPct}/${leakage}`;
      let open = index === 0 ? result.openBase : openByCorner.get(key);
      if (!open) {
        open = outputPoint(device, supply, loadOhms, forward, transferPct, 0, result.nonInverting, leakage);
        openByCorner.set(key, open);
      }
      const highVce = point.supply > reference && above(point.vce, reference);
      const losesVoltageMargin = highVce && !above(open.vce, reference);
      const crossesCurrentReference = below(point.collector, lowCurrentGuideline) && !below(open.collector, lowCurrentGuideline);
      const loss = open.collector > 0 ? (open.collector - point.collector) / open.collector : 0;
      const substantialLoss = !below(open.collector, negligibleCurrent) && !below(loss, shuntLossGuideline);
      if (losesVoltageMargin || crossesCurrentReference || substantialLoss) {
        return { point, open, nominal: index === 0, losesVoltageMargin, loss };
      }
    }
    return null;
  }

  function updateOutputDrivePrompts(device) {
    const test = device.transistor.saturationTest;
    const reference = test?.maxV;
    const issue = baseDriveIssue(device, reference);
    if (issue) {
      const { point, open, nominal, losesVoltageMargin, loss } = issue;
      const when = nominal ? "At nominal settings" : `At ${outputCorner(point)}`;
      let effect = `reduces output current from ${format(open.collector, "A")} to ${format(point.collector, "A")}`;
      if (result.nonInverting) effect = `lowers driven VOUT from ${format(open.voltage, "V")} to ${format(point.voltage, "V")}`;
      else if (losesVoltageMargin) effect = `raises VCE from ${format(open.vce, "V")} to ${format(point.vce, "V")}`;
      const reduction = !below(loss, shuntLossGuideline) ? ` (${percent(loss * 100)} less output current)` : "";
      setPrompt("baseDrivePrompt", nominal ? "Base shunt limits drive" : "Possible base shunt loading",
        `${when}, R3 (${format(point.baseOhms, "Ω")}) draws ${format(point.shuntCurrent, "A")} and ${effect}${reduction}. Try a larger R3 or leave it open.`);
    } else setPrompt("baseDrivePrompt");

    const worst = result.highDrivenVce;
    const nominalHigh = above(result.on.vce, reference);
    const shuntExplainsHighVce = issue?.losesVoltageMargin && (issue.nominal || !nominalHigh);
    if (shuntExplainsHighVce || below(result.forward, negligibleCurrent) || !above(worst.vce, reference)) {
      setPrompt("outputDrivePrompt");
      return;
    }
    const when = nominalHigh ? "At nominal settings" : `At ${outputCorner(worst)}`;
    const reading = format(nominalHigh ? result.on.vce : worst.vce, "V");
    const rail = result.nonInverting ? "the pull-up rail" : "output ground";
    setPrompt("outputDrivePrompt", nominalHigh ? "Limited output drive" : "Possible limited output drive",
      `${when}, driven VOUT ${nominalHigh ? "is" : "could be"} ${reading} from ${rail}. Compare with the required logic level. The datasheet test limit is ${format(reference, "V")} at ${test.forwardMa} mA LED and ${test.collectorMa} mA collector.`);
  }

  function updateOutputLoadPrompts(device) {
    const load = state.resistors[1].value;
    setPrompt("outputRiseTimePrompt", "Slow output rise possible", !result.nonInverting && above(load, pullupResistanceGuideline)
      ? `R2 is ${format(load, "Ω")}, above the ${format(pullupResistanceGuideline, "Ω")} guideline. A larger pull-up takes longer to charge the output capacitance. Consider a smaller R2 if the rising edge is too slow.` : "");

    const worstDark = result.offRange[1];
    if (!result.nonInverting || below(worstDark, darkOutputTarget)) {
      setPrompt("darkOutputPrompt");
      return;
    }
    const nominalDark = result.off.voltage;
    const nominalHigh = !below(nominalDark, darkOutputTarget);
    const corner = nominalHigh ? "" : ` and can reach ${format(worstDark, "V")} with VPULLUP and resistor tolerances`;
    setPrompt("darkOutputPrompt", nominalHigh ? "High dark output voltage" : "Possible high dark output voltage",
      `With the LED off, modeled VOUT is ${format(nominalDark, "V")} at nominal settings${corner}. The ${device.temperatureC} °C model uses the ${device.name} datasheet leakage limit. Use a smaller R2 to keep dark VOUT below ${format(darkOutputTarget, "V")}.`);
  }

  function updateRatingsPrompt({ limits }, stresses, pullupTooHigh) {
    const inputPower = result.forward * result.vf, outputPower = result.on.dissipation;
    const inputLimit = limits.inputMw / 1000, outputLimit = limits.outputMw / 1000, totalLimit = limits.totalMw / 1000;
    const outputOver = above(outputPower, outputLimit), totalOver = above(inputPower + outputPower, totalLimit);
    const railFirst = pullupTooHigh && (outputOver || totalOver || stresses[1].failed);
    const details = [];
    if (railFirst) details.push("Lower VPULLUP first, then recheck the output stress below.");
    if (above(inputPower, inputLimit)) {
      details.push(`U1 LED dissipation is ${format(inputPower, "W")} against a ${format(inputLimit, "W")} rating. Increase R1 or lower VDRIVER.`);
    }
    if (outputOver) {
      const advice = railFirst ? "If this stays high, choose an optocoupler with a higher output power rating."
        : "Lower VPULLUP or choose an optocoupler with a higher output power rating.";
      details.push(`U1's output transistor dissipates ${format(outputPower, "W")} against a ${format(outputLimit, "W")} rating. ${advice}`);
    }
    if (totalOver) {
      const advice = railFirst ? "Recheck both sides of U1."
        : "Reduce input LED dissipation or lower VPULLUP, then recheck both sides of U1.";
      details.push(`U1's total dissipation is ${format(inputPower + outputPower, "W")} against a ${format(totalLimit, "W")} rating. ${advice}`);
    }
    for (const [index, stress] of stresses.entries()) {
      if (!stress.failed) continue;
      const powerOver = above(stress.p, 100), voltageOver = above(stress.v, 100), loads = [];
      if (powerOver) loads.push(`dissipates ${format(stress.power, "W")} (${format(stress.powerLimit, "W")} design limit)`);
      if (voltageOver) loads.push(`drops ${format(stress.voltage, "V")} (${format(stress.voltageLimit, "V")} design limit)`);
      const rating = powerOver && voltageOver ? "higher power and working-voltage ratings"
        : powerOver ? "a higher power rating" : "a higher working-voltage rating";
      const advice = index === 0 ? "Lower VDRIVER or choose" : index === 1
        ? (railFirst ? "If the stress persists, choose" : "Lower VPULLUP or choose") : "Choose";
      details.push(`R${index + 1} ${loads.join(" and ")}. ${advice} a replacement with ${rating}.`);
    }
    setPrompt("ratingsPrompt", "DC limits exceeded", details.join("\n\n"));
  }

  function catalogMismatch(part, index, packages) {
    const options = resistorCatalogOptions(part.footprint);
    const pkg = packages.find(entry => entry.case === part.footprint);
    const limits = pkg?.limits.filter(limit =>
      limit.tcrCodes.includes(options?.tcrCode) && limit.tolerancesPct.includes(part.tolerance)) ?? [];
    const low = Math.min(...limits.map(limit => limit.minOhms)), high = Math.max(...limits.map(limit => limit.maxOhms));
    const grade = `TNPW ${part.footprint} at ±${part.tolerance}%`;
    let reason = `${grade} has no exact catalog value.`;
    if (!limits.length) reason = `${grade} is unavailable in the catalog.`;
    else if (part.value < low || part.value > high) reason = `${grade} supports ${formatRange([low, high], "Ω")}.`;

    const actions = [];
    const alternate = packages.filter(entry => entry.case !== part.footprint)
      .sort((a, b) => a.case.localeCompare(b.case)).find(entry => exactResistorPart(part, entry.case));
    if (alternate) {
      const move = Number(alternate.case) > Number(part.footprint) ? "increase the footprint to" : "use footprint";
      actions.push(`${move} ${alternate.case} to keep this value`);
    }
    const [nearby] = nearestResistorParts(part, part.value);
    if (nearby?.resistanceOhms === part.value) actions.push(`change tolerance to ±${nearby.tolerancePct}%`);
    else if (nearby) {
      const change = nearby.resistanceOhms < part.value ? "decrease" : "increase";
      const tolerance = nearby.tolerancePct === part.tolerance ? "" : ` at ±${nearby.tolerancePct}%`;
      actions.push(`${change} resistance to ${format(nearby.resistanceOhms, "Ω")}${tolerance}`);
    }
    const guidance = actions.join(", or ");
    return `R${index + 1} is ${format(part.value, "Ω")} in ${part.footprint}. ${reason}${guidance ? ` ${guidance[0].toUpperCase()}${guidance.slice(1)}.` : ""}`;
  }

  function updateResistorCatalogPrompt(stresses) {
    const packages = family()?.packages;
    const details = packages ? activeResistors().flatMap((part, index) =>
      stresses[index].catalogPart ? [] : [catalogMismatch(part, index, packages)]) : [];
    setPrompt("resistorCatalogPrompt", "No exact catalog match", details.join("\n\n"));
  }

  function updateDesignPrompts(device, stresses) {
    const { limits } = device;
    currentPrompt("driverOverCurrentPrompt", {
      title: "Driver overcurrent", nominal: result.forward, limit: limits.forwardMa / 1000, extreme: result.forwardRange[1],
      higher: true, rating: `${device.name} DC rating`, corner: driverCorner(1), advice: "Check VDRIVER and consider a larger R1."
    });
    currentPrompt("driverLowCurrentPrompt", {
      title: "Low driver current", nominal: result.forward, limit: lowCurrentGuideline, extreme: result.forwardRange[0],
      corner: driverCorner(0), advice: "Check VDRIVER, R1, and the required optical drive."
    });
    const highOutput = {
      nominal: result.on.collector, extreme: result.highOutput.collector, higher: true,
      corner: outputCorner(result.highOutput), advice: "Check VPULLUP and consider a larger R2."
    };
    const outputOver = currentPrompt("outputOverCurrentPrompt", {
      ...highOutput, title: "Output overcurrent", limit: limits.collectorMa / 1000, rating: `${device.name} DC rating`
    });
    if (outputOver) setPrompt("outputHighCurrentPrompt");
    else currentPrompt("outputHighCurrentPrompt", { ...highOutput, title: "High output current", limit: highOutputGuideline });
    updateOutputLoadPrompts(device);
    setPrompt("designPrompt", "Input LED off", below(result.forward, negligibleCurrent)
      ? "Driver current is below 1 µA. Check VDRIVER and R1." : "");
    updateOutputDrivePrompts(device);

    // With the LED off, the phototransistor can see nearly the full output rail.
    const maximumPullup = result.pullupRange[1];
    if (above(maximumPullup, limits.collectorV)) {
      const nominalHigh = above(state.pullup, limits.collectorV);
      const nominal = format(state.pullup, "V"), rating = `${format(limits.collectorV, "V")} ${device.name} collector-emitter rating`;
      const message = nominalHigh ? `VPULLUP is ${nominal}, above the ${rating}.`
        : `Nominal VPULLUP is ${nominal}. At +${state.pullupTolerance}% supply tolerance it can reach ${format(maximumPullup, "V")} and exceed the ${rating}.`;
      const nominalLimit = Math.floor(100 * limits.collectorV / (1 + state.pullupTolerance / 100)) / 100;
      setPrompt("pullupOvervoltagePrompt", nominalHigh ? "VPULLUP too high" : "VPULLUP may be too high",
        `${message} Lower VPULLUP below ${format(nominalLimit, "V")} nominal at this tolerance, or choose a higher-voltage optocoupler.`);
    } else setPrompt("pullupOvervoltagePrompt");

    updateRatingsPrompt(device, stresses, above(state.pullup, limits.collectorV));
    updateResistorCatalogPrompt(stresses);
  }

  function refresh(save = true) {
    const device = activeDevice();
    if (!device) return;
    result = solve(state, device);
    if (!result.shunt) drafts.delete(resistorCards[2].q.input);
    const stresses = stressReadings(), invalid = [...drafts].some(input => input.hasAttribute("aria-invalid"));
    get("calculationStatus").hidden = !invalid;
    updateDesignPrompts(device, stresses);
    for (const button of modes) {
      button.disabled = false;
      button.setAttribute("aria-pressed", String(state.topology === button.dataset.topology));
    }
    partSelect.value = device.id;
    baseLabel.hidden = !device.pins.base;
    baseControl.checked = state.baseConnected;
    driverCard.update();
    pullupCard.update();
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
    for (const id of ["ltspiceDownload", "markdownDownload", "downloadCircuit", "schematicFrameDownload", "copyPartsList"]) get(id).disabled = invalid;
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

  function spicePhotoModel(device) {
    const { nonInverting } = result;
    const { forwardBeta } = device.transistor;
    const { lowKneeMa, highKneeMa, referenceMa, referenceV, estimatePct } = device.ctr;
    const normalized = (referenceMa / (referenceMa + lowKneeMa)) / (1 + referenceMa / highKneeMa);
    const factor = estimatePct / (100 * (forwardBeta + 1) * normalized) * (1 + photoKneeV / referenceV);
    const collector = nonInverting ? "VPULLUP" : "OUT", emitter = nonInverting ? "OUT" : "0";
    const functionLine = `.func PHOTO(ILED,VCE) {${factor}*ILED*(ILED/(ILED+${lowKneeMa / 1000}))/(1+ILED/${highKneeMa / 1000})*VCE/(VCE+${photoKneeV})}`;
    const sourceValue = `I={PHOTO(max(V(VDRIVER,ANODE)/RIN,0),max(V(C_INTERNAL,${emitter}),0))}`;
    return { collector, emitter, functionLine, sourceValue };
  }

  function spiceNetlist(device) {
    const { diode, shunt } = result;
    const { saturationA, collectorOhms, forwardBeta, reverseBeta } = device.transistor;
    const photo = spicePhotoModel(device);
    return [
      `* ${title().replace(/[^\x20-\x7e]/g, "")} | ${device.partNumber}`,
      `* ${topologyLabels[state.topology]} output`,
      "* Nominal DC estimation model; RREF provides a numerical reference for the isolated input.",
      `.param RIN=${state.resistors[0].value}`,
      photo.functionLine,
      `VDRIVER VDRIVER IN_GND DC ${state.drive}`, "R1 VDRIVER SENSE {RIN}", "VSENSE SENSE ANODE 0",
      "DLED ANODE IN_GND INPUT_LED", "RREF IN_GND 0 1e6",
      `VPULLUP VPULLUP 0 DC ${state.pullup}`,
      `R2 ${result.nonInverting ? "OUT 0" : "VPULLUP OUT"} ${state.resistors[1].value}`,
      `RC ${photo.collector} C_INTERNAL ${collectorOhms}`,
      `QPHOTO C_INTERNAL BASE ${photo.emitter} PHOTO_NPN`, `BPHOTO C_INTERNAL BASE ${photo.sourceValue}`,
      ...(device.leakageConductance ? [`RDARK C_INTERNAL ${photo.emitter} ${1 / device.leakageConductance}`] : []),
      ...(shunt ? [`R3 BASE ${photo.emitter} ${shunt}`] : []),
      `.model INPUT_LED D(IS=${diode.saturation} N=${device.led.ideality} RS=${diode.seriesOhms} TNOM=${device.temperatureC})`,
      `.model PHOTO_NPN NPN(IS=${saturationA} BF=${forwardBeta} BR=${reverseBeta} TNOM=${device.temperatureC})`,
      `.temp ${device.temperatureC}`, ".options gmin=1e-13 abstol=1e-11 reltol=1e-4",
      ".op", ".meas op LED_current_A PARAM I(VSENSE)", ".meas op Collector_current_A PARAM I(RC)",
      ".meas op Output_V PARAM V(OUT)", `.meas op Collector_emitter_V PARAM V(${photo.collector},${photo.emitter})`,
      `.meas op Base_emitter_V PARAM V(BASE,${photo.emitter})`, ".end", ""
    ].join("\n");
  }

  function ltspiceSchematic(device) {
    const { diode, shunt, nonInverting } = result;
    const photo = spicePhotoModel(device), wires = [], flags = [], symbols = [], texts = [];
    const wire = (x1, y1, x2, y2) => { if (x1 !== x2 || y1 !== y2) wires.push(`WIRE ${x2} ${y2} ${x1} ${y1}`); };
    const flag = (x, y, node) => flags.push(`FLAG ${x} ${y} ${node}`);
    const resistor = (name, value, x, originY) => symbols.push(
      `SYMBOL res ${x - 16} ${originY} R0`, `SYMATTR InstName ${name}`, `SYMATTR Value ${value}`);
    const resistorNote = index => {
      const part = state.resistors[index];
      return `R${index + 1} ${part.value} ohm +/-${part.tolerance}%${part.mpn ? `; selected MPN ${part.mpn}` : ""}`;
    };
    const voltage = (name, value, x, originY) => symbols.push(
      `SYMBOL voltage ${x} ${originY} R0`, "WINDOW 123 0 0 Left 0", "WINDOW 39 0 0 Left 0",
      `SYMATTR InstName ${name}`, `SYMATTR Value ${value}`);
    const ascii = value => value.normalize("NFKD").replace(/[^\x20-\x7e]|\\/g, "").trim();
    const note = (x, y, value) => texts.push(`TEXT ${x} ${y} Left 2 ;${ascii(value)}`);
    const directive = (x, y, value) => texts.push(`TEXT ${x} ${y} Left 2 !${value}`);

    wire(160, 256, 352, 256);
    wire(160, 256, 160, 464); wire(160, 544, 160, 672);
    resistor("R1", state.resistors[0].value, 352, 272);
    wire(352, 256, 352, 288); wire(352, 368, 352, 416);
    voltage("VSENSE", 0, 352, 400);
    wire(352, 496, 352, 528);
    symbols.push("SYMBOL diode 336 528 R0", "SYMATTR InstName DLED", "SYMATTR Value INPUT_LED");
    wire(352, 592, 352, 672);
    voltage("VDRIVER", state.drive, 160, 448);
    resistor("RREF", "1e6", 224, 688);
    wire(160, 672, 352, 672); wire(224, 672, 224, 704);
    flag(160, 256, "VDRIVER"); flag(352, 256, "VDRIVER");
    flag(352, 416, "SENSE"); flag(352, 528, "ANODE");
    flag(160, 672, "IN_GND"); flag(352, 672, "IN_GND"); flag(224, 784, "0");

    const collectorY = nonInverting ? 448 : 576;
    const baseY = collectorY + 48, emitterY = collectorY + 96;
    voltage("VPULLUP", state.pullup, 640, 448);
    wire(640, 256, nonInverting ? 800 : 960, 256);
    wire(640, 256, 640, 464); wire(640, 544, 640, 768);
    symbols.push(`SYMBOL npn 736 ${collectorY} R0`, "SYMATTR InstName QPHOTO", "SYMATTR Value PHOTO_NPN");
    resistor("RC", device.transistor.collectorOhms, 800, nonInverting ? 288 : 464);
    if (nonInverting) {
      wire(800, 256, 800, 304); wire(800, 384, 800, collectorY);
      wire(800, emitterY, 960, emitterY);
      resistor("R2", state.resistors[1].value, 960, 608);
      wire(960, emitterY, 960, 624); wire(960, 704, 960, 768);
      if (device.leakageConductance) {
        wire(800, collectorY, 1024, collectorY);
        resistor("RDARK", 1 / device.leakageConductance, 1024, 480);
        wire(1024, collectorY, 1024, 496);
        wire(1024, 576, 1024, emitterY); wire(1024, emitterY, 800, emitterY);
      }
      wire(640, 768, 960, 768);
      if (shunt) {
        resistor("R3", shunt, 640, baseY - 16);
        wire(736, baseY, 640, baseY);
        wire(640, baseY + 80, 640, emitterY); wire(640, emitterY, 800, emitterY);
      }
    } else {
      resistor("R2", state.resistors[1].value, 960, 288);
      wire(960, 256, 960, 304); wire(960, 384, 960, 448);
      wire(800, 448, 960, 448); wire(800, 448, 800, 480); wire(800, 560, 800, collectorY);
      wire(800, emitterY, 800, 768);
      wire(640, 768, 1024, 768);
      if (device.leakageConductance) {
        wire(800, collectorY, 1024, collectorY);
        resistor("RDARK", 1 / device.leakageConductance, 1024, 608);
        wire(1024, collectorY, 1024, 624);
        wire(1024, 704, 1024, emitterY); wire(1024, emitterY, 800, emitterY);
      }
      if (shunt) {
        resistor("R3", shunt, 640, baseY - 16);
        wire(736, baseY, 640, baseY);
        wire(640, baseY + 80, 640, emitterY); wire(640, emitterY, 800, emitterY);
      }
    }

    symbols.push(`SYMBOL bi 880 ${collectorY} R0`, "SYMATTR InstName BPHOTO", `SYMATTR Value ${photo.sourceValue}`);
    wire(800, collectorY, 880, collectorY);
    wire(880, collectorY + 80, 880, baseY); wire(880, baseY, 736, baseY);
    flag(640, 256, "VPULLUP"); flag(640, 768, "0");
    flag(800, collectorY, "C_INTERNAL"); flag(736, baseY, "BASE");
    flag(800, emitterY, nonInverting ? "OUT" : "0");
    if (!nonInverting) flag(800, 448, "OUT");

    note(96, 192, `miniPCB Optocoupler - ${title()}`);
    note(128, 224, "Isolated LED input");
    note(640, 224, `${topologyLabels[state.topology]} phototransistor output`);
    note(96, 304, "RREF references the isolated input for DC convergence.");
    note(96, 336, resistorNote(0));
    note(96, 368, `VDRIVER ${state.drive} V +/-${state.driveTolerance}%; LED model from ${device.partNumber}.`);
    note(640, 304, resistorNote(1));
    note(640, 336, `VPULLUP ${state.pullup} V +/-${state.pullupTolerance}%.`);
    note(640, 368, `RC ${device.transistor.collectorOhms} ohm; modeled ${device.partNumber} phototransistor.`);
    if (shunt) note(640, 400, resistorNote(2));
    note(96, 808, "Nominal DC model only; use calculator tolerance ranges for bounds.");
    note(640, 808, "Run .op; read measurements in View > SPICE Error Log.");
    texts.push("RECTANGLE Normal 64 176 544 832 2", "RECTANGLE Normal 576 176 1200 832 2",
      "RECTANGLE Normal 64 864 1200 1360 2");
    note(96, 888, "Simulation directives - nominal operating point");
    let y = 928;
    for (const line of [
      `.param RIN=${state.resistors[0].value}`, photo.functionLine,
      ".temp " + device.temperatureC, ".options gmin=1e-13 abstol=1e-11 reltol=1e-4",
      `.model INPUT_LED D(IS=${diode.saturation} N=${device.led.ideality} RS=${diode.seriesOhms} TNOM=${device.temperatureC})`,
      `.model PHOTO_NPN NPN(IS=${device.transistor.saturationA} BF=${device.transistor.forwardBeta} BR=${device.transistor.reverseBeta} TNOM=${device.temperatureC})`,
      ".op", ".meas op LED_current_A PARAM I(VSENSE)", ".meas op Collector_current_A PARAM I(RC)",
      ".meas op Output_V PARAM V(OUT)", `.meas op Collector_emitter_V PARAM V(${photo.collector},${photo.emitter})`,
      `.meas op Base_emitter_V PARAM V(BASE,${photo.emitter})`
    ]) { directive(96, y, line); y += 32; }
    note(96, y + 16, "Exported values are nominal; tolerance analysis remains in the calculator.");
    return ["Version 4", "SHEET 1 1328 1456", ...wires, ...flags, ...symbols, ...texts, ""].join("\r\n");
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
      "## DC model", `The LED uses the Shockley equation with series resistance. Current-dependent optical injection drives an Ebers–Moll BJT. The solver finds the collector-emitter voltage at the intersection with the R2 load line. R3, when connected, draws the base-emitter voltage divided by its resistance. Modeled ranges combine supply and resistor tolerances, LED forward-voltage curves, current transfer ratio bounds, and leakage at ${device.temperatureC} °C. The maximum modeled dark current with the base open is calibrated at the datasheet leakage test voltage.`,
      mdEscape(device.led.voltageBasis), mdEscape(device.ctr.basis),
      ...(device.transistor.baseDriveBasis ? [mdEscape(device.transistor.baseDriveBasis)] : []),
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
  get("ltspiceDownload").addEventListener("click", () => download(ltspiceSchematic(activeDevice()), "asc", "text/plain;charset=utf-8"));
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
    return data;
  }).catch(() => null);

  function captureCircuitImage(frameOnly = false) {
    const copy = schematic.cloneNode(!frameOnly);
    if (frameOnly) copy.append(artwork.cloneNode(true));
    copy.removeAttribute("id");
    copy.setAttribute("role", "img");
    copy.querySelectorAll("[data-schematic-editors], [data-editor-only]").forEach(node => node.remove());
    copy.querySelectorAll("[data-export-card]").forEach(node => node.removeAttribute("data-export-card"));
    const heading = copy.querySelector("#schematicTitle");
    for (const attribute of ["id", "role", "tabindex", "aria-controls", "aria-label", "data-circuit-title"]) heading.removeAttribute(attribute);
    return copy;
  }

  get("downloadCircuit").addEventListener("click", async () => {
    const copy = captureCircuitImage();
    await logoReady;
    if (!logo) {
      get("calculationStatus").textContent = "The miniPCB logo could not be embedded in the export.";
      get("calculationStatus").hidden = false;
      return;
    }
    copy.querySelector("[data-circuit-logo]").setAttribute("href", logo);
    download(new XMLSerializer().serializeToString(copy), "svg", "image/svg+xml;charset=utf-8");
  });
  CircuitImageExport.bindFrameDownload(get("schematicFrameDownload"), {
    title, capture: () => captureCircuitImage(true), logoReady, fallback: "optocoupler"
  });

  function describe(snapshot) {
    const device = catalog.get(snapshot.device);
    const fields = [
      { id: "title", label: "Circuit title", value: title(snapshot) },
      { id: "topology", label: "Output topology", value: topologyLabels[snapshot.topology ?? starts.topology] },
      { id: "drive", label: "Driver voltage", value: format(snapshot.drive, "V") },
      { id: "driveTolerance", label: "Driver tolerance", value: `±${snapshot.driveTolerance ?? starts.driveTolerance}%` },
      { id: "pullup", label: "Pull-up voltage", value: format(snapshot.pullup, "V") },
      { id: "pullupTolerance", label: "Pull-up tolerance", value: `±${snapshot.pullupTolerance ?? starts.pullupTolerance}%` },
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
    const topology = snapshot?.topology ?? starts.topology;
    const driveTolerance = snapshot?.driveTolerance ?? starts.driveTolerance;
    const pullupTolerance = snapshot?.pullupTolerance ?? starts.pullupTolerance;
    if (snapshot?.version !== 1 || !catalog.has(snapshot.device) || typeof snapshot.title !== "string" || !Object.hasOwn(topologyLabels, topology)
      || ![snapshot.drive, snapshot.pullup].every(value => nonnegative(value) && value <= 1e6)
      || ![driveTolerance, pullupTolerance].every(validSupplyTolerance)
      || typeof snapshot.baseConnected !== "boolean"
      || ![snapshot.powerLimit, snapshot.voltageLimit].every(value => ratingPercentages.includes(value))
      || !Array.isArray(snapshot.resistors) || snapshot.resistors.length !== 3
      || !snapshot.resistors.every(part => part && part.value >= 1e-6 && part.value <= 1e12
        && toleranceChoices.includes(part.tolerance) && /^\d{4}$/.test(part.footprint))) throw new Error("The saved optocoupler circuit is invalid.");
    state = { ...snapshot, topology, driveTolerance, pullupTolerance };
    delete state.ctr;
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
        || ![led?.referenceMa, led?.referenceV, led?.minV, led?.maxV, led?.ideality, led?.seriesOhms, ctr?.referenceMa, ctr?.referenceV, ctr?.minPct, ctr?.estimatePct,
          ctr?.maxPct, ctr?.lowKneeMa, ctr?.highKneeMa, transistor?.forwardBeta, transistor?.reverseBeta, transistor?.collectorOhms,
          transistor?.saturationA, transistor?.leakageMaxNa, transistor?.leakageReferenceV, limits?.forwardMa, limits?.inputMw,
          limits?.collectorMa, limits?.collectorV, limits?.outputMw].every(positive)
        || led.minV > led.referenceV || led.referenceV > led.maxV
        || ![led.minV, led.referenceV, led.maxV].every(voltage => positive(diodeParameters(part, voltage).saturation))
        || ctr.minPct > ctr.estimatePct || ctr.estimatePct > ctr.maxPct
        || (ctr.minLowKneeMa !== undefined && !positive(ctr.minLowKneeMa))) throw new Error("Invalid optocoupler entry.");
      catalog.set(part.id, { ...part, leakageConductance: darkConductance(part) });
    }
    if (!catalog.has(state.device)) throw new Error("Default device missing.");
    options(partSelect, parts.map(part => part.id), parts.map(part => `${part.name} (${part.package})`));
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
