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
    // Positive current runs from VSOURCE through R1 into C1, as in LTspice.
    const current = step / r * decay;
    return { voltage, current, resistorVoltage: current * r };
  }

  // First time the requested inequality is true, including t = 0.
  function delay(mode, tau, source, initial, threshold) {
    const sign = mode === "charge" ? 1 : -1;
    const travel = sign * (threshold - initial), remaining = sign * (source - threshold);
    if (travel <= 0) return 0;
    if (remaining <= 0) return Infinity;
    return tau * Math.log1p(travel / remaining);
  }

  // |I| decays toward zero for either direction of the voltage step.
  function currentDelay(r, c, drop, limit) {
    const initial = drop / r;
    if (initial <= limit) return 0;
    if (limit === 0) return Infinity;
    return r * c * Math.log1p((initial - limit) / limit);
  }

  function currentDelayBounds(ranges, maxDrop) {
    const { source, initial, currentThreshold: [low, high], capacitance: [small, large], r } = ranges;
    const minDrop = Math.max(0, source[0] - initial[1], initial[0] - source[1]);
    // t(R) peaks at |step|/(e·I). The minimum is at one of the endpoints.
    const peak = low ? Math.max(r[0], Math.min(r[1], maxDrop / (Math.E * low))) : r[0];
    return [Math.min(...r.map(value => currentDelay(value, small, minDrop, high))),
      currentDelay(peak, large, maxDrop, low)];
  }

  function limits() { return [Infinity, -Infinity]; }
  function include(range, value) {
    range[0] = Math.min(range[0], value);
    range[1] = Math.max(range[1], value);
  }

  function sampleBounds(ranges, times) {
    const voltage = limits(), current = limits(), resistorVoltage = limits();
    for (const source of ranges.source) for (const initial of ranges.initial) {
      for (const c of ranges.capacitance) for (const t of times) {
        for (const r of ranges.r) {
          const point = sample(r, c, source, initial, t);
          include(voltage, point.voltage);
          include(current, point.current);
          // Each current must be paired with the resistance that produced it.
          include(resistorVoltage, point.resistorVoltage);
        }
        // |I| = |step| exp(-t/RC) / R can peak inside the R interval.
        const peakR = t / c;
        if (peakR > ranges.r[0] && peakR < ranges.r[1]) {
          include(current, sample(peakR, c, source, initial, t).current);
        }
      }
    }
    return { voltage, current, resistorVoltage };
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

  // The same time can occur on either side of the maximum of t(R).
  // Bisect each monotone branch, using log R for very small lower roots.
  function currentResistors({ source, initial, currentThreshold: limit, target, capacitance: c }) {
    const drop = Math.abs(source - initial);
    if (!drop || !limit) return { maximum: 0, values: [] };
    const end = drop / limit, peak = end / Math.E, maximum = peak * c;
    if (target > maximum * (1 + 1e-14)) return { maximum, values: [] };
    if (target >= maximum * (1 - 1e-14)) return { maximum, values: [peak] };
    function root(left, right, increasing) {
      for (let i = 0; i < 80; i++) {
        const mid = increasing ? Math.sqrt(left * right) : (left + right) / 2;
        if (mid === left || mid === right) break;
        if ((currentDelay(mid, c, drop, limit) < target) === increasing) left = mid;
        else right = mid;
      }
      const value = (left + right) / 2;
      return Math.abs(currentDelay(value, c, drop, limit) / target - 1) < 1e-7 ? value : null;
    }
    return { maximum, values: [root(Math.min(1e-15, peak / 2), peak, true), root(peak, end, false)] };
  }

  // Inverse modes solve the nominal part only. Part tolerances then produce
  // the actual delay range, checked separately against the required window.
  function size(state, solutions) {
    if (state.thresholdType === "current") {
      if (state.find === "r") {
        const { values } = solutions ?? currentResistors(state);
        return values[state.resistanceBranch === "upper" ? values.length - 1 : 0] ?? null;
      }
      const secondsPerFarad = currentDelay(state.resistors[0].value, 1, Math.abs(state.source - state.initial), state.currentThreshold);
      return secondsPerFarad > 0 && Number.isFinite(secondsPerFarad) ? state.target / secondsPerFarad : null;
    }
    const factor = delay(state.mode, 1, state.source, state.initial, state.threshold);
    if (!(factor > 0 && Number.isFinite(factor))) return null;
    const known = state.find === "r" ? state.capacitance : state.resistors[0].value;
    return state.target / (known * factor);
  }

  function solve(state, resistance) {
    const { mode, source, initial, threshold, capacitance, sampleTime, resistors: [part] } = state;
    const r = part.value, tau = r * capacitance, step = source - initial;
    const byCurrent = state.thresholdType === "current";
    const ranges = { r: resistance ?? interval(r, part.tolerance) };
    for (const key of ["source", "initial", byCurrent ? "currentThreshold" : "threshold", "capacitance", "sampleTime", "target"]) {
      ranges[key] = interval(state[key], state[key + "Tolerance"], state.absolute[key]);
    }
    if (byCurrent) ranges.currentThreshold[0] = Math.max(0, ranges.currentThreshold[0]);
    const env = state.environment;
    if (env) for (const pct of [env.cTemperature, env.cAging, env.cRadiation]) {
      ranges.capacitance[0] *= 1 - pct / 100;
      ranges.capacitance[1] *= 1 + pct / 100;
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
      for (const vt of ranges.threshold ?? []) for (const rc of ranges.tau) {
        include(ranges.delay, delay(mode, rc, vs, v0, vt));
      }
    }
    Object.assign(ranges, sampleBounds(ranges, ranges.sampleTime));
    if (byCurrent) ranges.delay = currentDelayBounds(ranges, maxDrop);
    const crossing = byCurrent ? currentDelay(r, capacitance, Math.abs(step), state.currentThreshold)
      : delay(mode, tau, source, initial, threshold);
    const always = byCurrent ? ranges.delay[1] <= ranges.sampleTime[0] : meetsAtSample(mode, ranges, true);
    const sometimes = byCurrent ? ranges.delay[0] <= ranges.sampleTime[1] : meetsAtSample(mode, ranges, false);
    const sampleState = always ? "met" : sometimes ? "uncertain" : "missed";
    return {
      ...sample(r, capacitance, source, initial, sampleTime),
      tau, delay: crossing, sampleState, initialCurrent: step / r, drop: Math.abs(step), peakPower: step ** 2 / r,
      maxDrop, maxPower: maxDrop ** 2 / ranges.r[0], ranges,
      directionValid: mode === "charge" ? step >= 0 : step <= 0
    };
  }

  root.RCTiming = Object.freeze({ solve, size, sample, sampleBounds, delay, currentResistors });
})(globalThis);
