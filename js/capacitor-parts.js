/* Local X7R catalog. Only combinations listed in a manufacturer's matrix are offered. */
(function (root) {
  "use strict";
  const base = new URL("../parts/capacitors/", document.currentScript.src);
  const grades = new Map([[5, "J"], [10, "K"], [20, "M"]]);
  let pending;

  function buildCatalog(families) {
    const parts = new Map(), groups = new Map();
    for (const family of families) {
      const space = family.id === "g311p838";
      if ((!space && family.id !== "kam") || family.dielectric !== "X7R" || !family.packages.length ||
        !family.source.url.startsWith("https://")) throw new Error("Invalid capacitor family.");
      for (const pkg of family.packages) {
        if (!/^\d{4}$/.test(pkg.size) || !pkg.rows.length) throw new Error("Invalid capacitor size.");
        for (const [voltage, thickness, codes] of pkg.rows) {
          const rating = family.voltageCodes[voltage], reel = space ? "1" : pkg.reels[thickness];
          if (!(voltage > 0) || !rating || !reel || (space && thickness)) throw new Error("Invalid capacitor option.");
          const key = [family.id, pkg.size, voltage].join("/");
          if (!groups.has(key)) groups.set(key, []);
          const group = groups.get(key);
          for (const code of codes.split(" ")) {
            if (!/^[1-9]\d\d$/.test(code)) throw new Error("Invalid capacitance code.");
            const value = Number(code.slice(0, 2) + "e" + (Number(code[2]) - 12));
            for (const [tolerance, grade] of grades) {
              const mpn = space
                ? `G311P838A${pkg.code}X${code}${grade}${rating}R${reel}`
                : `KAM${pkg.code}${thickness}R7${rating}${code}${grade}${reel}`;
              if (parts.has(mpn) || group.some(p => p.value === value && p.tolerance === tolerance)) {
                throw new Error("Duplicate capacitor option.");
              }
              const part = Object.freeze({ family: family.id, footprint: pkg.size, voltage, value, tolerance, mpn });
              parts.set(mpn, part);
              group.push(part);
            }
          }
        }
      }
    }
    function enumerate({ family, footprint, voltage }) {
      return (groups.get([family, footprint, voltage].join("/")) || []).slice();
    }
    function nearest(selection, value, tolerance, limit = 6) {
      if (!Number.isFinite(value) || value <= 0) return [];
      const grade = [...grades.keys()].filter(pct => pct <= tolerance).at(-1);
      return enumerate(selection).filter(p => p.tolerance === grade)
        .sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value) || a.value - b.value)
        .slice(0, limit);
    }
    function exact(selection, value, tolerance) {
      return enumerate(selection).find(p => p.tolerance === tolerance && Math.abs(p.value - value) <= value * 1e-12) || null;
    }
    return Object.freeze({ families, enumerate, nearest, exact, decode: mpn => parts.get(mpn) ?? null, count: parts.size });
  }

  async function read(file) {
    const response = await fetch(new URL(file, base));
    if (!response.ok) throw new Error("Capacitor data unavailable.");
    return response.json();
  }
  function load() {
    return pending ??= read("index.json").then(async index => {
      if (index.version !== 1 || !index.files.length) throw new Error("Unsupported capacitor catalog.");
      return buildCatalog(await Promise.all(index.files.map(read)));
    });
  }
  root.CapacitorParts = Object.freeze({ load, buildCatalog });
})(globalThis);
