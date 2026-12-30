(() => {
  "use strict";
  const titleDefault = "RC Timing";
  const modesText = { charge: "Charging", discharge: "Discharging" };
  const solveLabels = { t: "Find t", r: "Find R", c: "Find C" };
  const modeName = snapshot => modesText[snapshot.mode] + " · " + solveLabels[snapshot.find ?? "t"];
  const thresholdKey = snapshot => snapshot.thresholdType === "current" ? "currentThreshold" : "threshold";
  const isThreshold = key => key === "threshold" || key === "currentThreshold";
  const ambientRanges = { off: null, indoor: [0, 50], commercial: [0, 70], outdoor: [-20, 70],
    industrial: [-40, 85], extended: [-55, 105], full: [-55, 125] };
  const driftChoices = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 20];
  const tcrChoices = [10, 15, 25, 50, 100, 200, 300];
  const starts = {
    version: 1, title: "", mode: "charge", find: "t", source: 3.3, sourceTolerance: 5, initial: 0, initialTolerance: 0,
    threshold: 1.2, thresholdTolerance: 5, sampleTime: 0.005, sampleTimeTolerance: 2,
    thresholdType: "voltage", currentThreshold: 100e-6, currentThresholdTolerance: 5, resistanceBranch: "lower",
    environment: { ambient: "off", tcr: 25, cTemperature: 0, rAging: 0, cAging: 0, rRadiation: 0, cRadiation: 0 },
    capacitance: 1e-6, capacitanceTolerance: 10, target: 0.005, targetTolerance: 20, absolute: {},
    capacitor: { family: "kam", footprint: "0805", voltage: 25, voltageLimit: 100 },
    resistors: [{ value: 10000, tolerance: 1, footprint: "0805" }], powerLimit: 100, voltageLimit: 100
  };
  const lead = 20;
  const toleranceChoices = [0, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const supplyToleranceChoices = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const ratingPercentages = [100, 90, 80, 75, 60, 50, 40, 25, 20, 10, 5, 1];
  const stressMetrics = [["p", "Pstress"], ["v", "Vstress"]];
  const tnpwId = "vishay-tnpw-e3";
  const net = "#54d2ff", known = "#6ee7ac", calculated = "#ff8e8e", muted = "#a8bece";
  const positive = value => Number.isFinite(value) && value > 0;
  let state = structuredClone(starts), result, resistorCatalog, memory, logo, build;
  let capacitorCatalog, solvable = true;
  let plot = "voltage", desktop = false;
  const phone = matchMedia("(max-width: 780px)");
  const get = id => document.getElementById(id);
  const schematic = get("schematic"), viewport = schematic.parentElement;
  const modes = Array.from(document.querySelectorAll(".mode-choice"));
  const artwork = svg(schematic, "g"), editors = svg(schematic, "g", { "data-schematic-editors": "" });
  const drafts = new Set();
  const titleEditor = get("titleEditor"), titleInput = get("titleInput");
  const title = (snapshot = state) => snapshot.title || titleDefault;
  const format = (value, unit) => {
    if (!Number.isFinite(value)) return "—";
    if (!value) return `0 ${unit}`;
    const scaled = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]]
      .find(([factor]) => Math.abs(value) >= factor);
    return scaled ? `${Number((value / scaled[0]).toPrecision(5))} ${scaled[1]}${unit}` : `${value.toExponential(3)} ${unit}`;
  };
  const formatRange = (bounds, unit) => bounds?.every(Number.isFinite)
    ? `${format(bounds[0], unit)} to ${format(bounds[1], unit)}` : "—";
  const percent = value => value === Infinity ? "∞" : Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
  const scales = { "µV": 1e-6, mV: 1e-3, V: 1, "Ω": 1, "kΩ": 1e3, "MΩ": 1e6,
    pA: 1e-12, nA: 1e-9, "µA": 1e-6, mA: 1e-3, A: 1,
    pF: 1e-12, nF: 1e-9, "µF": 1e-6, mF: 1e-3, F: 1, ns: 1e-9, "µs": 1e-6, ms: 1e-3, s: 1 };
  const volts = ["µV", "mV", "V"], seconds = ["ns", "µs", "ms", "s"];
  const fields = {
    source: ["VSOURCE", "Final source voltage", volts],
    initial: ["VCAP(0)", "Initial capacitor voltage", volts],
    threshold: ["Voltage threshold", "Voltage threshold for delay", volts],
    currentThreshold: ["Current threshold", "Current magnitude threshold for delay", ["pA", "nA", "µA", "mA", "A"]],
    sampleTime: ["Sample time", "Sample time for voltage and current readings", seconds],
    capacitance: ["C1", "C1 capacitance", ["pF", "nF", "µF", "mF", "F"]],
    target: ["Required delay", "Required threshold delay", seconds]
  };
  const validValue = (id, value) => {
    if (!Number.isFinite(value)) return false;
    if (id === "resistance-1") return value >= 1e-6 && value <= 1e12;
    if (id === "capacitance") return value >= 1e-15 && value <= 1e6;
    if (id === "currentThreshold") return value >= 0 && value <= 1e6;
    if (id === "sampleTime" || id === "target") return (id === "target" ? value > 0 : value >= 0) && value <= 1e12;
    return Math.abs(value) <= 1e6;
  };
  const delayText = value => value === Infinity ? "Never" : format(value, "s");
  const thresholdSign = () => state.thresholdType === "current" && result.initialCurrent < 0 ? -1 : 1;
  function delayRange([low, high]) {
    if (low === Infinity) return "Never reached";
    return high === Infinity ? `From ${delayText(low)} · no guarantee` : formatRange([low, high], "s");
  }
  const toleranceText = (key, snapshot = state) => snapshot.absolute[key] === undefined
    ? `±${snapshot[key + "Tolerance"]}%` : "±" + format(snapshot.absolute[key], fields[key][2].at(-1));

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

  function parseValue(text, unit, units) {
    const match = text.trim().replace(/[μu]/g, "µ").replace(/ohms?$/i, "Ω")
      .match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(\S*)$/i);
    if (!match) return { value: NaN };
    const suffix = match[2];
    if (suffix) {
      unit = units.find(choice => choice === suffix || (choice.length > 1 && choice.slice(0, -1) === suffix))
        ?? units.find(choice => choice.toLowerCase() === suffix.toLowerCase() && !/^mΩ?$/u.test(suffix));
    }
    return { unit, value: Number((Number(match[1]) * scales[unit]).toPrecision(14)) };
  }

  function quantity(body, id, label, units, read, write, partIndex) {
    const row = put(body, "div", "quantity"), input = put(row, "input"), select = put(row, "select");
    input.id = id;
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", label);
    select.id = id + "Unit";
    select.setAttribute("aria-label", label + " unit");
    options(select, units);
    const parse = () => parseValue(input.value, select.value, units);
    const readInput = () => parse().value;
    let shown, original;
    function update() {
      if (drafts.has(input)) return;
      const value = read();
      if (shown !== value) select.value = value === 0 ? units.at(-1)
        : units.findLast(unit => Math.abs(value) >= scales[unit]) ?? units[0];
      shown = value;
      input.value = Number((value / scales[select.value]).toPrecision(10));
      input.removeAttribute("aria-invalid");
    }
    function commit() {
      if (input.readOnly) return false;
      const { value, unit } = parse();
      if (!validValue(id, value)) {
        drafts.add(input);
        input.setAttribute("aria-invalid", "true");
        get("calculationStatus").textContent = label + " needs a valid " +
          (id === "sampleTime" ? "nonnegative time." : id === "currentThreshold" ? "nonnegative current."
            : units === volts ? "voltage." : "positive value.");
        refresh(false);
        return false;
      }
      drafts.delete(input);
      select.value = unit;
      shown = value;
      write(value);
      refresh();
      return true;
    }
    input.addEventListener("focus", () => { original = select.value; });
    input.addEventListener("input", () => {
      if (input.readOnly) return;
      drafts.add(input);
      if (validValue(id, readInput())) input.removeAttribute("aria-invalid");
      else input.setAttribute("aria-invalid", "true");
      if (partIndex !== undefined) showSuggestions(partIndex);
    });
    input.addEventListener("change", commit);
    input.addEventListener("blur", () => {
      // Returning to the original input text can suppress the native change event.
      if (drafts.has(input) && !input.hasAttribute("aria-invalid")) commit();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        drafts.delete(input);
        if (original) select.value = original;
        refresh(false);
        hideSuggestions();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (commit()) hideSuggestions();
      }
    });
    select.addEventListener("change", () => {
      if (commit() && partIndex !== undefined) showSuggestions(partIndex);
    });
    if (partIndex !== undefined) {
      const list = partIndex === "c" ? "capacitorSuggestions" : "resistorSuggestions";
      input.setAttribute("aria-controls", list);
      input.addEventListener("click", () => showSuggestions(partIndex));
      input.addEventListener("focus", () => showSuggestions(partIndex));
      input.addEventListener("keydown", event => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        showSuggestions(partIndex);
        get(list).firstElementChild?.focus();
      });
    }
    return { row, input, select, update, readInput };
  }

  const toleranceDialog = get("customTolerance"), toleranceInput = get("customToleranceInput");
  const toleranceUnit = get("customToleranceUnit");
  let toleranceTarget;
  function toleranceControl(body, key, caption, presets, index) {
    const select = put(body, "select", index === undefined ? "supply-tolerance" : "");
    select.id = key + "Tolerance";
    select.setAttribute("aria-label", caption + " tolerance");
    const isR = index !== undefined;
    const read = () => isR ? state.resistors[index].tolerance : state[key + "Tolerance"];
    const update = () => {
      const values = [...new Set([...presets, read()])].sort((a, b) => a - b);
      options(select, values, values.map(v => `±${v}%`));
      if (state.absolute[key] !== undefined) select.add(new Option(toleranceText(key), "absolute"));
      select.add(new Option("Custom…", "custom"));
      select.value = state.absolute[key] === undefined ? read() : "absolute";
    };
    function apply(value, unit = "%") {
      if (isR) updateResistor(index, { tolerance: value });
      else if (unit === "%") { delete state.absolute[key]; state[key + "Tolerance"] = value; }
      else state.absolute[key] = value * scales[unit];
      refresh();
      if (isR && suggestionFor === index) showSuggestions(index);
      if (key === "capacitance" && suggestionFor === "c") showSuggestions("c");
    }
    select.addEventListener("change", () => {
      if (select.value !== "custom") { if (select.value !== "absolute") apply(Number(select.value)); return; }
      update();
      toleranceTarget = { select, apply, key };
      const units = isR || key === "capacitance" ? [] : fields[key][2];
      options(toleranceUnit, ["%", ...units]);
      const absolute = state.absolute[key];
      toleranceUnit.value = absolute === undefined ? "%" : units.findLast(u => absolute >= scales[u]) ?? units[0];
      toleranceInput.value = absolute === undefined ? read() : Number((absolute / scales[toleranceUnit.value]).toPrecision(12));
      get("customToleranceTitle").textContent = caption + " tolerance";
      toleranceInput.setCustomValidity("");
      toleranceDialog.showModal();
      toleranceInput.select();
    });
    return { select, update };
  }

  const cards = {};
  const thresholdType = document.createElement("select");
  thresholdType.id = "thresholdType";
  thresholdType.className = "threshold-type";
  thresholdType.setAttribute("aria-label", "Delay threshold type");
  options(thresholdType, ["voltage", "current"], ["Voltage threshold", "Current threshold"]);
  thresholdType.addEventListener("change", () => {
    drafts.delete(cards[thresholdKey(state)].q.input);
    plot = state.thresholdType = thresholdType.value;
    refresh();
    thresholdType.focus({ preventScroll: true });
  });
  for (const [key, [name, caption, units]] of Object.entries(fields)) {
    const field = card();
    field.body.classList.add("supply-card");
    if (!isThreshold(key)) put(field.body, "label", "component-header", name).htmlFor = key;
    const q = quantity(field.body, key, caption, units, () => state[key], value => { state[key] = value; },
      key === "capacitance" ? "c" : undefined);
    const tolerance = toleranceControl(field.body, key, caption, supplyToleranceChoices);
    cards[key] = { ...field, q, tolerance, update() { q.update(); tolerance.update(); } };
  }
  const branch = get("resistanceBranch");
  branch.addEventListener("change", () => { state.resistanceBranch = branch.value; refresh(); });
  const environmentKeys = Object.keys(starts.environment);
  const ambientText = key => ambientRanges[key] ? ambientRanges[key].join(" to ") + " °C" : "Off";
  const driftText = value => "±" + value + "%";
  for (const key of environmentKeys) {
    const select = get(key);
    if (key === "ambient") options(select, Object.keys(ambientRanges), Object.keys(ambientRanges).map(ambientText));
    else if (key === "tcr") options(select, tcrChoices, tcrChoices.map(n => n + " ppm/°C"));
    else options(select, driftChoices, driftChoices.map(driftText));
    select.addEventListener("change", () => {
      state.environment[key] = key === "ambient" ? select.value : Number(select.value);
      refresh();
    });
  }

  function environmentSettings() {
    const { ambient, tcr, rAging, rRadiation } = state.environment;
    const range = ambientRanges[ambient], settings = ResistorEnvironment.estimateDefaults();
    Object.assign(settings.thermal, { enabled: !!range, minC: range?.[0] ?? 25, maxC: range?.[1] ?? 25,
      tcrPpm: tcr, selfHeatingC: 0 });
    settings.aging.allowancePct = rAging;
    settings.radiation.allowancePct = rRadiation;
    return settings;
  }

  function environmentalResistance() {
    const r = state.resistors[0], rating = partRating(0);
    const catalog = rating.mpn ? rating : exactResistorPart(r);
    return ResistorEnvironment.interval({ resistance: r.value, tolerance: r.tolerance,
      catalog: catalog && { familyId: tnpwId, mode: family().defaults.mode, tcrPpm: catalog.tcrPpm } }, environmentSettings());
  }

  function powerAllowance(power, percentage) {
    return ResistorEnvironment.allowedPower({ familyId: tnpwId, mode: family()?.defaults.mode,
      powerW: power * percentage / 100, ratedPowerW: power }, environmentSettings());
  }

  const capCard = cards.capacitance;
  capCard.body.classList.remove("supply-card");
  capCard.body.classList.add("passive-card", "capacitor-card");
  const capFailure = put(capCard.body, "span", "resistor-failure", "FAIL");
  const capMeta = put(capCard.body, "div", "resistor-meta");
  capMeta.append(capCard.tolerance.select);
  const capFootprint = put(capMeta, "select");
  capFootprint.setAttribute("aria-label", "C1 footprint");
  const capOptions = put(capCard.body, "div", "capacitor-options");
  const capFamily = put(capOptions, "select"), capRating = put(capOptions, "select");
  capFamily.setAttribute("aria-label", "C1 family");
  capRating.setAttribute("aria-label", "C1 rated voltage");
  const capStress = put(capCard.body, "button", "capacitor-stress");
  capStress.type = "button";
  capStress.setAttribute("aria-haspopup", "dialog");
  capStress.setAttribute("aria-controls", "capacitorRatings");
  put(capStress, "span", "stress-label", "Vstress");
  const capDerating = put(capStress, "span", "stress-label");
  const capPercent = put(capStress, "span", "stress-value");
  function selectedCap() {
    return capacitorCatalog?.exact(state.capacitor, state.capacitance, state.capacitanceTolerance);
  }
  function setCapOptions() {
    const cap = state.capacitor;
    const families = capacitorCatalog?.families || [];
    const family = families.find(f => f.id === cap.family);
    const packages = family?.packages ?? [];
    const sizes = packages.map(pkg => pkg.size);
    if (sizes.length && !sizes.includes(cap.footprint)) cap.footprint = sizes.includes("0805") ? "0805" : sizes[0];
    const pkg = packages.find(p => p.size === cap.footprint);
    const voltages = [...new Set(pkg?.rows.map(row => row[0]) ?? [cap.voltage])];
    if (!voltages.includes(cap.voltage)) cap.voltage = voltages.find(v => v >= cap.voltage) ?? voltages.at(-1);
    options(capFamily, families.length ? families.map(f => f.id) : [cap.family],
      families.length ? families.map(f => f.id === "kam" ? "KAM Auto" : f.name) : [cap.family.toUpperCase()]);
    options(capFootprint, sizes.length ? sizes : [cap.footprint]);
    options(capRating, voltages, voltages.map(v => v + " V"));
    capFamily.value = cap.family;
    capFootprint.value = cap.footprint;
    capRating.value = cap.voltage;
    capFamily.disabled = capFootprint.disabled = capRating.disabled = !family;
    capFamily.title = family ? family.manufacturer + " " + family.name + " · X7R · " + family.termination : "Catalog unavailable";
  }
  for (const [select, key] of [[capFamily, "family"], [capFootprint, "footprint"], [capRating, "voltage"]]) {
    select.addEventListener("change", () => {
      state.capacitor[key] = key === "voltage" ? Number(select.value) : select.value;
      delete state.capacitor.mpn;
      setCapOptions();
      refresh();
      if (suggestionFor === "c") showSuggestions("c");
    });
  }

  for (const control of [toleranceInput, toleranceUnit]) control.addEventListener("input", () => toleranceInput.setCustomValidity(""));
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
    if (!Number.isFinite(value) || value < 0 || value > 1e12 || (toleranceUnit.value === "%" && value >= 100)) {
      toleranceInput.setCustomValidity("Use a nonnegative tolerance below 100% or a valid absolute amount.");
      toleranceInput.reportValidity();
      return;
    }
    toleranceTarget.apply(value, toleranceUnit.value);
    toleranceDialog.close();
  });
  const resistorCards = state.resistors.map((_, index) => {
    const field = card(), id = `R${index + 1}`;
    field.body.classList.add("passive-card", "resistor-card");
    put(field.body, "div", "component-header", id);
    const failure = put(field.body, "span", "resistor-failure", "FAIL");
    failure.hidden = true;
    failure.title = "Nominal resistor stress exceeds the design limit";
    const q = quantity(field.body, `resistance-${index + 1}`, `${id} resistance`, ["Ω", "kΩ", "MΩ"],
      () => state.resistors[index].value, value => updateResistor(index, { value }), index);
    const meta = put(field.body, "div", "resistor-meta");
    const tolerance = toleranceControl(meta, "resistance", id, toleranceChoices, index);
    const footprint = put(meta, "select");
    footprint.setAttribute("aria-label", id + " footprint");
    options(footprint, ["0805"]);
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
  const suggestionUI = {
    0: { field: resistorCards[0], panel: get("resistorOptions"), list: get("resistorSuggestions") },
    c: { field: capCard, panel: get("capacitorOptions"), list: get("capacitorSuggestions") }
  };
  function hideSuggestions() {
    if (suggestionFor !== null) suggestionUI[suggestionFor].panel.hidden = true;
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

  const solveDialog = get("partSolve");
  let pendingChoice;
  function applyChoice(index, choice) {
    const field = suggestionUI[index].field;
    drafts.delete(field.q.input);
    if (index === "c") {
      state.capacitance = choice.value;
      state.capacitanceTolerance = choice.tolerance;
      state.capacitor.mpn = choice.mpn;
    } else updateResistor(index, { value: choice.resistanceOhms, tolerance: choice.tolerancePct }, choice);
    refresh();
    field.q.input.focus({ preventScroll: true });
    hideSuggestions();
  }
  function choosePart(index, choice) {
    hideSuggestions();
    const cap = index === "c";
    if (state.find !== (cap ? "c" : "r")) return applyChoice(index, choice);
    pendingChoice = { index, choice };
    get("partSolveNote").textContent = `Use ${cap ? format(choice.value, "F") : format(choice.resistanceOhms, "Ω")} for ${cap ? "C1" : "R1"}. Keep the other component and find t, or keep the delay and find ${cap ? "R" : "C"}.`;
    get("solveOther").textContent = cap ? "Find R" : "Find C";
    solveDialog.showModal();
  }
  for (const id of ["solveTime", "solveOther"]) get(id).addEventListener("click", () => {
    const { index, choice } = pendingChoice;
    state.find = id === "solveTime" ? "t" : index === "c" ? "r" : "c";
    solveDialog.close();
    applyChoice(index, choice);
  });
  get("solveCancel").addEventListener("click", () => solveDialog.close());
  solveDialog.addEventListener("close", () => {
    suggestionUI[pendingChoice.index].field.q.input.focus({ preventScroll: true });
    hideSuggestions();
    pendingChoice = undefined;
  });

  function showSuggestions(index) {
    const { field, panel, list } = suggestionUI[index], cap = index === "c";
    const value = field.q.input.readOnly && solvable ? (cap ? state.capacitance : state.resistors[0].value) : field.q.readInput();
    hideSuggestions();
    if (!positive(value)) return;
    const choices = cap ? capacitorCatalog?.nearest(state.capacitor, value, state.capacitanceTolerance)
      : nearestResistorParts(state.resistors[index], value);
    if (!choices?.length) return;
    suggestionFor = index;
    list.replaceChildren();
    for (const choice of choices) {
      const button = put(list, "button");
      button.type = "button";
      button.setAttribute("role", "option");
      button.addEventListener("focus", () => button.setAttribute("aria-selected", "true"));
      button.addEventListener("blur", () => button.removeAttribute("aria-selected"));
      button.title = choice.mpn + " · ±" + (cap ? choice.tolerance : choice.tolerancePct) + "%";
      const suggested = cap ? choice.value : choice.resistanceOhms;
      put(button, "span", "", format(suggested, cap ? "F" : "Ω"));
      const difference = (suggested / value - 1) * 100;
      put(button, "small", "", Math.abs(difference) < 1e-9 ? "exact"
        : `${difference > 0 ? "+" : "−"}${Number(Math.abs(difference).toFixed(2))}%`);
      button.addEventListener("pointerdown", event => event.preventDefault());
      button.addEventListener("click", () => choosePart(index, choice));
    }
    const target = field.q.row.getBoundingClientRect(), frame = viewport.getBoundingClientRect();
    const compact = schematic.hasAttribute("data-compact");
    const width = compact ? frame.width - 24 : Math.min(Math.max(180, target.width), frame.width - 16);
    const left = compact ? 12 : Math.min(target.left - frame.left, frame.width - width - 8);
    panel.style.width = `${width}px`;
    panel.style.left = `${left}px`;
    panel.style.top = `${target.bottom - frame.top + 4}px`;
    panel.hidden = false;
  }
  for (const type of ["pointerdown", "focusin"]) document.addEventListener(type, event => {
    if (suggestionFor === null) return;
    const { field, panel } = suggestionUI[suggestionFor];
    if (!field.host.contains(event.target) && !panel.contains(event.target)) hideSuggestions();
  });
  for (const { list, field } of Object.values(suggestionUI)) list.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      field.q.input.focus();
      hideSuggestions();
    } else if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      (event.key === "ArrowUp" ? event.target.previousElementSibling : event.target.nextElementSibling)?.focus();
    } else return;
    event.preventDefault();
  });

  const ratingsDialog = get("resistorRatings");
  const powerLimit = get("resistorPowerLimit"), voltageLimit = get("resistorVoltageLimit");
  function ratingRow(table, heading, rating, limit) {
    const row = table.insertRow();
    put(row, "th", "", heading).scope = "row";
    row.insertCell().textContent = rating;
    row.insertCell().textContent = limit;
    return row;
  }

  function updateRatingLimits() {
    const { power, voltage } = partRating(ratingIndex), table = get("resistorRatingLimits");
    table.replaceChildren();
    ratingRow(table, "Power", format(power, "W"), format(powerAllowance(power, Number(powerLimit.value)), "W"));
    ratingRow(table, "Working voltage", format(voltage, "V"), format(voltage * Number(voltageLimit.value) / 100, "V"));
  }

  function openRatings(index, metric = "p") {
    hideSuggestions();
    ratingIndex = index;
    const field = resistorCards[index], rating = partRating(index);
    const { footprint } = state.resistors[index], catalogFamily = family();
    get("resistorRatingsTitle").textContent = `${field.id} ${footprint} ratings`;
    get("resistorRatingsPart").textContent = rating.mpn ?? (catalogFamily ? `TNPW ${footprint} package reference at 70 °C` : "Package ratings unavailable");
    if (state.environment.ambient !== "off") get("resistorRatingsPart").textContent +=
      " · Power also limited by " + ambientText(state.environment.ambient) + " ambient.";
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
  const capDialog = get("capacitorRatings"), capLimit = get("capacitorVoltageLimit");
  for (const select of [powerLimit, voltageLimit, capLimit]) {
    options(select, ratingPercentages, ratingPercentages.map(value => `${value}% of rating`));
    select.addEventListener("change", select === capLimit ? previewCapacitorLimit : updateRatingLimits);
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

  function previewCapacitorLimit() {
    const table = get("capacitorRatingLimits"), limit = capacitorLimit(Number(capLimit.value));
    table.replaceChildren();
    ratingRow(table, "DC voltage", format(state.capacitor.voltage, "V"), format(limit, "V"));
    const preview = get("capacitorPreview");
    preview.textContent = ["Nominal", "Worst-case"].map((name, index) => {
      const peak = capacitorPeak(index === 1);
      return `${name} peak ${format(peak, "V")} · ${percent(100 * peak / limit)} Vstress`;
    }).join("\n");
    preview.style.color = above(capacitorPeak(true), limit) ? calculated : known;
  }
  capStress.addEventListener("click", () => {
    hideSuggestions();
    const cap = state.capacitor, series = capacitorCatalog?.families.find(f => f.id === cap.family);
    get("capacitorRatingsPart").textContent = [selectedCap()?.mpn ?? cap.family.toUpperCase(), cap.footprint, "X7R"].join(" · ");
    const link = get("capacitorRatingSource");
    link.hidden = !series;
    if (series) link.href = series.source.url;
    capLimit.value = cap.voltageLimit;
    previewCapacitorLimit();
    capDialog.showModal();
    capLimit.focus();
  });
  get("capacitorRatingsCancel").addEventListener("click", () => capDialog.close());
  capDialog.addEventListener("close", () => {
    if (!capDialog.open) capStress.focus({ preventScroll: true });
  });
  get("capacitorRatingsForm").addEventListener("submit", event => {
    event.preventDefault();
    state.capacitor.voltageLimit = Number(capLimit.value);
    refresh();
    capDialog.close();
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

  function exportSupplyCard(name, value, tolerance, { x, y, width, height }, narrow) {
    const group = svg(artwork, "g", { "data-export-card": "", "data-supply-card": name });
    const inset = narrow ? 8 : 12, controlHeight = narrow ? 44 : 34;
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535", stroke: "#39586f" });
    fit(label(group, x + 12, y + 28, name, 17, known, { "font-weight": 700 }), width - 24);
    const extra = narrow ? height - 148 : 0;
    for (const [top, content, color, size] of [[narrow ? 44 + extra : 40, value, known, 24],
      [narrow ? 96 + extra : 82, tolerance, "#c6d7e5", 20]]) {
      svg(group, "rect", { x: x + inset, y: y + top, width: width - 2 * inset, height: controlHeight, rx: 6,
        fill: "#1e3547", stroke: "#6a8ca5" });
      fit(label(group, x + inset + 8, y + top + controlHeight / 2, content, narrow ? 16 : size, color,
        { "dominant-baseline": "central" }), width - 2 * inset - 16);
    }
  }

  function stressColor(value) {
    if (value === Infinity) return calculated;
    if (!Number.isFinite(value)) return muted;
    if (value > 100 * (1 + 1e-12)) return calculated;
    return value >= 100 ? "#ffba52" : known;
  }

  function exportPartCard(id, part, stress, box) {
    const cap = id === "C1";
    const color = state.find === (cap ? "c" : "r") ? calculated : known;
    const { x, y, width, height, compact, inset, controlHeight, valueTop, metaTop, metaGap, stackedMeta, stackedStress, stressTop } = box;
    const group = svg(artwork, "g", { "data-export-card": "", [cap ? "data-capacitor-card" : "data-resistor-card"]: id });
    svg(group, "rect", { x, y, width, height, rx: 10, fill: "#142535" });
    label(group, x + 12, y + 24, id, 18, color);
    if (stress.failed) {
      svg(group, "rect", { x: x + width - 58, y: y + 6, width: 46, height: 22, rx: 6, fill: "#502b35", stroke: calculated });
      label(group, x + width - 35, y + 21, "FAIL", 12, calculated, { "text-anchor": "middle" });
    }
    const left = x + inset, inner = width - 2 * inset, column = stackedMeta ? inner : (inner - metaGap) / 2;
    const controls = [
      [format(part.value, cap ? "F" : "Ω"), left, valueTop, inner, compact ? 16 : 24, color],
      [`±${part.tolerance}%`, left, metaTop, column, compact ? 16 : 20, "#c6d7e5"],
      [part.footprint, stackedMeta ? left : left + column + metaGap,
        stackedMeta ? metaTop + controlHeight + metaGap : metaTop, column, compact ? 16 : 20, known]
    ];
    if (cap) {
      const top = stressTop - controlHeight - 8;
      controls.push([capFamily.selectedOptions[0].textContent, left, top, column, 16, known],
        [part.voltage + " V", left + column + metaGap, top, column, 16, known]);
    }
    for (const [content, fieldX, top, fieldWidth, size, color] of controls) {
      svg(group, "rect", { x: fieldX, y: y + top, width: fieldWidth, height: controlHeight, rx: 6, fill: "#1e3547", stroke: "#6a8ca5" });
      fit(label(group, fieldX + 9, y + top + controlHeight / 2, content, size, color,
        { "dominant-baseline": "central" }), fieldWidth - 18);
    }
    wire(group, left, y + stressTop, left + inner, y + stressTop, "#2b4152");
    if (cap) {
      label(group, left, y + stressTop + 17, "Vstress", 10.5);
      if (part.voltageLimit < 100) label(group, left + 51, y + stressTop + 17, part.voltageLimit + "% of rating", 10.5);
      label(group, left + inner, y + stressTop + 17, percent(stress.v), 16, stressColor(stress.v), { "text-anchor": "end" });
      return;
    }
    const cellWidth = stackedStress ? inner : (inner - 12) / 2;
    stressMetrics.forEach(([key, name], index) => {
      const cellX = left + (stackedStress ? 0 : index * (cellWidth + 12));
      const baseline = y + stressTop + 17 + (stackedStress ? index * 23 : 0);
      label(group, cellX, baseline, name, 10.5);
      fit(label(group, cellX + cellWidth, baseline, percent(stress[key]), 16, stressColor(stress[key]),
        { "text-anchor": "end" }), cellWidth - 47);
    });
  }

  // Anchor the cards to the same symbol coordinates used by the SVG and exports.
  // Stagger VSOURCE and R1 across the rail so their editors can share a row.
  function fullCircuitLayout(left, right, top, bottom) {
    const x = (left + right) / 2 + 4;
    const resistor = resistorCardLayout(252, false), capacitor = resistorCardLayout(252, false);
    capacitor.height += 44;
    capacitor.stressTop += 44;
    const leftColumn = x - 18 - 24 - 252;
    const stack = 124 + 12 + capacitor.height;
    const tipY = top + 36 + (bottom - top - 36 - stack) / 2;
    const resistorY = tipY + 90, capY = tipY + stack - capacitor.height / 2;
    return {
      x, tipY, resistorY, capY, junctionY: tipY + 190, terminal: x + 214,
      source: { x: leftColumn, y: tipY, width: 252, height: 124 },
      initial: { x: x + 54, y: tipY + stack - 124, width: 232, height: 124 },
      resistor: { x: x + 10 + 24, y: resistorY - resistor.height / 2, width: 252, ...resistor },
      capacitor: { x: leftColumn, y: capY - capacitor.height / 2, width: 252, ...capacitor }
    };
  }

  function drawCircuit(layout, narrow, failed) {
    const { x, tipY, terminal, resistorY, junctionY, capY } = layout;
    const host = svg(artwork, "g", { "stroke-width": narrow ? 2.5 : 3, "stroke-linecap": "round", "stroke-linejoin": "round" });
    const rColor = state.find === "r" ? calculated : known;
    const half = resistorHalfLength(narrow), body = narrow ? 14 : 20;
    supplyNet(host, x, tipY, x, resistorY - half - lead, "VSOURCE", narrow);
    wire(host, x, resistorY - half - lead, x, resistorY - half, rColor);
    wire(host, x, resistorY + half, x, resistorY + half + lead, rColor);
    svg(host, "rect", { x: x - body / 2, y: resistorY - half, width: body, height: 2 * half, rx: 2,
      fill: failed ? "#a32d3c" : "#13202c", stroke: rColor, "data-resistor-symbol": "R1" });
    label(host, x - body / 2 - 8, resistorY + 5, "R1", 16, rColor, { "text-anchor": "end" });

    const radius = narrow ? 4 : 6;
    const gap = narrow ? 4 : 5, plate = narrow ? 13 : 18;
    const output = svg(host, "g", { "data-output": "VCAP" });
    wire(output, x, resistorY + half + lead, x, capY - gap - lead);
    wire(output, x, junctionY, terminal - radius, junctionY);
    svg(output, "circle", { cx: x, cy: junctionY, r: narrow ? 4 : 5, fill: net });
    svg(output, "circle", { cx: terminal, cy: junctionY, r: radius, fill: "#101823", stroke: net });
    label(output, terminal + (narrow ? 0 : 16), junctionY + (narrow ? -12 : 6), "VCAP", narrow ? 14 : 20, net,
      { "text-anchor": narrow ? "end" : "start", "font-family": "Consolas, 'Courier New', monospace" });
    const cColor = state.find === "c" ? calculated : known;
    const cap = svg(host, "g", { "data-capacitor-symbol": "C1" });
    for (const sign of [-1, 1]) {
      const edge = capY + sign * gap;
      wire(cap, x - plate, edge, x + plate, edge, cColor);
      wire(cap, x, edge, x, edge + sign * lead, cColor);
    }
    label(cap, x + plate + 8, capY + 5, "C1", 15, cColor);
    ground(host, x, capY + gap + lead, "GND", narrow);
  }

  const plotMenu = get("plotMenu");
  let plotTrigger;
  function closePlotMenu(refocus = false) {
    plotMenu.hidden = true;
    if (!plotTrigger) return;
    plotTrigger.setAttribute("aria-expanded", "false");
    if (refocus) plotTrigger.focus({ preventScroll: true });
    plotTrigger = null;
  }
  function bindPlotControl(control) {
    const open = event => {
      event.preventDefault();
      if (plotTrigger === control) { closePlotMenu(true); return; }
      closePlotMenu();
      hideSuggestions();
      plotTrigger = control;
      control.setAttribute("aria-expanded", "true");
      const trigger = control.getBoundingClientRect(), frame = viewport.getBoundingClientRect();
      plotMenu.hidden = false;
      plotMenu.style.top = `${trigger.bottom - frame.top + 4}px`;
      const center = trigger.left + trigger.width / 2 - frame.left;
      plotMenu.style.left = `${Math.max(8, Math.min(frame.width - plotMenu.offsetWidth - 8, center - plotMenu.offsetWidth / 2))}px`;
      for (const option of plotMenu.children) option.setAttribute("aria-checked", String(option.dataset.plot === plot));
      plotMenu.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
    };
    control.addEventListener("click", open);
    control.addEventListener("contextmenu", open);
    control.addEventListener("keydown", event => { if (["Enter", " ", "ArrowDown"].includes(event.key)) open(event); });
  }
  for (const button of plotMenu.children) button.addEventListener("click", () => {
    const focusId = plotTrigger?.id || "chartTitle";
    plot = button.dataset.plot;
    closePlotMenu();
    draw(stressReadings());
    get(focusId)?.focus({ preventScroll: true });
  });
  plotMenu.addEventListener("keydown", event => {
    if (event.key === "Escape") closePlotMenu(true);
    else if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      (event.target === plotMenu.firstElementChild ? plotMenu.lastElementChild : plotMenu.firstElementChild).focus();
    } else return;
    event.preventDefault();
  });
  for (const type of ["focusin", "pointerdown"]) document.addEventListener(type, event => {
    if (plotTrigger && !plotTrigger.contains(event.target) && !plotMenu.contains(event.target)) closePlotMenu();
  });

  const sourceOption = svg(editors, "foreignObject");
  const sourceLabel = put(sourceOption, "label", "source-chart-toggle");
  const sourceToggle = put(sourceLabel, "input");
  sourceToggle.type = "checkbox";
  sourceToggle.id = "showSourceChart";
  sourceToggle.checked = true;
  sourceLabel.append("Source chart");
  sourceToggle.addEventListener("change", () => {
    get("sourceAssumption").hidden = !sourceToggle.checked;
    draw(stressReadings());
  });

  const plotHeight = width => width < 600 ? 306 : 272;
  function drawPlots(width, top, margin, sourceHeight) {
    const isV = plot === "voltage", unit = isV ? "V" : "A", compact = width < 600;
    const { ranges, tau, delay } = result;
    const showThreshold = plot === state.thresholdType;
    const sign = thresholdSign();
    const threshold = sign * state[thresholdKey(state)];
    const stop = Math.max(5 * tau, ranges.sampleTime[1] * 1.1, Number.isFinite(delay) ? delay * 1.2 : 0);
    const left = margin + (compact ? 68 : 96), right = width - margin - 26;
    const bottom = top + plotHeight(width) - 54, h = 162, accent = isV ? net : known;
    const ticks = compact ? (!sourceHeight && right - left < 200 ? 1 : 2) : 5;
    const firstTick = sourceHeight ? -1 : 0;
    const startTime = firstTick * stop / ticks;
    const x = t => left + (right - left) * ((t - startTime) / (stop - startTime));
    const zero = x(0), sampleX = x(state.sampleTime);
    const timeAt = px => stop * ((px - zero) / (right - zero));
    const voltageBounds = [...ranges.source, ...ranges.initial];
    function scale(bounds, base, height) {
      const lo = Math.min(0, ...bounds), max = Math.max(0, ...bounds);
      const hi = max === lo ? lo + 1 : max;
      return { lo, hi, y: value => base - height * ((value - lo) / (hi - lo)) };
    }
    const { lo, hi, y } = scale(isV ? voltageBounds : ranges.initialCurrent, bottom, h);
    const inner = width - margin * 2;
    function grid(group, x1, y1, x2, y2, atZero = false) {
      svg(group, "line", { x1, y1, x2, y2, stroke: atZero ? "#c6e3ff" : muted, "stroke-opacity": atZero ? 0.55 : 0.12 });
    }
    function timeGrid(group, upper, base) {
      const spacing = (right - left) / (ticks - firstTick);
      for (let i = firstTick; i <= ticks; i++) {
        const t = i * stop / ticks, px = x(t);
        const step = sourceHeight && i === 0;
        grid(group, px, upper, px, base, step);
        const tick = label(group, px, base + 22, format(t, "s"), 12, step ? "#eaf6ff" : muted,
          { "text-anchor": i === ticks ? "end" : "middle", "data-time-tick": i });
        // Leave room for the right-aligned last tick beside its centered neighbor.
        fit(tick, i >= ticks - 1 ? (spacing - 4) * 2 / 3 : spacing - 4);
      }
      const [earliest, latest] = ranges.sampleTime;
      svg(group, "rect", { x: x(earliest), y: upper, width: x(latest) - x(earliest), height: base - upper,
        fill: "#d0acff", opacity: 0.14, "data-sample-window": "" });
    }
    function sampleCursor(group, upper, base, values) {
      wire(group, sampleX, upper, sampleX, base, "#d0acff");
      for (const cy of values) svg(group, "circle", { cx: sampleX, cy, r: 5, fill: "#d0acff", stroke: "#101823", "data-sample-point": "" });
    }

    // Sample both quantities together, including extra points near zero for long time spans.
    const times = new Set();
    for (let i = 0; i <= 160; i++) {
      times.add(stop * i / 160);
      times.add(Math.min(stop, tau * i / 24));
    }
    const response = [...times].sort((a, b) => a - b).map(t => ({
      px: x(t), values: RCTiming.sample(state.resistors[0].value, state.capacitance, state.source, state.initial, t),
      bounds: RCTiming.sampleBounds(ranges, [t])
    }));
    function trace(group, key, toY, color) {
      const curve = [], upper = [], lower = [];
      function add(px, value, bounds) {
        const point = v => `${px.toFixed(2)},${toY(v).toFixed(2)}`;
        curve.push(point(value));
        lower.push(point(bounds[0]));
        upper.push(point(bounds[1]));
      }
      // Before the ideal step, assume equilibrium. Keep both limits at t = 0
      // so the voltage step and current jump are vertical even at high zoom.
      if (sourceHeight) for (const px of [left, zero]) {
        if (key === "current") add(px, 0, [0, 0]);
        else add(px, state.initial, ranges.initial);
      }
      if (key === "source") {
        for (const px of [zero, right]) add(px, state.source, ranges.source);
      } else {
        for (const { px, values, bounds } of response) add(px, values[key], bounds[key]);
      }
      svg(group, "polygon", { points: [...upper, ...lower.reverse()].join(" "), fill: color, opacity: 0.2 });
      svg(group, "polyline", { points: curve.join(" "), stroke: color, "stroke-width": 2.5, fill: "none" });
    }

    function drawSourceChart(sourceTop) {
      const panel = svg(artwork, "g", { "data-source-chart": "" });
      const upper = sourceTop + 44, base = sourceTop + sourceHeight - 33;
      svg(panel, "rect", { x: margin, y: sourceTop, width: inner, height: sourceHeight, rx: 10, fill: "#142535" });
      svg(panel, "desc", {}, get("sourceAssumption").textContent);
      fit(label(panel, width / 2, sourceTop + 25, isV ? "Source voltage and current" : "Source and capacitor voltages",
        16, "#eaf6ff", { "text-anchor": "middle" }), inner - 12);
      timeGrid(panel, upper, base);
      const samplePoints = [], readouts = [];
      function lane(key, name, a, b, bounds, unit, color, sample, text) {
        const group = svg(panel, "g", { "data-source-signal": key });
        const axis = scale(bounds, b, b - a);
        for (const row of [a, (a + b) / 2, b]) grid(group, left, row, right, row);
        for (const [row, caption] of [[a, format(axis.hi, unit)], [b, format(axis.lo, unit)], [(a + b) / 2, name]]) {
          const title = caption === name;
          fit(label(group, left - 8, row + 4, caption, title ? 13 : 12, title ? color : muted,
            { "text-anchor": "end" }), left - margin - 9);
        }
        trace(group, key, axis.y, color);
        samplePoints.push(axis.y(sample));
        const settled = axis.y(key === "current" ? 0 : state.source);
        const stacked = key === "voltage" && right - zero < 148;
        const baseline = settled > (a + b) / 2 ? a + 17 : b - (stacked ? 23 : 9);
        const readout = label(group, 0, baseline, stacked ? "Sample " : text, 13, color, { "text-anchor": "end", "paint-order": "stroke",
          stroke: "#142535", "stroke-width": 4, "stroke-linejoin": "round" });
        if (stacked) svg(readout, "tspan", { x: 0, dy: 14 }, format(sample, unit));
        else fit(readout, right - zero - 12);
        const length = readout.getBBox().width;
        const end = right - sampleX < length + 12 && sampleX - zero > length + 14 ? sampleX - 8 : right - 6;
        readout.setAttribute("transform", `translate(${end} 0)`);
        readouts.push(readout);
      }
      lane("source", "VSOURCE", upper, sourceTop + 103, voltageBounds, "V", net, state.source,
        format(state.initial, "V") + " → " + format(state.source, "V"));
      if (isV) lane("current", "I(R1)", sourceTop + 122, base, ranges.initialCurrent, "A", known, result.current,
        "I(0+) = " + format(result.initialCurrent, "A"));
      else lane("voltage", "VCAP", sourceTop + 122, base, voltageBounds, "V", net, result.voltage,
        "Sample " + format(result.voltage, "V"));
      sampleCursor(panel, upper, base, samplePoints);
      panel.append(...readouts);
      sampleSurface(panel, upper, base, "data-source-hit");
    }

    if (sourceHeight) drawSourceChart(top - sourceHeight - 12);
    const host = svg(artwork, "g", { "data-curve": plot });
    svg(host, "rect", { x: margin, y: top, width: inner, height: plotHeight(width), rx: 10, fill: "#142535" });
    const plotName = isV ? "Capacitor voltage" : "Capacitor current";
    function control(id, cx, cy, w, caption, title) {
      const group = svg(host, "g", { id, role: "button", tabindex: 0, "aria-haspopup": "menu", "aria-controls": "plotMenu",
        "aria-expanded": "false", "aria-label": caption + " · Choose plot", "data-chart-control": "" });
      const action = svg(group, "g", { "data-editor-only": "" });
      svg(action, "rect", { x: cx - w / 2, y: cy - 22, width: w, height: 44, fill: "transparent" });
      svg(action, "rect", { x: cx - w / 2, y: cy - (title ? 15 : 11), width: w, height: title ? 30 : 22,
        rx: 4, fill: "#1e3547", stroke: "#6a8ca5", "data-axis-edit-surface": "" });
      svg(action, "path", { d: `M${cx + w / 2 - 16} ${cy - 2}l4 4 4 -4`, stroke: "#c6e3ff", fill: "none", "stroke-width": 1.5 });
      const text = label(group, cx, cy + (title ? 5 : 4), caption, title ? 16 : 11, title ? "#eaf6ff" : "#c6e3ff",
        { "text-anchor": "middle", [title ? "data-chart-title" : "data-axis-label"]: "" });
      fit(text, w - 38);
      bindPlotControl(group);
    }
    const axisY = top + (compact ? 67 : 23), titleWidth = Math.min(286, inner - 18);
    control("chartTitle", width / 2, top + 23, titleWidth, plotName + (isV ? " · VCAP(t)" : " · I(t)"), true);
    control("chartAxis", margin + 68, axisY, 116, isV ? "Voltage (V)" : "Current (A)", false);
    label(host, (left + right) / 2, bottom + 42, "Time (s)", 11, "#c6e3ff",
      { "text-anchor": "middle", "data-axis-label": "time" });
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4;
      grid(host, left, y(v), right, y(v));
      fit(label(host, left - 8, y(v) + 4, format(v, unit), 12, muted, { "text-anchor": "end" }), left - margin - 9);
    }
    timeGrid(host, bottom - h, bottom);
    if (showThreshold) {
      const band = ranges[thresholdKey(state)];
      const low = Math.max(lo, sign === 1 ? band[0] : -band[1]);
      const high = Math.min(hi, sign === 1 ? band[1] : -band[0]);
      if (high > low) svg(host, "rect", { x: left, y: y(high), width: right - left, height: y(low) - y(high),
        fill: "#ffd083", opacity: 0.13, "data-threshold-window": "" });
    }
    trace(host, plot, y, accent);
    const thresholdY = showThreshold && threshold >= lo && threshold <= hi ? y(threshold) : null;
    const crossingX = thresholdY !== null && positive(delay) ? x(delay) : null;
    if (thresholdY !== null) {
      svg(host, "line", { x1: left, x2: right, y1: thresholdY, y2: thresholdY, stroke: "#ffd083", "stroke-dasharray": "6 5" });
    } else if (showThreshold) {
      // Use the free end of the header so an off-scale limit cannot obscure the trace.
      const abovePlot = threshold > hi, direction = abovePlot ? "above" : "below";
      const value = format(threshold, unit), name = "Threshold " + value;
      const badge = svg(host, "g", { "data-offscale-threshold": direction, role: "img",
        "aria-label": name + " " + direction + " chart range" });
      const end = width - margin - 10, color = "#ffd083";
      const available = (compact ? inner - 146 : (inner - titleWidth) / 2 - 20) - 28;
      const text = label(badge, end - 7, axisY + 4, name, 13, color, { "text-anchor": "end" });
      const stacked = text.getComputedTextLength() > available;
      if (stacked) {
        text.textContent = "Threshold ";
        text.setAttribute("y", axisY - 2);
        svg(text, "tspan", { x: end - 7, dy: 14 }, value);
        const lineWidth = text.getBBox().width;
        if (lineWidth > available) text.setAttribute("font-size", 13 * available / lineWidth);
      }
      const start = end - text.getBBox().width - 28;
      const background = svg(badge, "rect", { x: start, y: axisY - (stacked ? 18 : 12),
        width: end - start, height: stacked ? 36 : 24, rx: 5, fill: "#44331c", stroke: color });
      badge.prepend(background);
      svg(badge, "path", { d: abovePlot ? "M-5 4L0 -4L5 4Z" : "M-5 -4L0 4L5 -4Z", fill: color,
        transform: `translate(${start + 11} ${axisY})` });
    }
    if (crossingX !== null) {
      const crossing = svg(host, "g", { "data-crossing": "", fill: "#ffd083" });
      svg(crossing, "line", { x1: crossingX, x2: crossingX, y1: thresholdY, y2: bottom, stroke: "#ffd083", "stroke-dasharray": "6 5" });
      svg(crossing, "circle", { cx: crossingX, cy: thresholdY, r: 4 });
      svg(crossing, "path", { d: `M${crossingX} ${bottom}l-4 6h8Z` });
    }
    sampleCursor(host, bottom - h, bottom, [y(result[plot])]);

    const traceY = px => px < zero ? y(isV ? state.initial : 0)
      : y(RCTiming.sample(state.resistors[0].value, state.capacitance, state.source, state.initial, timeAt(px))[plot]);
    function caption(key, text, color) {
      const node = label(host, 0, 0, text, 13, color, { "data-guide-label": key,
        "paint-order": "stroke", stroke: "#142535", "stroke-width": 4, "stroke-linejoin": "round" });
      fit(node, right - left - 12);
      return node;
    }
    const crossesTrace = (x1, x2, baseline) => {
      const a = traceY(x1), b = traceY(x2);
      const peak = !isV && x1 < zero && x2 >= zero ? y(result.initialCurrent) : a;
      return Math.min(a, b, peak) < baseline + 6 && Math.max(a, b, peak) > baseline - 14;
    };
    const placed = [];
    if (thresholdY !== null) {
      const text = caption("threshold", "Threshold " + format(threshold, unit), "#ffd083");
      const end = right - 6, start = end - text.getComputedTextLength();
      const positions = [thresholdY - 8, thresholdY + 18].filter(v => v >= bottom - h + 14 && v <= bottom - 6);
      const baseline = positions.find(v => !crossesTrace(start, end, v)) ?? positions[0];
      text.setAttribute("text-anchor", "end");
      text.setAttribute("x", end);
      text.setAttribute("y", baseline);
      placed.push({ start, end, baseline });
    }
    const rows = Array.from({ length: 7 }, (_, i) => bottom - 8 - 22 * i).filter(v =>
      thresholdY === null || v <= thresholdY - 7 || v >= thresholdY + 17);
    function timeCaption(key, name, value, color, cursor, other) {
      const node = caption(key, name + " " + value, color);
      // Align nearby readouts outside both cursors, even when the two times coincide.
      const near = other !== null && Math.abs(cursor - other) < 16;
      const after = (near ? Math.max(cursor, other) : cursor) + 8;
      function positions(length) {
        const before = (near ? Math.min(cursor, other) : cursor) - 8 - length;
        const starts = [after, before, after + 16, before - 16, after + 32, before - 32]
          .filter(v => v >= left + 6 && v + length <= right - 6);
        if (!starts.length) starts.push(cursor < (left + right) / 2 ? right - 6 - length : left + 6);
        return rows.flatMap(baseline => starts.map(start => ({ start, end: start + length, baseline })))
          .filter(pos => placed.every(p => Math.abs(pos.baseline - p.baseline) >= 20 || p.end + 8 <= pos.start || pos.end + 8 <= p.start));
      }
      const available = positions(node.getComputedTextLength());
      const clear = available.filter(p => !crossesTrace(p.start, p.end, p.baseline));
      let position = clear.find(p => other === null || other < p.start - 4 || other > p.end + 4) ?? clear[0] ?? available[0];
      // A steep edge can pass through every full-width label on a phone.
      if (!clear.length && compact) {
        const length = Math.max(node.getSubStringLength(0, name.length), node.getSubStringLength(name.length + 1, value.length));
        const free = positions(length).filter(p => !crossesTrace(p.start, p.end, p.baseline));
        const pair = free.find(p => free.some(q => q.start === p.start && q.baseline === p.baseline + 22));
        if (pair) {
          position = pair;
          node.textContent = name + " ";
          svg(node, "tspan", { x: pair.start, dy: 22 }, value);
          placed.push({ ...pair, baseline: pair.baseline + 22 });
        }
      }
      const { start, baseline } = position;
      node.setAttribute("x", start);
      node.setAttribute("y", baseline);
      placed.push(position);
    }
    timeCaption("sample", "Sample", format(state.sampleTime, "s"), "#d0acff", sampleX, crossingX);
    if (crossingX !== null) timeCaption("crossing", "Crossing", delayText(delay), "#ffd083", crossingX, sampleX);
    sampleSurface(host, bottom - h, bottom, "data-plot-hit");

    function sampleAt(time) {
      state.sampleTime = Number(Math.max(0, Math.min(1e12, stop, time)).toPrecision(5));
      drafts.delete(cards.sampleTime.q.input);
      refresh();
    }
    function sampleSurface(group, upper, base, attribute) {
      const hit = svg(group, "rect", { x: left, y: upper, width: right - left, height: base - upper, fill: "transparent",
        "data-editor-only": "", [attribute]: "", tabindex: 0, role: "slider",
        "aria-label": attribute === "data-source-hit" ? "Source chart sample time" : "Sample time",
        "aria-valuemin": 0, "aria-valuemax": Math.min(stop, 1e12), "aria-valuenow": state.sampleTime,
        "aria-valuetext": format(state.sampleTime, "s") });
      hit.addEventListener("click", event => {
        const box = hit.getBoundingClientRect();
        sampleAt(timeAt(left + (right - left) * (event.clientX - box.left) / box.width));
      });
      hit.addEventListener("keydown", event => {
        const step = stop / (event.shiftKey ? 10 : 100);
        const times = { ArrowLeft: state.sampleTime - step, ArrowDown: state.sampleTime - step,
          ArrowRight: state.sampleTime + step, ArrowUp: state.sampleTime + step, Home: 0, End: stop };
        if (!Object.hasOwn(times, event.key)) return;
        event.preventDefault();
        sampleAt(times[event.key]);
        schematic.querySelector(`[${attribute}]`).focus({ preventScroll: true });
      });
    }
  }

  function drawDelayStatement(x, y, width, narrow) {
    const findTime = state.find === "t", delay = findTime ? result.delay : state.target;
    const current = state.thresholdType === "current", sign = thresholdSign();
    const signal = current ? "I(R1)" : "V(C1)";
    const threshold = format(sign * state[thresholdKey(state)], current ? "A" : "V");
    // A condition can already hold at t = 0 without an equality crossing.
    const rising = current ? sign < 0 : state.mode === "charge";
    const comparison = delay === 0 ? (rising ? "≥" : "≤") : "=";
    const statement = label(artwork, x, y, `t(${signal} ${comparison} ${threshold}) = `, narrow ? 15 : 18, findTime ? calculated : known,
      { "text-anchor": "middle", "data-delay-statement": "" });
    svg(statement, "tspan", { "font-weight": 700 }, delayText(delay));
    fit(statement, width);
  }

  function draw(stresses) {
    const width = Math.max(254, viewport.clientWidth), narrow = width < 830;
    const margin = narrow ? 10 : Math.max(width < 900 ? 12 : 20, (width - 1120) / 2);
    const inner = width - 2 * margin, gap = 12;
    const boxes = {}, inverse = state.find !== "t", trip = thresholdKey(state);
    const byCurrent = state.thresholdType === "current";
    function field(key, x, y, width) {
      boxes[key] = { x, y, width, height: narrow ? (isThreshold(key) ? 164 : 148) : 124 };
    }
    const partBox = (x, y, width) => ({ x, y, width, ...resistorCardLayout(width, narrow) });
    let tilesTop, circuit, divider, rBox, cBox;
    const timingGroups = [];
    function timingGroup(key, x, y, width) {
      const sample = key === "sampleTime";
      const name = sample ? "RANDOM SAMPLE TIME" : "DELAY VARIABLES";
      const lines = sample ? (byCurrent ? ["V(R1) = VSOURCE − VCAP"]
        : ["Pick any time to read", "VCAP and current."])
        : [byCurrent ? "Set the |I| limit" : "Set the VCAP threshold",
          inverse ? "and delay to size " + (state.find === "r" ? "R1." : "C1.") : "to find the delay."];
      timingGroups.push({ key, x, y, width, name, lines, color: sample ? "#d0acff" : "#ffd083" });
    }
    if (narrow) {
      const x = Math.round(width / 2) - Math.min(52, Math.round(inner * .15));
      const tipY = 190;
      circuit = { x, tipY, resistorY: tipY + 76, junctionY: tipY + 133, capY: tipY + 174, terminal: Math.min(x + 160, width - margin - 12) };
      const pairWidth = inner >= 392 ? (inner - gap) / 2 : inner;
      let y = circuit.capY + 84;
      field("source", margin, y, pairWidth);
      if (pairWidth === inner) y += 148 + gap;
      field("initial", width - margin - pairWidth, y, pairWidth);
      y += 148 + gap;
      const partWidth = inner >= 470 ? pairWidth : inner;
      rBox = partBox(margin, y, partWidth);
      if (partWidth === inner) y += rBox.height + gap;
      cBox = partBox(width - margin - partWidth, y, partWidth);
      cBox.height += 52;
      cBox.stressTop += 52;
      y += cBox.height + 20;
      divider = y;
      y += 86;
      const sideBySide = !inverse && pairWidth < inner;
      timingGroup("threshold", margin, y, sideBySide ? pairWidth : inner);
      field(trip, margin, y, pairWidth);
      if (inverse) {
        if (pairWidth === inner) y += boxes[trip].height + gap;
        field("target", width - margin - pairWidth, y, pairWidth);
      }
      if (!sideBySide) y += (inverse && pairWidth === inner ? boxes.target.height : boxes[trip].height) + 84;
      const sampleWidth = sideBySide ? pairWidth : inner;
      timingGroup("sampleTime", width - margin - sampleWidth, y, sampleWidth);
      field("sampleTime", width - margin - sampleWidth, y, sampleWidth);
      tilesTop = y + (sideBySide ? boxes[trip].height : boxes.sampleTime.height) + 16;
    } else {
      const timingWidth = Math.min(232, inner - 616);
      const right = width - margin - timingWidth;
      divider = right - 18;
      timingGroup("threshold", right, 206, timingWidth);
      field(trip, right, 206, timingWidth);
      if (inverse) field("target", right, 342, timingWidth);
      const sampleTop = inverse ? 552 : 416;
      timingGroup("sampleTime", right, sampleTop, timingWidth);
      field("sampleTime", right, sampleTop, timingWidth);
      tilesTop = sampleTop + 124 + 18;
      circuit = fullCircuitLayout(margin, divider - 18, 160, tilesTop - 18);
      boxes.source = circuit.source;
      boxes.initial = circuit.initial;
      rBox = circuit.resistor;
      cBox = circuit.capacitor;
    }
    const tileColumns = inner >= 928 ? 4 : inner >= 432 ? 2 : 1;
    const tileWidth = (inner - (tileColumns - 1) * gap) / tileColumns;
    const tileHeights = tileColumns === 1 ? [136, 136, 94, 136] : Array(4 / tileColumns).fill(136);
    const tileY = row => tileHeights.slice(0, row).reduce((y, height) => y + height + gap, tilesTop);
    const keyTop = tileY(tileHeights.length) + 2, ruleY = keyTop + 50;
    const sourceHeight = sourceToggle.checked ? 212 : 0;
    const plotTop = ruleY + 22 + (sourceHeight ? sourceHeight + gap : 0);
    const height = plotTop + plotHeight(width) + 16;
    closePlotMenu();
    const focusedTitle = document.activeElement?.id === "schematicTitle";
    artwork.replaceChildren();
    schematic.setAttribute("viewBox", `0 0 ${width} ${height}`);
    schematic.setAttribute("width", width);
    schematic.setAttribute("height", height);
    schematic.toggleAttribute("data-compact", narrow);
    schematic.setAttribute("aria-label", `${title()} · ${modeName(state)} · ${state.thresholdType} threshold delay ${delayText(result.delay)}`);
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

    drawDelayStatement(narrow ? width / 2 : circuit.x, narrow ? 144 : 150,
      narrow ? inner - 4 : divider - margin - 36, narrow);
    if (narrow) {
      wire(artwork, margin, divider, width - margin, divider, "#39586f");
    } else {
      wire(artwork, divider, 136, divider, tilesTop - 18, "#39586f");
    }
    for (const { key, x, y, width, name, color, lines } of timingGroups) {
      const caption = label(artwork, x, y - 54, name, 17, color, { "data-timing-group": key, "font-weight": 700 });
      fit(caption, width);
      const start = x + caption.getComputedTextLength() + 9;
      if (start < x + width - 8) wire(artwork, start, y - 59, x + width, y - 59, color);
      lines.forEach((line, i) => fit(label(artwork, x, y - 32 + i * 18, line, 14, "#c6d7e5"), width));
      if (key === "sampleTime" && byCurrent) {
        fit(label(artwork, x, y - 14, "I(R1) at sample = " + format(result.current, "A"), 14, color,
          { "data-sample-current": "" }), width);
      }
    }
    cards.target.host.style.display = inverse ? "" : "none";
    for (const key of ["threshold", "currentThreshold"]) cards[key].host.style.display = key === trip ? "" : "none";
    if (thresholdType.parentNode !== cards[trip].body) cards[trip].body.prepend(thresholdType);
    thresholdType.value = state.thresholdType;
    for (const [key, box] of Object.entries(boxes)) {
      const [name, , units] = fields[key];
      position(cards[key].host, box.x, box.y, box.width, box.height);
      exportSupplyCard(name, format(state[key], units.at(-1)), toleranceText(key), box, narrow);
    }
    for (const [field, box] of [[resistorCards[0], rBox], [capCard, cBox]]) {
      position(field.host, box.x, box.y, box.width, box.height);
      field.body.toggleAttribute("data-compact-card", box.compact);
      field.body.toggleAttribute("data-stacked-meta", box.stackedMeta);
      field.body.toggleAttribute("data-stacked-stress", box.stackedStress);
      for (const [name, property] of [["inset", "inset"], ["row-height", "controlHeight"], ["value-top", "valueTop"],
        ["meta-top", "metaTop"], ["meta-gap", "metaGap"], ["stress-top", "stressTop"]]) {
        field.body.style.setProperty(`--card-${name}`, `${box[property]}px`);
      }
    }
    exportPartCard("R1", state.resistors[0], stresses[0], rBox);
    exportPartCard("C1", { ...state.capacitor, value: state.capacitance, tolerance: state.capacitanceTolerance },
      { v: capacitorStress(), failed: above(capacitorStress(), 100) }, cBox);
    drawCircuit(circuit, narrow, stresses[0].failed);
    const { ranges } = result;
    const tiles = [
      ["source", "VSOURCE", "#75d5ff", "#12354b", [
        { key: "initial", name: "VCAP(0)", value: state.initial, bounds: ranges.initial, unit: "V" },
        { key: "source", name: "Step to", value: state.source, bounds: ranges.source, unit: "V" }
      ]],
      ["network", "RC NETWORK", "#81e6b8", "#143d35", [
        { key: "r", name: "R1", value: state.resistors[0].value, bounds: ranges.r, unit: "Ω" },
        { key: "capacitance", name: "C1", value: state.capacitance, bounds: ranges.capacitance, unit: "F" }
      ]],
      ["timing", "TIME DELAY", "#ffd083", "#44331c", [{ key: "delay", value: result.delay, bounds: ranges.delay, unit: "s" }]],
      ["sample", "RANDOM SAMPLE", "#d0acff", "#2c2348", [
        { key: "voltage", name: "VCAP", value: result.voltage, bounds: ranges.voltage, unit: "V" },
        byCurrent ? { key: "resistorVoltage", name: "V(R1)", value: result.resistorVoltage, bounds: ranges.resistorVoltage, unit: "V" }
          : { key: "current", name: "I", value: result.current, bounds: ranges.current, unit: "A" }
      ]]
    ];
    tiles.forEach(([key, caption, accent, fill, readings], index) => {
      const column = index % tileColumns, row = Math.floor(index / tileColumns);
      const x = margin + column * (tileWidth + gap), y = tileY(row);
      const height = tileHeights[row];
      const paired = readings.length > 1, start = x + 12, end = x + tileWidth - 12;
      const tile = svg(artwork, "g", { "data-operating-point": key });
      svg(tile, "rect", { x, y, width: tileWidth, height, rx: 8, fill });
      svg(tile, "rect", { x, y: y + 8, width: 4, height: height - 16, rx: 2, fill: accent });
      const heading = label(tile, start, y + 21, caption, 16, accent);
      if (key === "network") {
        fit(heading, (end - start) * 0.53);
        fit(label(tile, end, y + 21, "τ " + format(result.tau, "s"), 13, accent,
          { "text-anchor": "end", "data-operating-value": "tau" }), end - start - heading.getComputedTextLength() - 8);
      }
      readings.forEach(({ key, name, value, bounds, unit }, index) => {
        const valueY = y + (paired ? 48 + index * 53 : height / 2 + 8);
        if (name) label(tile, start, valueY, name, 15, accent);
        fit(label(tile, end, valueY, key === "delay" ? delayText(value) : format(value, unit), paired ? 22 : narrow ? 25 : 30, accent,
          { "text-anchor": "end", "font-weight": 700, "data-operating-value": key }), end - start - (name ? 70 : 0));
        const boundsY = valueY + (paired ? 20 : 24);
        fit(label(tile, end, boundsY, key === "delay" ? delayRange(bounds) : formatRange(bounds, unit), 14, accent,
          { "text-anchor": "end", "data-operating-range": key }), end - start);
      });
    });
    const direction = modeName(state), relation = state.mode === "charge" ? "≥" : "≤";
    const limit = byCurrent ? "|I| ≤ " + format(state.currentThreshold, "A") : `VCAP ${relation} ${format(state.threshold, "V")}`;
    const condition = inner < 432 ? solveLabels[state.find] : `${direction} · ${limit}`;
    const keys = svg(artwork, "g", { "data-schematic-keys": "" });
    fit(label(keys, width - margin, keyTop + 19, condition, 14, muted, { "text-anchor": "end" }), inner - 207);
    for (const [x, width, text, color, fill] of [[margin, 79, "Known", known, "#173b31"], [margin + 87, 112, "Calculated", calculated, "#462b32"]]) {
      svg(keys, "rect", { x, y: keyTop, width, height: 28, rx: 8, fill });
      label(keys, x + 10, keyTop + 19, text, 14, color);
    }
    svg(artwork, "line", { x1: margin, x2: width - margin, y1: ruleY, y2: ruleY, stroke: "#39586f", "data-chart-divider": "" });
    position(sourceOption, width - margin - 138, ruleY - 22, 138, 44);
    drawPlots(width, plotTop, margin, sourceHeight);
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

  const activeResistors = () => state.resistors;
  function stressReadings() {
    return activeResistors().map((part, index) => {
      const rating = partRating(index), voltage = result.drop, power = voltage ** 2 / part.value;
      const powerLimit = powerAllowance(rating.power, state.powerLimit), voltageLimit = rating.voltage * state.voltageLimit / 100;
      const p = power === 0 ? 0 : 100 * power / powerLimit, v = 100 * voltage / voltageLimit;
      const catalogPart = rating.mpn ? rating : exactResistorPart(part);
      return { voltage, power, powerLimit, voltageLimit, p, v, rating, catalogPart, failed: above(p, 100) || above(v, 100) };
    });
  }

  function sampleStatus() {
    const status = { met: "Threshold met", missed: "Threshold not met", uncertain: "Threshold uncertain" }[result.sampleState];
    return "At " + format(state.sampleTime, "s") + " " + toleranceText("sampleTime") + ", " + status.toLowerCase() + ".";
  }

  function environmentFields(snapshot) {
    const env = snapshot.environment ?? starts.environment;
    return [
      { id: "ambient", label: "Ambient range", value: ambientText(env.ambient) },
      { id: "tcr", label: "R1 TCR allowance", value: env.tcr + " ppm/°C" },
      ...[["cTemperature", "C1 temperature drift"], ["rAging", "R1 aging"], ["cAging", "C1 aging"],
        ["rRadiation", "R1 radiation"], ["cRadiation", "C1 radiation"]].map(([id, label]) => ({ id, label, value: driftText(env[id]) }))
    ];
  }

  function targetStatus() {
    const { delay, target } = result.ranges;
    if (delay[0] === Infinity || above(delay[0], target[1]) || below(delay[1], target[0])) {
      return { status: "fail", text: "Outside target window." };
    }
    if (Number.isFinite(delay[1]) && !below(delay[0], target[0]) && !above(delay[1], target[1])) {
      return { status: "pass", text: "Meets target across all tolerances." };
    }
    return { status: "risk", text: "Only some combinations meet the target." };
  }

  // Sampling observes the waveform. It does not impose a timing requirement.
  function delayAssessment(stress, resistorRisk, target) {
    const [earliest, latest] = result.ranges.delay;
    if (!result.directionValid) return ["fail", "Check step direction"];
    if (result.delay === Infinity) return ["fail", "Check threshold"];
    if (stress.failed) return ["fail", "R1 limit exceeded"];
    if (above(capacitorStress(), 100)) return ["fail", "C1 limit exceeded"];
    if (target?.status === "fail") return ["fail", ""];
    if (latest === Infinity) return ["risk", ""]; // The delay range already flags this.
    if (earliest === 0) return ["risk", result.delay === 0 ? "No delay at startup" : "Delay can be zero"];
    if (resistorRisk) return ["risk", "R1 limit at risk"];
    if (above(capacitorStress(true), 100)) return ["risk", "C1 limit at risk"];
    return target ? [target.status, ""] : ["pass", "Crossing guaranteed"];
  }

  function operatingRows(stress) {
    const { ranges } = result, r = state.resistors[0];
    const rows = [
      ["Mode", modeName(state)], ["Resistance", `${format(r.value, "Ω")} ±${r.tolerance}%`],
      ["Resistance range", formatRange(ranges.r, "Ω")]
    ];
    for (const [key, [name, , units]] of Object.entries(fields)) {
      if (key === "target" && state.find === "t") continue;
      if (isThreshold(key) && key !== thresholdKey(state)) continue;
      const unit = units.at(-1);
      rows.push([name, format(state[key], unit) + " " + toleranceText(key)], [name + " range", formatRange(ranges[key], unit)]);
    }
    rows.push(...environmentFields(state).map(({ label, value }) => [label, value]),
      ["R1 thermal estimate", get("thermalEstimate").textContent],
      ["Time constant τ", format(result.tau, "s")], ["τ range", formatRange(ranges.tau, "s")],
      ["Time delay", delayText(result.delay)], ["Earliest", delayText(ranges.delay[0])],
      ["Latest", delayText(ranges.delay[1])], ["Random sample", sampleStatus()]);
    if (state.find !== "t") rows.push(["Delay check", targetStatus().text]);
    for (const [key, label, unit] of [["voltage", "VCAP(t)", "V"], ["current", "I(t)", "A"],
      ["resistorVoltage", "V(R1) at sample", "V"], ["initialCurrent", "I(0)", "A"]]) {
      rows.push([label, format(result[key], unit)], [label + " range", formatRange(ranges[key], unit)]);
    }
    rows.push(["R1 reference", stress.rating.mpn || (family() ? "TNPW " + r.footprint : "Unassessed")],
      ["Power rating", format(stress.rating.power, "W")], ["Power limit", format(stress.powerLimit, "W") + " (setting " + state.powerLimit + "%)"],
      ["Voltage rating", format(stress.rating.voltage, "V")], ["Voltage limit", format(stress.voltageLimit, "V") + " (" + state.voltageLimit + "%)"],
      ["R1 initial power", format(result.peakPower, "W")], ["R1 worst initial power", format(result.maxPower, "W")],
      ["R1 initial drop", format(result.drop, "V")], ["R1 worst initial drop", format(result.maxDrop, "V")],
      ["Nominal Pstress", percent(stress.p)], ["Nominal Vstress", percent(stress.v)],
      ["Worst Pstress", percent(result.maxPower === 0 ? 0 : 100 * result.maxPower / stress.powerLimit)], ["Worst Vstress", percent(100 * result.maxDrop / stress.voltageLimit)]);
    const cap = state.capacitor;
    rows.push(["C1 selection", cap.family.toUpperCase() + " · X7R · " + cap.footprint],
      ["C1 rated voltage", format(cap.voltage, "V")],
      ["C1 voltage limit", format(capacitorLimit(), "V") + " (" + cap.voltageLimit + "% of rating)"],
      ["C1 nominal Vstress", percent(capacitorStress())],
      ["C1 worst Vstress", percent(capacitorStress(true))]);
    return rows;
  }

  const bomHeader = ["REF DES", "QTY", "VALUE", "TOLERANCE", "FOOTPRINT", "PN", "DESCRIPTION", "PSTRESS", "VSTRESS", "PART STATUS"];
  let bom = [];

  function renderReports(stresses) {
    const table = get("characteristicsTable").tBodies[0];
    table.replaceChildren();
    for (const [name, value] of operatingRows(stresses[0])) {
      const row = table.insertRow(), heading = put(row, "th", "", name);
      heading.scope = "row";
      row.insertCell().textContent = value;
    }
    const data = activeResistors().map((part, index) => {
      const { p, v, rating, catalogPart } = stresses[index], value = format(part.value, "Ω"), tol = `±${part.tolerance}%`;
      const { mpn, tcrPpm } = catalogPart ?? {};
      return [`R${index + 1}`, "1", value, tol, `R${part.footprint}`, mpn ?? "—",
        `Resistor, ${value}, ${tol}, ${part.footprint}${Number.isFinite(tcrPpm) ? `, ${tcrPpm} ppm/C` : ""}`,
        percent(p), percent(v), rating.mpn ? "Applied" : mpn ? "Exact-value match" : "Unassigned"];
    });
    const cap = format(state.capacitance, "F"), tol = toleranceText("capacitance");
    const { family: series, voltage, footprint, mpn } = state.capacitor, capacitor = selectedCap();
    data.push(["C1", "1", cap, tol, "C" + footprint, capacitor?.mpn ?? "—",
      `Capacitor, ${cap}, ${tol}, ${footprint}, ${voltage} V, X7R, ${series.toUpperCase()}`,
      "—", percent(capacitorStress()), mpn ? "Applied" : capacitor ? "Exact-value match" : "Unassigned"]);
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

  function capacitorPeak(worst = false) {
    const voltages = worst ? [...result.ranges.initial, ...result.ranges.source] : [state.initial, state.source];
    return Math.max(...voltages.map(Math.abs));
  }

  function capacitorLimit(percentage = state.capacitor.voltageLimit) {
    return state.capacitor.voltage * percentage / 100;
  }

  function capacitorStress(worst = false) {
    return 100 * capacitorPeak(worst) / capacitorLimit();
  }

  function updateCapacitor() {
    const cap = state.capacitor, part = selectedCap(), stress = capacitorStress();
    if (cap.mpn && cap.mpn !== part?.mpn) delete cap.mpn;
    capPercent.textContent = percent(stress);
    capPercent.style.color = stressColor(stress);
    capDerating.textContent = cap.voltageLimit < 100 ? cap.voltageLimit + "% of rating" : "";
    capStress.title = `C1 voltage limit · ${format(capacitorLimit(), "V")} (${cap.voltageLimit}% of rating). Select to edit.`;
    capStress.setAttribute("aria-label", `C1 Vstress ${percent(stress)}. ${capStress.title}`);
    capFailure.title = "Nominal capacitor voltage exceeds the design limit";
    capFailure.hidden = !above(stress, 100);
    const worst = capacitorPeak(true), limit = capacitorLimit();
    setPrompt("capacitorPrompt", above(stress, 100) ? "C1 voltage limit exceeded" : "C1 voltage limit at risk",
      above(worst, limit) ? `C1 can reach ${format(worst, "V")}, above the ${format(limit, "V")} design limit (${cap.voltageLimit}% of rating). Select a higher voltage rating or reduce the applied voltage.` : "");
    let note = "";
    if (!capacitorCatalog) note = "Capacitor catalog unavailable. Check C1 against the manufacturer’s ratings.";
    else if (!part) {
      const [nearest] = capacitorCatalog.nearest(cap, state.capacitance, state.capacitanceTolerance, 1);
      const spec = `${cap.family.toUpperCase()} ${cap.footprint}, ${cap.voltage} V`;
      note = `C1 at ${format(state.capacitance, "F")} ${toleranceText("capacitance")} has no exact match in ${spec}. `;
      note += nearest ? `Nearest is ${format(nearest.value, "F")} ±${nearest.tolerance}%.` : "Choose a supported tolerance of 5%, 10% or 20%.";
    }
    setPrompt("capacitorCatalogPrompt", capacitorCatalog ? "No exact catalog match" : "C1 catalog", note);
  }

  function solvePart() {
    get("branchLabel").hidden = true;
    if (state.find === "t") return "";
    const isR = state.find === "r";
    let solutions;
    if (state.thresholdType === "current") {
      if (!state.currentThreshold || state.source === state.initial) return "Use a nonzero voltage step and a positive current threshold.";
      if (isR) {
        solutions = RCTiming.currentResistors(state);
        if (!solutions.values.length) return "Maximum delay is " + delayText(solutions.maximum) + ". Reduce the delay or current threshold, or increase C1.";
        if (solutions.values.length === 2) {
          const names = solutions.values.map((value, i) => (i ? "High" : "Low") + " · " +
            (validValue("resistance-1", value) ? format(value, "Ω") : "out of range"));
          options(branch, ["lower", "upper"], names);
          branch.value = state.resistanceBranch;
          get("branchLabel").hidden = false;
        }
      } else if (state.currentThreshold >= Math.abs(state.source - state.initial) / state.resistors[0].value) {
        return "Current already meets the limit. For a positive delay, set the threshold below |I(0)|.";
      }
    } else if (!positive(RCTiming.delay(state.mode, 1, state.source, state.initial, state.threshold))) {
      return "A positive delay requires a threshold strictly between VCAP(0) and VSOURCE in the selected direction.";
    }
    const value = RCTiming.size(state, solutions);
    if (!validValue(isR ? "resistance-1" : "capacitance", value)) {
      return "The calculated component is outside the supported range. Adjust the delay or the other component.";
    }
    if (isR) updateResistor(0, { value });
    else state.capacitance = value;
    return "";
  }
  function updatePartEditor(field, solved) {
    const { input, select } = field.q;
    input.readOnly = solved;
    input.title = solved ? "Calculated value · select to see nearby catalog values" : "";
    select.disabled = solved;
    field.body.toggleAttribute("data-calculated", solved);
    if (solved) {
      const value = field === capCard ? state.capacitance : state.resistors[0].value;
      input.value = solvable ? Number((value / scales[select.value]).toPrecision(6)) : "—";
    }
  }

  function updateSummary(stresses) {
    const { ranges, delay } = result;
    get("delayResult").textContent = delay === 0 ? "Already met" : delayText(delay);
    const solution = get("solution");
    solution.hidden = state.find === "t";
    solution.textContent = state.find === "r" ? "R1 = " + format(state.resistors[0].value, "Ω") : "C1 = " + format(state.capacitance, "F");
    get("delayLimits").textContent = ranges.delay[0] === Infinity ? "" : delayRange(ranges.delay);
    get("sampleStatus").textContent = sampleStatus();
    get("sampleStatus").dataset.state = result.sampleState;
    const check = get("delayCheck"), target = state.find === "t" ? null : targetStatus();
    check.hidden = !target;
    if (target) {
      check.textContent = formatRange(ranges.target, "s") + " · " + target.text;
      check.dataset.status = target.status;
    }
    let warning = "";
    if (!result.directionValid) warning = "Switch mode or adjust VSOURCE and VCAP(0) to match the step direction.";
    else if (ranges.delay[1] === Infinity && state.thresholdType === "current") {
      warning = "Keep the minimum current threshold above zero for a finite delay.";
    }
    else if (ranges.delay[1] === Infinity) warning = state.mode === "charge"
      ? "Keep the lowest VSOURCE above the highest threshold for a guaranteed rise."
      : "Keep the highest VSOURCE below the lowest threshold for a guaranteed fall.";
    setPrompt("timingPrompt", !result.directionValid ? "Check direction" : "No guaranteed crossing", warning);
    const stress = stresses[0], issues = [];
    if (stress.powerLimit === 0 && result.maxPower > 0) issues.push("R1 has no continuous power allowance at this maximum ambient temperature. Reduce the temperature or choose a suitable resistor and check pulse capability.");
    else if (above(result.maxPower, stress.powerLimit)) issues.push(`R1 can reach ${format(result.maxPower, "W")} at startup, above its ${format(stress.powerLimit, "W")} limit. Increase R1 or select a higher power rating. Check pulse capability.`);
    if (above(result.maxDrop, stress.voltageLimit)) issues.push(`R1 can reach ${format(result.maxDrop, "V")}. Reduce the step or choose a higher rating than ${format(stress.voltageLimit, "V")}.`);
    setPrompt("ratingsPrompt", stress.failed ? "DC limits exceeded" : "DC limits at risk", issues.join(" "));
    const [status, assessment] = delayAssessment(stress, issues.length > 0, target);
    get("delaySummary").dataset.status = status;
    get("delayAssessment").textContent = assessment;
    updateResistorCatalogPrompt(stresses);
    updateCapacitor();
  }

  function refresh(save = true) {
    const error = solvePart();
    solvable = !error;
    const resistance = environmentalResistance();
    result = RCTiming.solve(state, [resistance.min, resistance.max]);
    for (const key of environmentKeys) get(key).value = state.environment[key];
    get("tcr").disabled = state.environment.ambient === "off";
    get("thermalEstimate").textContent = get("tcr").disabled ? "R1 temperature drift off"
      : `R1 ±${Number(resistance.thermalPct.toPrecision(5))}% · ${resistance.tcrPpm} ppm/°C at ${resistance.referenceC}\u00a0°C`;
    const stresses = stressReadings(), invalid = !solvable || [...drafts].some(input => input.hasAttribute("aria-invalid"));
    if (error) get("calculationStatus").textContent = error;
    get("calculationStatus").hidden = !invalid;
    for (const button of modes) {
      const key = button.dataset.mode ? "mode" : "find";
      button.setAttribute("aria-pressed", String(state[key] === button.dataset[key]));
    }
    for (const card of Object.values(cards)) card.update();
    resistorCards.forEach((field, index) => {
      const part = state.resistors[index], stress = stresses[index];
      field.q.update();
      field.tolerance.update();
      field.footprint.value = part.footprint;
      field.failure.hidden = !stress?.failed;
      stressMetrics.forEach(([key], at) => {
        const value = stress?.[key], display = field.stats[at];
        display.textContent = display.title = percent(value);
        display.style.color = stressColor(value);
      });
    });
    updatePartEditor(resistorCards[0], state.find === "r");
    updatePartEditor(capCard, state.find === "c");
    draw(stresses);
    updateSummary(stresses);
    renderReports(stresses);
    get("characteristicsStatus").hidden = get("characteristicsFallback").hidden = true;
    if (invalid) {
      get("solution").hidden = true;
      get("delaySummary").dataset.status = "fail";
      get("delayAssessment").textContent = "";
      get("delayResult").textContent = "Check inputs";
      get("delayLimits").textContent = get("calculationStatus").textContent;
      delete get("sampleStatus").dataset.state;
      get("sampleStatus").textContent = solvable ? "Press Escape in the field to restore its last value." : "";
      get("delayCheck").hidden = true;
      if (!solvable) {
        for (const id of ["resistorCatalogPrompt", "capacitorCatalogPrompt", "ratingsPrompt", "timingPrompt", "capacitorPrompt"]) get(id).hidden = true;
        for (const stat of resistorCards[0].stats) stat.textContent = "—";
        resistorCards[0].failure.hidden = true;
      }
    }
    get("partsListRows").hidden = get("characteristicsTable").hidden = invalid;
    schematic.toggleAttribute("data-invalid", invalid);
    for (const id of ["ltspiceDownload", "markdownDownload", "downloadCircuit", "schematicFrameDownload", "copyPartsList", "copyCharacteristics"]) {
      get(id).disabled = invalid;
    }
    if (save && !invalid && !drafts.size) memory?.schedule();
  }

  for (const button of modes) button.addEventListener("click", () => {
    const { mode = state.mode, find = state.find } = button.dataset;
    if (state.mode === mode && state.find === find) return;
    const changeDirection = state.mode !== mode;
    hideSuggestions();
    state.mode = mode;
    state.find = find;
    if (find === "r") drafts.delete(resistorCards[0].q.input);
    if (find === "c") drafts.delete(capCard.q.input);
    if (find === "t") drafts.delete(cards.target.q.input);
    if (changeDirection && (mode === "charge" ? state.source < state.initial : state.source > state.initial)) {
      [state.source, state.initial] = [state.initial, state.source];
      [state.sourceTolerance, state.initialTolerance] = [state.initialTolerance, state.sourceTolerance];
      const { source, initial } = state.absolute;
      delete state.absolute.initial;
      delete state.absolute.source;
      if (source !== undefined) state.absolute.initial = source;
      if (initial !== undefined) state.absolute.source = initial;
    }
    refresh();
  });

  function copyTable(button, read, status, fallback, name) {
    get(button).addEventListener("click", async () => {
      const content = read().map(row => row.map(value => String(value).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\r\n") + "\r\n";
      try {
        await navigator.clipboard.writeText(content);
        get(status).textContent = name + " copied.";
        get(fallback).hidden = true;
      } catch (_) {
        get(fallback).value = content;
        get(fallback).hidden = false;
        get(fallback).select();
        get(status).textContent = "Copy the selected text.";
      }
      get(status).hidden = false;
    });
  }
  copyTable("copyPartsList", () => bom, "partsListStatus", "partsListCopyFallback", "BOM");
  copyTable("copyCharacteristics", () => operatingRows(stressReadings()[0]), "characteristicsStatus", "characteristicsFallback", "Characteristics");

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
    hideSuggestions();
    document.documentElement.style.setProperty("--nav-height", get("toolNav").offsetHeight + "px");
    get("viewToggle").hidden = viewport.parentElement.clientWidth >= 830;
    get("viewToggle").textContent = desktop ? "Fit to screen" : "Desktop view";
    get("viewToggle").setAttribute("aria-pressed", String(desktop));
    viewport.parentElement.classList.toggle("desktop-view", desktop);
    if (result) draw(stressReadings());
  }
  get("viewToggle").addEventListener("click", () => { desktop = !desktop; viewportChanged(); });
  let previousWidth;
  new ResizeObserver(() => {
    const width = viewport.parentElement.clientWidth;
    if (width !== previousWidth) { previousWidth = width; viewportChanged(); }
  }).observe(viewport.parentElement);

  const mdEscape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replaceAll("|", "\\|");
  function markdownTable(headers, rows) {
    return [headers, headers.map(() => "---"), ...rows].map(row => `| ${row.map(mdEscape).join(" | ")} |`).join("\n");
  }

  function markdownReport() {
    const source = build ? `[${build.commit}](https://github.com/miniPCB/minipcb.github.io/commit/${build.commit}), built ${build.builtAt}` : "Unpublished source";
    return [
      "# " + mdEscape(title()), "", "miniPCB.com · RC Timing · " + source, "", "Analyzed " + new Date().toISOString(), "",
      markdownTable(["Quantity", "Value"], operatingRows(stressReadings()[0])), "",
      "## Parts list", "", markdownTable(bomHeader, bom.slice(1)), "",
      ...[...document.querySelectorAll(".design-prompt:not([hidden])")].map(node => node.querySelector("p").textContent + "\n"),
      "## Model", "", ...[...get("modelNotes").querySelectorAll("p")].map(p => p.textContent + "\n")
    ].join("\n");
  }

  function ltspice(transient) {
    const r = state.resistors[0], { delay, tau } = result;
    const byCurrent = state.thresholdType === "current";
    const ascii = text => text.replace(/µ/g, "u").replace(/Ω/g, "ohm").replace(/±/g, "+/-").replace(/[^\x20-\x7e]|\\/g, " ");
    const number = n => Number(n.toPrecision(14)).toString();
    const capacitor = selectedCap();
    const drawing = [
      "WIRE 128 320 128 272", "WIRE 224 272 128 272", "WIRE 416 272 304 272", "WIRE 416 336 416 272",
      "WIRE 128 448 128 400", "WIRE 416 448 416 400", "WIRE 416 448 128 448",
      "FLAG 128 448 0", "FLAG 128 272 VSOURCE", "FLAG 416 272 VCAP",
      "SYMBOL voltage 128 304 R0", "WINDOW 123 0 0 Left 0", "WINDOW 39 0 0 Left 0", "SYMATTR InstName V1", "SYMATTR Value {Vfinal}",
      "SYMBOL res 208 288 R270", "WINDOW 0 64 56 VBottom 2", "WINDOW 3 -32 56 VTop 2", "SYMATTR InstName R1", "SYMATTR Value {Rval}",
      "SYMBOL cap 400 336 R0", "SYMATTR InstName C1", "SYMATTR Value {Cval}",
      "RECTANGLE Normal 64 208 544 496 2", "RECTANGLE Normal 576 208 1200 496 2",
      `TEXT 80 176 Left 2 ;${ascii(title())} | ${modesText[state.mode]}`,
      `TEXT 592 240 Left 2 ;${transient ? "Transient response" : "DC operating point and step calculations"}`,
      `TEXT 592 288 Left 1 !.param Vfinal=${number(state.source)} Vstart=${number(state.initial)}`,
      `TEXT 592 328 Left 1 !.param Rval=${number(r.value)} Cval=${number(state.capacitance)}`,
      `TEXT 592 368 Left 1 !.param ${byCurrent ? "Itrip" : "Vtrip"}=${number(state[thresholdKey(state)])} Tsamp=${number(state.sampleTime)}`,
      "TEXT 592 408 Left 1 !.param Tconst=Rval*Cval",
      `TEXT 592 460 Left 1 ;Nominal threshold delay = ${ascii(delayText(delay))}`,
      `TEXT 80 536 Left 1 ;R1 ${ascii(format(r.value, "Ω"))} +/-${r.tolerance}% ${r.footprint} ${ascii(r.mpn || "")}`,
      `TEXT 592 536 Left 1 ;C1 ${ascii(format(state.capacitance, "F"))} ${ascii(toleranceText("capacitance"))}  ${state.capacitor.voltage} V X7R  ${capacitor?.mpn ?? ""}`,
      "TEXT 80 576 Left 1 ;Run and open the SPICE Error Log for results. Positive current charges C1."
    ];
    const directives = [];
    if (transient) {
      const stop = Math.max(6 * tau, state.sampleTime * 1.1, positive(delay) ? delay * 1.2 : 0);
      directives.push(".options plotwinsize=0", ".ic V(VCAP)={Vstart}", `.tran 0 ${number(stop)} 0 ${number(stop / 4000)} uic`);
      if (state.sampleTime > 0) directives.push(".meas tran Sample_V FIND V(VCAP) AT={Tsamp}", ".meas tran Sample_A FIND I(R1) AT={Tsamp}");
      else directives.push(".meas tran Sample_V PARAM Vstart", ".meas tran Sample_A PARAM (Vfinal-Vstart)/Rval");
      if (byCurrent) directives.push(".meas tran Sample_R1_V PARAM Sample_A*Rval");
      if (positive(delay)) {
        const when = byCurrent ? (result.initialCurrent < 0 ? "I(R1)={-Itrip} RISE" : "I(R1)={Itrip} FALL")
          : "V(VCAP)={Vtrip} " + (state.mode === "charge" ? "RISE" : "FALL");
        directives.push(`.meas tran Delay_s WHEN ${when}=1`);
      }
      if (delay === 0) directives.push(".meas tran Delay_s PARAM 0");
    } else {
      directives.push(".op", ".meas op Final_V PARAM V(VCAP)", ".meas op Final_A PARAM I(R1)",
        ".meas op Tau_s PARAM Tconst", ".meas op Initial_A PARAM (Vfinal-Vstart)/Rval",
        ".meas op Sample_V PARAM Vfinal+(Vstart-Vfinal)*exp(-Tsamp/Tconst)",
        ".meas op Sample_A PARAM (Vfinal-Vstart)/Rval*exp(-Tsamp/Tconst)");
      if (byCurrent) directives.push(".meas op Sample_R1_V PARAM Sample_A*Rval");
      if (positive(delay)) directives.push(byCurrent ? ".meas op Delay_s PARAM Tconst*ln(abs(Vfinal-Vstart)/(Rval*Itrip))"
        : ".meas op Delay_s PARAM Tconst*ln((Vfinal-Vstart)/(Vfinal-Vtrip))");
      if (delay === 0) directives.push(".meas op Delay_s PARAM 0");
    }
    directives.forEach((line, i) => drawing.push(`TEXT 80 ${624 + i * 36} Left 1 !${line}`));
    drawing.push(`TEXT 80 960 Left 1 ;C1 design limit = ${ascii(format(capacitorLimit(), "V"))} (${state.capacitor.voltageLimit}% of rating). Nominal peak Vstress = ${percent(capacitorStress())}.`,
      `TEXT 80 1000 Left 1 ;Nominal simulation. Design ranges: R1 ${ascii(formatRange(result.ranges.r, "Ω"))}, C1 ${ascii(formatRange(result.ranges.capacitance, "F"))}.`);
    return LTspiceExport.schematic({ calculator: titleDefault, page: "rc_timing", build, width: 1280, height: 1056 }, drawing);
  }

  function download(content, extension, type, suffix = "") {
    const stem = title().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "rc_timing";
    const url = URL.createObjectURL(new Blob([content], { type })), anchor = put(document.body, "a");
    anchor.href = url;
    anchor.download = `${stem}${suffix}.${extension}`;
    anchor.hidden = true;
    try { anchor.click(); } finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }

  const spiceButton = get("ltspiceDownload"), spiceDialog = get("ltspiceDialog");
  const transientButton = get("transientDownload"), spiceError = get("ltspiceError");
  function previewSimulation() {
    get("ltspiceTitle").textContent = title() + " · " + modesText[state.mode];
    get("transientResult").textContent = result.delay === Infinity ? "No crossing"
      : result.delay === 0 ? "Already met" : "Delay " + delayText(result.delay);
    get("operatingPointResult").textContent = "VCAP " + format(state.source, "V");

    // The signed current decays in the opposite direction to VCAP.
    const crossing = result.delay / result.tau;
    const direction = Math.sign(state.source - state.initial) * (state.thresholdType === "current" ? -1 : 1);
    const span = positive(crossing) ? Math.max(3.5, crossing * 1.2) : 3.5;
    const y = t => 23 + direction * 15 * (2 * Math.exp(-t) - 1);
    get("transientCurve").setAttribute("points", Array.from({ length: 69 }, (_, i) =>
      `${6 + i},${y(span * i / 68).toFixed(2)}`).join(" "));
    const marker = get("transientMarker");
    marker.setAttribute("visibility", positive(crossing) ? "visible" : "hidden");
    if (positive(crossing)) {
      marker.setAttribute("transform", `translate(0 ${y(crossing)})`);
      marker.querySelector("circle").setAttribute("cx", 6 + 68 * crossing / span);
    }
  }
  spiceButton.addEventListener("click", () => {
    if (spiceDialog.open) return;
    previewSimulation();
    spiceError.hidden = true;
    spiceDialog.showModal();
    transientButton.focus();
  });
  get("ltspiceClose").addEventListener("click", () => spiceDialog.close());
  spiceDialog.addEventListener("keydown", event => {
    if (event.key === "Escape") event.stopPropagation();
  });
  spiceDialog.addEventListener("close", () => {
    if (!spiceDialog.open) spiceButton.focus({ preventScroll: true });
  });
  for (const choice of [transientButton, get("operatingPointDownload")]) {
    choice.addEventListener("click", () => {
      if (!spiceDialog.open || spiceButton.disabled) return;
      const transient = choice === transientButton;
      try {
        download(ltspice(transient), "asc", "text/plain", transient ? "_transient" : "_operating_point");
        spiceDialog.close();
      } catch {
        spiceError.textContent = "The LTspice schematic could not be downloaded. Try again.";
        spiceError.hidden = false;
        choice.focus();
      }
    });
  }
  get("markdownDownload").addEventListener("click", () => download(markdownReport(), "md", "text/markdown;charset=utf-8"));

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
    for (const control of copy.querySelectorAll("[data-chart-control]")) {
      for (const attr of ["id", "role", "tabindex", "aria-haspopup", "aria-controls", "aria-expanded", "aria-label", "data-chart-control"]) control.removeAttribute(attr);
    }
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
    title, capture: () => captureCircuitImage(true), logoReady, fallback: "rc_timing"
  });

  function describe(snapshot) {
    const cap = snapshot.capacitor ?? starts.capacitor;
    const inputs = [
      { id: "title", label: "Circuit title", value: title(snapshot) },
      { id: "mode", label: "Mode", value: modeName(snapshot) },
      { id: "powerLimit", label: "Resistor power limit", value: snapshot.powerLimit + "%" },
      { id: "voltageLimit", label: "Resistor voltage limit", value: snapshot.voltageLimit + "%" },
      { id: "thresholdType", label: "Delay threshold", value: fields[thresholdKey(snapshot)][0] },
      ...environmentFields(snapshot)
    ];
    if (snapshot.find === "r" && snapshot.thresholdType === "current") {
      inputs.push({ id: "resistanceBranch", label: "R1 solution", value: snapshot.resistanceBranch });
    }
    for (const [key, [, label, units]] of Object.entries(fields)) {
      if (key === "target" && (snapshot.find ?? "t") === "t") continue;
      if (isThreshold(key) && key !== thresholdKey(snapshot)) continue;
      if (key !== "capacitance" || snapshot.find !== "c") inputs.push({ id: key, label, value: format(snapshot[key], units.at(-1)) });
      inputs.push({ id: key + "Tolerance", label: label + " tolerance", value: toleranceText(key, snapshot) });
    }
    const part = snapshot.resistors[0];
    const parts = [{ name: "R1", summary: `${format(part.value, "Ω")}, ±${part.tolerance}%, ${part.footprint}`,
      values: { resistance: { label: "resistance", value: format(part.value, "Ω") }, tolerance: { label: "tolerance", value: `±${part.tolerance}%` },
        footprint: { label: "footprint", value: part.footprint }, pn: { label: "part number", value: part.mpn ?? "—" } }
    }];
    if (snapshot.find === "r") delete parts[0].values.resistance;
    parts.push({ name: "C1", summary: cap.family.toUpperCase() + ", " + cap.footprint,
      values: { family: { label: "family", value: cap.family.toUpperCase() }, footprint: { label: "footprint", value: cap.footprint },
        voltage: { label: "rated voltage", value: format(cap.voltage, "V") },
        voltageLimit: { label: "voltage limit", value: (cap.voltageLimit ?? 100) + "% of rating" },
        pn: { label: "part number", value: cap.mpn ?? "—" } }
    });
    return { fields: inputs, parts };
  }

  function restore(snapshot) {
    snapshot = { thresholdType: "voltage", currentThreshold: starts.currentThreshold,
      currentThresholdTolerance: starts.currentThresholdTolerance, resistanceBranch: "lower",
      environment: starts.environment, ...snapshot };
    const env = snapshot.environment;
    const part = snapshot.resistors?.[0];
    const tolerance = v => Number.isFinite(v) && v >= 0 && v < 100;
    if (snapshot.version !== 1 || !Object.hasOwn(modesText, snapshot.mode) || !part || snapshot.resistors.length !== 1
      || !["voltage", "current"].includes(snapshot.thresholdType) || !["lower", "upper"].includes(snapshot.resistanceBranch)
      || !env || !Object.hasOwn(ambientRanges, env.ambient) || !tcrChoices.includes(env.tcr)
      || !environmentKeys.slice(2).every(key => driftChoices.includes(env[key]))
      || !validValue("resistance-1", part.value) || !tolerance(part.tolerance) || !/^\d{4}$/.test(part.footprint)
      || !ratingPercentages.includes(snapshot.powerLimit) || !ratingPercentages.includes(snapshot.voltageLimit)
      || !Object.keys(fields).every(key => validValue(key, snapshot[key]) && tolerance(snapshot[key + "Tolerance"]))
      || !Object.entries(snapshot.absolute ?? {}).every(([key, v]) => ["source", "initial", "sampleTime", "threshold", "currentThreshold", "target"].includes(key)
        && Number.isFinite(v) && v >= 0 && v <= 1e12)) throw new Error("Invalid RC timing calculation.");
    const cap = snapshot.capacitor ?? starts.capacitor;
    if (!Object.hasOwn(solveLabels, snapshot.find ?? "t") || !["kam", "g311p838"].includes(cap.family)
      || !ratingPercentages.includes(cap.voltageLimit ?? 100)
      || !/^\d{4}$/.test(cap.footprint) || !positive(cap.voltage) || (capacitorCatalog && !capacitorCatalog.enumerate(cap).length)) {
      throw new Error("Invalid capacitor or solve mode.");
    }
    state = structuredClone(snapshot);
    plot = state.thresholdType;
    state.find ??= "t";
    state.capacitor ??= structuredClone(starts.capacitor);
    state.capacitor.voltageLimit ??= 100;
    setCapOptions();
    state.title = String(snapshot.title || "").slice(0, 72);
    state.absolute ??= {};
    drafts.clear();
    hideSuggestions();
    closeTitle(false);
    setFootprints();
    refresh(false);
  }

  function setFootprints() {
    const cases = family()?.packages.map(pkg => pkg.case) ?? ["0805"];
    resistorCards.forEach((field, index) => options(field.footprint, [...new Set([...cases, state.resistors[index].footprint])]));
  }

  setCapOptions();
  refresh(false);
  get("conditions").open = get("partsList").open = !phone.matches;
  phone.addEventListener("change", () => { get("conditions").open = get("partsList").open = !phone.matches; });
  async function loadCatalogs() {
    [resistorCatalog, capacitorCatalog] = await Promise.all([
      ResistorParts.load().catch(() => null), CapacitorParts.load().catch(() => null)
    ]);
    setCapOptions();
    setFootprints();
    viewportChanged();
    refresh(false);
    memory = CalculatorMemory.create({
      storageKey: "minipcb-rc-timing-memory-v1", defaultTitle: titleDefault, circuitTitle: title, describe, restore,
      capture: () => result && solvable && !drafts.size ? {
        title: title(), summary: `${modeName(state)} · ${fields[thresholdKey(state)][0]} · ${delayText(result.delay)}`, state
      } : null
    });
  }
  window.rcTimingReady = loadCatalogs();
  fetch("build.json", { cache: "no-cache" }).then(response => response.ok ? response.json() : null).then(metadata => {
    if (metadata && /^[a-f0-9]{40}$/i.test(metadata.commit) && typeof metadata.builtAt === "string" && Number.isFinite(Date.parse(metadata.builtAt))) {
      build = { commit: metadata.commit.toLowerCase(), builtAt: new Date(metadata.builtAt).toISOString() };
      if (result) draw(stressReadings());
    }
  }).catch(() => {});
})();
