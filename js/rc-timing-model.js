/* Ideal step into a series resistor and an unloaded capacitor. SI units throughout. */
(function (root) {
  "use strict";
  function interval(value, percent, absolute) {
    const deviation = absolute ?? Math.abs(value) * percent / 100;
    return [value - deviation, value + deviation];
  }

  function sample(r, c, source, initial, time) {
    const x = time / (r * c), decay = Math.exp(-x), step = source - initial;
    // Avoid cancellation near either end of the step.
    const voltage = x < 0.5 ? initial - step * Math.expm1(-x) : source - step * decay;
    return { voltage, current: step / r * decay };
  }

  // First time the requested inequality is true, including t = 0.
  function delay(mode, tau, source, initial, threshold) {
    const sign = mode === "charge" ? 1 : -1;
    const travel = sign * (threshold - initial), remaining = sign * (source - threshold);
    if (travel <= 0) return 0;
    if (remaining <= 0) return Infinity;
    return tau * Math.log1p(travel / remaining);
  }

  function limits() { return [Infinity, -Infinity]; }
  function include(range, value) {
    range[0] = Math.min(range[0], value);
    range[1] = Math.max(range[1], value);
  }

  function sampleBounds(ranges, times) {
    const voltage = limits(), current = limits();
    for (const source of ranges.source) for (const initial of ranges.initial) {
      for (const c of ranges.capacitance) for (const t of times) {
        for (const r of ranges.r) {
          const point = sample(r, c, source, initial, t);
          include(voltage, point.voltage);
          include(current, point.current);
        }
        // |I| = |step| exp(-t/RC) / R can peak inside the R interval.
        const peakR = t / c;
        if (peakR > ranges.r[0] && peakR < ranges.r[1]) {
          include(current, sample(peakR, c, source, initial, t).current);
        }
      }
    }
    return { voltage, current };
  }

  // V(t) is monotone in both endpoint voltages. Compare times at the
  // limiting corners so rounding V(t) to its asymptote cannot assert a trip.
  function meetsAtSample(mode, ranges, worst) {
    const rising = mode === "charge", endpoint = rising === worst ? 0 : 1;
    const source = ranges.source[endpoint], initial = ranges.initial[endpoint];
    const threshold = ranges.threshold[1 - endpoint];
    const toward = rising ? source >= initial : source <= initial;
    const early = toward === worst, time = ranges.sampleTime[early ? 0 : 1], tau = ranges.tau[early ? 1 : 0];
    if (toward) return time >= delay(mode, tau, source, initial, threshold);
    if (rising ? initial < threshold : initial > threshold) return false;
    const reverse = rising ? "discharge" : "charge";
    return time <= delay(reverse, tau, source, initial, threshold);
  }

  // Inverse modes solve the nominal part only. Part tolerances then produce
  // the actual delay range, checked separately against the required window.
  function size(state) {
    const factor = delay(state.mode, 1, state.source, state.initial, state.threshold);
    if (!(factor > 0 && Number.isFinite(factor))) return null;
    const known = state.find === "r" ? state.capacitance : state.resistors[0].value;
    return state.target / (known * factor);
  }

  function solve(state) {
    const { mode, source, initial, threshold, capacitance, sampleTime, resistors: [part] } = state;
    const r = part.value, tau = r * capacitance, step = source - initial;
    const ranges = { r: interval(r, part.tolerance) };
    for (const key of ["source", "initial", "threshold", "capacitance", "sampleTime", "target"]) {
      ranges[key] = interval(state[key], state[key + "Tolerance"], state.absolute[key]);
    }
    for (const key of ["sampleTime", "target"]) ranges[key][0] = Math.max(0, ranges[key][0]);
    ranges.tau = ranges.r.map((value, i) => value * ranges.capacitance[i]);
    ranges.delay = limits();
    ranges.initialCurrent = limits();
    let maxDrop = 0;
    for (const vs of ranges.source) for (const v0 of ranges.initial) {
      maxDrop = Math.max(maxDrop, Math.abs(vs - v0));
      for (const resistance of ranges.r) include(ranges.initialCurrent, (vs - v0) / resistance);
      // Delay is monotone in each voltage and in RC wherever a crossing exists.
      for (const vt of ranges.threshold) for (const rc of ranges.tau) {
        include(ranges.delay, delay(mode, rc, vs, v0, vt));
      }
    }
    Object.assign(ranges, sampleBounds(ranges, ranges.sampleTime));
    const crossing = delay(mode, tau, source, initial, threshold);
    const sampleState = meetsAtSample(mode, ranges, true) ? "met"
      : meetsAtSample(mode, ranges, false) ? "uncertain" : "missed";
    return {
      ...sample(r, capacitance, source, initial, sampleTime),
      tau, delay: crossing, sampleState, initialCurrent: step / r, drop: Math.abs(step), peakPower: step ** 2 / r,
      maxDrop, maxPower: maxDrop ** 2 / ranges.r[0], ranges,
      directionValid: mode === "charge" ? step >= 0 : step <= 0
    };
  }

  root.RCTiming = Object.freeze({ solve, size, sample, sampleBounds, delay });
})(globalThis);
