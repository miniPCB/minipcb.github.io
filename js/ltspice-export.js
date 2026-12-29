/* Shared LTspice sheet and source attribution. Leave y < 176 clear in the drawing. */
(function (root) {
  "use strict";
  const repository = "https://github.com/miniPCB/minipcb.github.io";
  const calculatorRoot = "https://www.minipcb.com/calculators/";

  function schematic({ calculator, page, build, width, height, downloadedAt = new Date().toISOString() }, drawing) {
    const stamp = build
      ? `${build.builtAt.slice(0, 19).replace("T", " ")} UTC  |  Commit: ${build.commit.slice(0, 7)}`
      : "Unpublished source";
    const source = build ? `${repository}/commit/${build.commit}` : repository;
    // Graphic primitives and comment text only. Keep the URL on one line for copying.
    return ["Version 4", `SHEET 1 ${Math.max(1280, width)} ${height}`,
      "RECTANGLE Normal 64 16 1200 144 2",
      `TEXT 88 40 Left 2 ;miniPCB.com  |  ${calculator} Calculator`,
      `TEXT 688 40 Left 1 ;Downloaded (UTC): ${downloadedAt}`,
      `TEXT 88 68 Left 1 ;${calculatorRoot}${page}.html`,
      `TEXT 88 96 Left 1 ;Build: ${stamp}`,
      `TEXT 88 124 Left 1 ;Source: ${source}`,
      ...drawing, ""].join("\r\n");
  }

  root.LTspiceExport = Object.freeze({ schematic });
})(globalThis);
