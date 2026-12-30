/* Local image exports; SVG stays vector, raster images use the same snapshot. */
(function (root) {
  "use strict";
  const formats = Object.freeze({ svg: ["image/svg+xml", "svg"], png: ["image/png", "png"], jpeg: ["image/jpeg", "jpg"], bmp: ["image/bmp", "bmp"] });

  function rasterSize(width, height) {
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error("The circuit has no image dimensions.");
    const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(16000000 / width / height));
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  }

  function bitmap(pixels) {
    // Windows BITMAPFILEHEADER + BITMAPINFOHEADER, uncompressed 24-bit BGR.
    // https://learn.microsoft.com/en-us/windows/win32/api/wingdi/ns-wingdi-bitmapinfoheader
    const { width, height, data } = pixels, stride = Math.ceil(width * 3 / 4) * 4, size = stride * height;
    const bytes = new Uint8Array(54 + size), view = new DataView(bytes.buffer);
    bytes[0] = 0x42; bytes[1] = 0x4d;
    view.setUint32(2, bytes.length, true); view.setUint32(10, 54, true); view.setUint32(14, 40, true);
    view.setInt32(18, width, true); view.setInt32(22, height, true); view.setUint16(26, 1, true); view.setUint16(28, 24, true);
    view.setUint32(34, size, true); view.setInt32(38, 3780, true); view.setInt32(42, 3780, true);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4, to = 54 + (height - 1 - y) * stride + x * 3;
      bytes[to] = data[from + 2]; bytes[to + 1] = data[from + 1]; bytes[to + 2] = data[from];
    }
    return new Blob([bytes], { type: formats.bmp[0] });
  }

  async function encode(snapshot, format) {
    if (!Object.hasOwn(formats, format)) throw new Error("Choose an image format.");
    const svg = new Blob([snapshot.markup], { type: formats.svg[0] });
    if (format === "svg") return svg;
    const size = rasterSize(snapshot.width, snapshot.height), canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Image export is unavailable in this browser.");
    const url = URL.createObjectURL(svg), image = new Image();
    try {
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error("The circuit image could not be rendered.")); image.src = url; });
      context.fillStyle = "#101823"; context.fillRect(0, 0, size.width, size.height); context.drawImage(image, 0, 0, size.width, size.height);
      if (format === "bmp") return bitmap(context.getImageData(0, 0, size.width, size.height));
      const blob = await new Promise(resolve => canvas.toBlob(resolve, formats[format][0], 0.95));
      if (!blob || blob.type !== formats[format][0]) throw new Error("This browser cannot export that image format.");
      return blob;
    } finally { image.onload = image.onerror = null; URL.revokeObjectURL(url); canvas.width = canvas.height = 0; }
  }

  function filename(title, format, fallback = "voltage_divider") {
    const stem = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 64).toLowerCase() || fallback;
    return `${stem}_circuit.${formats[format][1]}`;
  }

  function bindFrameDownload(button, { title, fileTitle, capture, logoReady, fallback }) {
    const dialog = document.createElement("dialog");
    dialog.id = "frameExportDialog";
    dialog.className = "frame-export-dialog";
    dialog.setAttribute("aria-labelledby", "frameExportHeading");
    dialog.setAttribute("aria-describedby", "frameExportTitle");
    dialog.innerHTML = `
      <div class="frame-export-header"><img class="frame-export-brand" src="../logo.png" width="132" height="42" alt="miniPCB"><button id="frameExportClose" class="frame-export-close" type="button" aria-label="Close download formats">×</button></div>
      <h2 id="frameExportHeading">Download circuit</h2>
      <p id="frameExportTitle" class="frame-export-title"></p>
      <div class="frame-export-formats" role="group" aria-label="Image formats">
        <button type="button" class="frame-export-format" data-frame-format="svg" style="--format-color:#54d2ff" aria-label="Download framed circuit as SVG">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 35C7 9 41 39 41 13M7 35 7 13M41 13v22"/><path d="M4 10h6v6H4zm34 22h6v6h-6z" fill="currentColor"/><circle cx="7" cy="35" r="4" fill="#172a39"/><circle cx="41" cy="13" r="4" fill="#172a39"/></svg>
          <strong>SVG</strong><small>Vector</small>
        </button>
        <button type="button" class="frame-export-format" data-frame-format="png" style="--format-color:#6ee7ac" aria-label="Download framed circuit as PNG">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="5"/><path d="m7 34 12-13 9 10 6-6 8 9"/><circle cx="32" cy="15" r="3"/></svg>
          <strong>PNG</strong><small>Lossless image</small>
        </button>
        <button type="button" class="frame-export-format" data-frame-format="jpeg" style="--format-color:#ffba52" aria-label="Download framed circuit as JPEG">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="5"/><path d="m7 35 9-9 8 7 10-14 8 12M14 13h8m-8 5h5"/></svg>
          <strong>JPEG</strong><small>Compact image</small>
        </button>
        <button type="button" class="frame-export-format" data-frame-format="bmp" style="--format-color:#d0acff" aria-label="Download framed circuit as BMP">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="5"/><path d="M18 6v36M30 6v36M6 18h36M6 30h36"/><path d="M18 18h12v12H18zM30 30h11v11H30z" fill="currentColor" opacity=".5"/></svg>
          <strong>BMP</strong><small>Bitmap</small>
        </button>
      </div>
      <p id="frameExportStatus" class="notice" role="status" hidden></p>`;
    document.body.append(dialog);

    const choices = dialog.querySelectorAll("[data-frame-format]");
    const close = dialog.querySelector("#frameExportClose");
    const status = dialog.querySelector("#frameExportStatus");
    let snapshot;
    function setBusy(busy) {
      dialog.setAttribute("aria-busy", String(busy));
      for (const choice of choices) choice.disabled = busy;
    }

    button.addEventListener("click", () => {
      if (dialog.open) return;
      const heading = title();
      snapshot = { fileTitle: fileTitle?.() ?? heading, node: capture() };
      dialog.querySelector("#frameExportTitle").textContent = heading;
      status.hidden = true;
      setBusy(false);
      dialog.showModal();
      choices[0].focus();
    });
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") event.stopPropagation();
    });
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      snapshot = null;
      button.focus({ preventScroll: true });
    });
    dialog.addEventListener("click", async event => {
      const choice = event.target.closest("[data-frame-format]");
      if (!choice || !dialog.open || choice.disabled) return;
      const captured = snapshot, { node } = captured, format = choice.dataset.frameFormat;
      const current = () => dialog.open && snapshot === captured;
      setBusy(true);
      close.focus({ preventScroll: true });
      status.setAttribute("role", "status");
      status.textContent = `Preparing ${format.toUpperCase()}…`;
      status.hidden = false;
      try {
        const logo = await logoReady;
        if (!current()) return;
        if (!logo) throw new Error("The miniPCB logo could not be embedded. Reload the calculator and try again.");
        node.querySelector("[data-circuit-logo]").setAttribute("href", logo);
        const blob = await encode({ markup: new XMLSerializer().serializeToString(node),
          width: Number(node.getAttribute("width")), height: Number(node.getAttribute("height")) }, format);
        if (!current()) return;
        const url = URL.createObjectURL(blob), link = document.createElement("a");
        link.href = url;
        link.download = filename(captured.fileTitle, format, fallback);
        link.hidden = true;
        document.body.append(link);
        try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
        dialog.close();
      } catch (error) {
        if (!current()) return;
        status.setAttribute("role", "alert");
        status.textContent = error.message || "Image export failed. Try another format.";
        setBusy(false);
        choice.focus();
      }
    });
  }

  root.CircuitImageExport = Object.freeze({ formats, rasterSize, bitmap, encode, filename, bindFrameDownload });
})(globalThis);
