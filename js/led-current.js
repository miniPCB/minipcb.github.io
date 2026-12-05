/* Browser-local calculation history. The page adapter owns circuit serialization. */
const createLedMemory = (function (root) {
  "use strict";
  function create(adapter) {
    const key = adapter.storageKey || "minipcb-divider-memory-v1", limit = 50, delay = 1000;
    const defaultTitle = (adapter.defaultTitle || "Voltage Divider").toLowerCase();
    const get = id => document.getElementById(id), panel = get("calculatorMemory"), list = get("memoryList");
    const menu = get("memoryMenu"), summary = panel.querySelector("summary"), body = get("memoryBody"), workspace = get("calculatorWorkspace"), resizer = get("memoryResize");
    let entries = [], active = null, pending = null, timer = null, restoring = false, persistent = true, ignored = null;
    let auto = true, expanded = false, paneWidth = 300, drag = null;
    let menuEntry = null, menuOrigin = null, press = null, suppressClickUntil = 0, pointerActive = false, groupsDirty = false, groupTimer = null;
    let original = null, originalSignature = null, originalSettings = null, descriptions = new WeakMap(), nameEdit = null;
    const expandedEntries = new Set(), groupExpansion = new Map();
    const clone = value => JSON.parse(JSON.stringify(value));
    const signature = state => JSON.stringify(state);
    function reflectSummary() {
      const error = get("memoryStatus").dataset.error, message = error ? get("memoryStatus").textContent : "";
      summary.toggleAttribute("data-error", !!error);
      summary.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} memory${message ? ": " + message : ""}`);
      summary.title = message || "Memory actions: right-click, Shift+F10 or long press";
    }
    const status = (message, error = false) => {
      const output = get("memoryStatus");
      output.textContent = persistent ? message : "Browser storage is unavailable. Memory lasts for this visit.";
      if (error || !persistent) output.dataset.error = "true"; else delete output.dataset.error;
      reflectSummary(); fitHeight();
    };
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if ([1, 2].includes(saved?.version) && Array.isArray(saved.entries)) {
        entries = saved.entries.filter(entry => typeof entry.id === "string" && typeof entry.title === "string" && typeof entry.summary === "string" && Number.isFinite(Date.parse(entry.savedAt)) && entry.state && typeof entry.state === "object").slice(0, limit);
        original = saved.original?.version === 1 ? saved.original : entries.at(-1)?.state || null;
        originalSignature = original ? signature(original) : null;
        auto = saved.auto !== false; expanded = saved.expanded === true;
        if (Number.isFinite(saved.paneWidth)) paneWidth = Math.max(220, Math.min(520, saved.paneWidth));
      }
    } catch (_) { /* Invalid or inaccessible stored history must not stop the calculator. */ }

    function describe(entry) {
      if (descriptions.has(entry)) return descriptions.get(entry);
      const changes = [], initial = signature(entry.state) === originalSignature;
      try {
        const current = adapter.describe(entry.state);
        originalSettings ||= adapter.describe(original);
        const prior = new Map(originalSettings.fields.map(field => [field.id, field])), priorParts = new Map(originalSettings.parts.map(part => [part.name, part]));
        if (initial) {
          for (const field of current.fields.filter(field => ["vtop", "vmid"].includes(field.id))) changes.push({ text: `${field.label}: ${field.value}` });
          for (const part of current.parts) changes.push({ text: `${part.name}: ${part.summary}` });
          for (const field of current.fields.filter(field => !["vtop", "vmid"].includes(field.id))) changes.push({ text: `${field.label}: ${field.value}` });
        } else {
          for (const field of current.fields) {
            const before = prior.get(field.id);
            if (!before || before.value !== field.value) changes.push({ text: `${field.label}: ${before ? before.value + " → " : ""}${field.value}` });
          }
          for (const part of current.parts) {
            const before = priorParts.get(part.name);
            if (!before) changes.push({ text: `Added ${part.name}: ${part.summary}` });
            else for (const [key, field] of Object.entries(part.values)) {
              const old = before.values[key];
              if (field.active !== false && (!old || old.active === false || old.value !== field.value)) changes.push({ text: `${part.name} ${field.label}: ${old && old.active !== false ? old.value + " → " : ""}${field.value}` });
            }
          }
          const names = new Set(current.parts.map(part => part.name));
          for (const part of originalSettings.parts) if (!names.has(part.name)) changes.push({ text: `Removed ${part.name}` });
        }
      } catch (_) { /* Older or damaged snapshots remain available for validated recall. */ }
      const description = { initial, changes: changes.length ? changes : [{ text: initial ? entry.summary : "No electrical settings differ from the original state." }] };
      descriptions.set(entry, description); return description;
    }
    // Names and descriptions are metadata; neither changes snapshot identity.
    function localStamp(savedAt) {
      const date = new Date(savedAt), pad = value => String(value).padStart(2, "0");
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }
    const entryName = entry => typeof entry.name === "string" && entry.name.trim() ? entry.name : (describe(entry).initial ? "Original · " : "") + localStamp(entry.savedAt);
    // Grouping is presentation only. Every member retains its independent snapshot.
    function groupedEntries() {
      const groups = new Map(); let session = null;
      for (const entry of [...entries].reverse().sort((a, b) => Date.parse(a.savedAt) - Date.parse(b.savedAt))) {
        const value = adapter.circuitTitle ? adapter.circuitTitle(entry.state) : Array.isArray(entry.state.controls) ? entry.state.controls.find(row => Array.isArray(row) && row[0] === "circuitTitle")?.[1] : "";
        const title = typeof value === "string" && value.trim().toLowerCase() !== defaultTitle ? value.trim() : "";
        const name = typeof entry.name === "string" && !/^(?:Original · )?\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(entry.name) ? entry.name.trim() : "";
        const time = Date.parse(entry.savedAt), day = localStamp(entry.savedAt).slice(0, 10); let group;
        if (title) {
          const key = "title:" + title.toLowerCase();
          if (!groups.has(key)) groups.set(key, { key, label: title, entries: [] });
          group = groups.get(key); session = null;
        } else {
          if (!session || session.day !== day || time - session.time > 5 * 60 * 1000 || name && session.label && name.toLowerCase() !== session.label.toLowerCase()) {
            const key = "time:" + entry.id; session = { key, label: "", day, entries: [] }; groups.set(key, session);
          }
          group = session; if (name) group.label = name;
        }
        group.entries.push(entry); group.time = time;
      }
      return [...groups.values()].sort((a, b) => b.time - a.time || entries.indexOf(a.entries.at(-1)) - entries.indexOf(b.entries.at(-1)));
    }
    function groupLabel(group) {
      if (group.label) return group.label;
      const first = localStamp(group.entries[0].savedAt), last = localStamp(group.entries.at(-1).savedAt);
      return `${first.slice(0, 10)} · ${first.slice(11, 16)}${first.slice(11, 16) !== last.slice(11, 16) ? "–" + last.slice(11, 16) : ""}`;
    }
    function trim() {
      const baseline = entries.find(entry => signature(entry.state) === originalSignature);
      entries = entries.slice(0, limit);
      if (baseline && !entries.includes(baseline)) entries[limit - 1] = baseline;
    }
    // Keep the reference even if its row is deleted or older variants are pruned.
    const stored = () => JSON.stringify({ version: 2, auto, expanded, paneWidth, original, entries });

    function fitHeight() {
      list.style.maxHeight = expanded ? `${Math.max(0, panel.getBoundingClientRect().bottom - list.getBoundingClientRect().top - 12)}px` : "none";
    }
    function setPaneWidth(value) {
      paneWidth = Math.max(220, Math.min(520, Math.round(value)));
      workspace.style.setProperty("--memory-width", paneWidth + "px");
      resizer.setAttribute("aria-valuenow", String(paneWidth)); resizer.setAttribute("aria-valuetext", paneWidth + " pixels");
      fitHeight();
      panel.dispatchEvent(new CustomEvent("memoryresize"));
    }
    function setExpanded(value, focus = false) {
      const changed = expanded !== value, focusedInside = body.contains(document.activeElement) || document.activeElement === resizer;
      expanded = value; panel.open = value; body.inert = !value; body.setAttribute("aria-hidden", String(!value));
      summary.setAttribute("aria-expanded", String(value)); reflectSummary();
      if (!value) closeMenu();
      if (!value && drag) { const id = drag.id; drag = null; workspace.classList.remove("memory-resizing"); if (resizer.hasPointerCapture(id)) resizer.releasePointerCapture(id); }
      if (!value && (focus || focusedInside)) summary.focus({ preventScroll: true });
      if (changed) persist();
      fitHeight();
    }

    function persist(protectedEntry = null) {
      try {
        // Keep storage bounded even when a saved network has many physical parts.
        let data = stored();
        while (data.length > 1500000 && entries.length > 1) {
          const index = entries.findLastIndex((entry, index) => index > 0 && entry !== protectedEntry && signature(entry.state) !== originalSignature);
          if (index < 0) break;
          entries.splice(index, 1); data = stored();
        }
        localStorage.setItem(key, data); persistent = true;
      } catch (_) { persistent = false; status("Browser storage is unavailable. Memory lasts for this visit."); }
    }
    function render() {
      if (nameEdit) return;
      groupsDirty = false;
      const scrollTop = list.scrollTop;
      const focused = list.contains(document.activeElement) ? document.activeElement : null, focusedEntry = focused?.closest("[data-memory-id]")?.dataset.memoryId;
      const focusClass = ["memory-restore", "memory-rename", "memory-expand"].find(name => focused?.classList.contains(name)), focusedGroup = focused?.matches(".memory-group-heading") ? focused.parentNode.dataset.memoryGroup : null;
      get("memoryCount").textContent = String(entries.length);
      for (const id of expandedEntries) if (!entries.some(entry => entry.id === id)) expandedEntries.delete(id);
      const groups = groupedEntries(), keys = new Set(groups.map(group => group.key));
      for (const key of groupExpansion.keys()) if (!keys.has(key)) groupExpansion.delete(key);
      list.replaceChildren();
      for (const [index, group] of groups.entries()) {
        const section = document.createElement("li"); section.className = "memory-group";
        const details = document.createElement("details"); details.dataset.memoryGroup = group.key;
        let open = groupExpansion.get(group.key) ?? (index === 0 || group.entries.some(entry => entry.id === active)); details.open = open;
        const heading = document.createElement("summary"); heading.className = "memory-group-heading";
        const title = document.createElement("span"); title.textContent = groupLabel(group);
        const count = document.createElement("span"); count.className = "memory-group-count"; count.textContent = String(group.entries.length); heading.append(title, count);
        heading.setAttribute("aria-label", `${title.textContent}; ${group.entries.length} saved calculation${group.entries.length === 1 ? "" : "s"}`);
        heading.title = `${localStamp(group.entries[0].savedAt)} → ${localStamp(group.entries.at(-1).savedAt)}`;
        const members = document.createElement("ol"); members.className = "memory-group-list"; members.setAttribute("aria-label", title.textContent + " calculations");
        details.append(heading, members); section.append(details); list.append(section);
        details.addEventListener("toggle", () => { if (open === details.open) return; open = details.open; groupExpansion.set(group.key, open); fitHeight(); });
        for (const entry of [...group.entries].reverse()) {
          const description = describe(entry);
          const row = document.createElement("li"); row.className = "memory-entry"; row.dataset.memoryId = entry.id;
          row.setAttribute("aria-current", String(active === entry.id));
          const heading = document.createElement("div"); heading.className = "memory-entry-heading"; heading.append(nameButton(entry));
          const changes = document.createElement("ul"); changes.className = "memory-changes"; changes.id = "memoryChanges-" + entry.id; changes.hidden = !expandedEntries.has(entry.id);
          for (const change of description.changes) { const item = document.createElement("li"); item.textContent = change.text; changes.append(item); }
          const toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "memory-expand"; toggle.disabled = restoring;
          toggle.setAttribute("aria-controls", changes.id); toggle.setAttribute("aria-expanded", String(!changes.hidden)); labelChangeToggle(entry, toggle);
          toggle.append(actionIcon("m9 5 7 7-7 7"));
          const edit = document.createElement("button"); edit.type = "button"; edit.className = "memory-rename"; edit.disabled = restoring;
          labelRename(entry, edit); edit.append(actionIcon("M16 3l5 5L8 21H3v-5L16 3ZM14 5l5 5"));
          heading.append(edit, toggle); row.append(heading, changes);
          members.append(row);
        }
      }
      fitHeight(); list.scrollTop = scrollTop;
      if (focusedEntry && focusClass) list.querySelector(`[data-memory-id="${CSS.escape(focusedEntry)}"] .${focusClass}`)?.focus({ preventScroll: true });
      else if (focusedGroup) list.querySelector(`[data-memory-group="${CSS.escape(focusedGroup)}"] > summary`)?.focus({ preventScroll: true });
    }
    function refreshGroups() {
      groupsDirty = true; clearTimeout(groupTimer);
      if (!pointerActive) groupTimer = setTimeout(() => { if (groupsDirty && !pointerActive && !nameEdit) render(); }, 0);
    }
    function actionIcon(pathData) {
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"); icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(icon.namespaceURI, "path"); path.setAttribute("d", pathData); icon.append(path); return icon;
    }
    function labelRename(entry, button) { button.setAttribute("aria-label", "Rename memory: " + entryName(entry)); button.title = "Rename"; }
    function nameButton(entry) {
      const button = document.createElement("button"); button.type = "button"; button.className = "memory-restore";
      button.dataset.memoryRestore = entry.id; button.disabled = restoring;
      button.setAttribute("aria-label", `Restore ${entryName(entry)}; ${entry.summary}; saved ${new Date(entry.savedAt).toLocaleString()}`);
      button.setAttribute("aria-haspopup", "menu"); button.setAttribute("aria-controls", "memoryMenu");
      button.title = `${new Date(entry.savedAt).toLocaleString()} · Right-click for actions; F2 to rename`;
      const title = document.createElement("strong"); title.textContent = entryName(entry); button.append(title); return button;
    }
    function labelChangeToggle(entry, button) {
      const label = `${button.getAttribute("aria-expanded") === "true" ? "Hide" : "Show"} ${describe(entry).initial ? "original settings" : "changes from original"}: ${entryName(entry)}`;
      button.setAttribute("aria-label", label); button.title = label;
    }
    function rename(id) {
      const entry = entries.find(entry => entry.id === id), button = list.querySelector(`[data-memory-restore="${CSS.escape(id)}"]`);
      if (!entry || !button || restoring) return;
      setExpanded(true);
      cancel();
      const input = document.createElement("input"), edit = button.parentNode.querySelector(".memory-rename"); edit.disabled = true;
      input.className = "memory-name-input"; input.type = "text"; input.maxLength = 100; input.value = entryName(entry).slice(0, 100); input.setAttribute("aria-label", "Memory name");
      nameEdit = input; button.replaceWith(input); input.focus({ preventScroll: true }); input.select();
      const finish = (commit, focus) => {
        if (nameEdit !== input) return;
        if (commit && !input.value.trim() && focus) { status("Enter a memory name.", true); return; }
        if (commit && input.value.trim()) { entry.name = input.value.trim().slice(0, 100); persist(entry); }
        const group = groupedEntries().find(group => group.entries.some(item => item.id === id)); if (group) groupExpansion.set(group.key, true);
        nameEdit = null; const replacement = nameButton(entry); input.replaceWith(replacement);
        edit.disabled = false; labelRename(entry, edit);
        labelChangeToggle(entry, replacement.parentNode.querySelector(".memory-expand"));
        if (focus) replacement.focus({ preventScroll: true });
        status(commit ? "Memory name updated." : "Rename cancelled.");
        if (focus) render(); else refreshGroups();
        fitHeight(); schedule();
      };
      input.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(event.key === "Enter", true); } });
      input.addEventListener("blur", () => finish(true, false));
    }
    function cancel() { clearTimeout(timer); timer = null; pending = null; }
    function capture() { try { return adapter.capture(); } catch (_) { return null; } }
    function save(candidate = capture(), announce = false) {
      cancel();
      if (!candidate) { if (announce) status("Finish a valid calculation or input edit first.", true); return null; }
      const fingerprint = signature(candidate.state), existing = entries.find(entry => signature(entry.state) === fingerprint);
      if (existing) { active = existing.id; render(); if (announce) status("This calculation is already saved."); return existing; }
      const entry = { ...clone(candidate), id: root.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, savedAt: new Date().toISOString() };
      if (!original) { original = clone(entry.state); originalSignature = signature(original); originalSettings = null; descriptions = new WeakMap(); }
      ignored = null;
      entries.unshift(entry); trim(); active = entry.id; persist(); render();
      if (persistent) status(announce ? "Calculation saved in this browser." : "Saved.");
      return entry;
    }
    function schedule() {
      if (restoring || nameEdit) return;
      const candidate = capture();
      if (!candidate) { cancel(); return; }
      const fingerprint = signature(candidate.state), existing = entries.find(entry => signature(entry.state) === fingerprint);
      if (fingerprint === ignored) { cancel(); return; }
      ignored = null;
      const nextActive = existing?.id || null;
      if (active !== nextActive) { active = nextActive; render(); }
      if (existing || !auto) { cancel(); return; }
      if (pending?.fingerprint === fingerprint) return;
      cancel(); pending = { fingerprint };
      timer = setTimeout(() => {
        const current = capture();
        if (current && signature(current.state) === fingerprint) save(current);
        else cancel();
      }, delay);
    }
    async function restore(id) {
      if (restoring) return;
      const entry = entries.find(item => item.id === id); if (!entry) return;
      setExpanded(true);
      if (auto) save(capture()); else cancel();
      restoring = true; render();
      try {
        const result = await adapter.restore(clone(entry.state));
        active = entry.id; status(result?.message || "Calculation restored and recalculated.");
        const group = groupedEntries().find(group => group.entries.some(item => item.id === id)); if (group) groupExpansion.set(group.key, true);
      } catch (error) { status(`Could not restore this calculation: ${error.message}`, true); }
      finally {
        restoring = false; render();
        list.querySelector(`[data-memory-restore="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      }
    }
    list.addEventListener("click", event => {
      const edit = event.target.closest(".memory-rename");
      if (edit) { rename(edit.closest("[data-memory-id]").dataset.memoryId); return; }
      const toggle = event.target.closest(".memory-expand");
      if (toggle) {
        const id = toggle.closest("[data-memory-id]").dataset.memoryId, entry = entries.find(entry => entry.id === id);
        const open = !expandedEntries.has(id); if (open) expandedEntries.add(id); else expandedEntries.delete(id);
        get(toggle.getAttribute("aria-controls")).hidden = !open; toggle.setAttribute("aria-expanded", String(open)); labelChangeToggle(entry, toggle); fitHeight(); return;
      }
      const button = event.target.closest("[data-memory-restore]");
      if (button) restore(button.dataset.memoryRestore);
    });
    function closeMenu(focus = false) {
      if (menu.hidden) return;
      menu.hidden = true;
      if (focus) (menuOrigin && list.querySelector(`[data-memory-restore="${CSS.escape(menuOrigin)}"]`) || summary).focus({ preventScroll: true });
    }
    function openMenu(target, x, y) {
      if (restoring) return;
      const row = target.closest("[data-memory-id]"); menuEntry = row?.dataset.memoryId || null; menuOrigin = menuEntry;
      const entry = entries.find(item => item.id === menuEntry), info = get("memoryMenuInfo");
      info.hidden = !entry; info.textContent = entry ? new Date(entry.savedAt).toLocaleString() : "";
      for (const action of ["restore", "rename", "delete"]) menu.querySelector(`[data-memory-action="${action}"]`).hidden = !entry;
      get("memoryClear").hidden = !entries.length;
      get("memoryAuto").setAttribute("aria-checked", String(auto));
      menu.hidden = false;
      menu.style.left = Math.max(12, Math.min(x, innerWidth - menu.offsetWidth - 12)) + "px";
      menu.style.top = Math.max(12, Math.min(y, innerHeight - menu.offsetHeight - 12)) + "px";
      menu.querySelector("button:not([hidden])").focus({ preventScroll: true });
    }
    panel.addEventListener("contextmenu", event => { event.preventDefault(); event.stopPropagation(); openMenu(event.target, event.clientX, event.clientY); });
    panel.addEventListener("keydown", event => {
      if (event.key === "F2" && !event.target.matches("input")) { const id = event.target.closest("[data-memory-id]")?.dataset.memoryId; if (id) { event.preventDefault(); rename(id); } return; }
      if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") {
        event.preventDefault(); const box = event.target.getBoundingClientRect(); openMenu(event.target, box.left + 8, box.bottom);
      }
    });
    menu.addEventListener("click", event => {
      const action = event.target.closest("[data-memory-action]")?.dataset.memoryAction, id = menuEntry;
      if (!action) return;
      closeMenu();
      if (action === "restore") { restore(id); return; }
      if (action === "rename") { rename(id); return; }
      if (action === "save") save(capture(), true);
      else if (action === "auto") { auto = !auto; get("memoryAuto").setAttribute("aria-checked", String(auto)); cancel(); persist(); if (auto) schedule(); status(auto ? "Autosave on." : "Autosave off."); }
      else if (action === "delete") {
        if (active === id) ignored = signature(capture()?.state);
        entries = entries.filter(entry => entry.id !== id); persist(); render(); status("Saved calculation deleted.");
      } else if (action === "clear") { cancel(); ignored = signature(capture()?.state); entries = []; active = null; original = null; originalSignature = null; originalSettings = null; descriptions = new WeakMap(); persist(); render(); status("Memory cleared."); }
      (menuOrigin && list.querySelector(`[data-memory-restore="${CSS.escape(menuOrigin)}"]`) || summary).focus({ preventScroll: true });
    });
    document.addEventListener("keydown", event => {
      if (menu.hidden) {
        if (event.key === "Escape" && expanded && !event.defaultPrevented && !nameEdit && adapter.canCollapse?.() !== false) { event.preventDefault(); setExpanded(false, true); }
        return;
      }
      const items = [...menu.querySelectorAll("button:not([hidden])")], index = items.indexOf(document.activeElement);
      const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length, Home: 0, End: items.length - 1 }[event.key];
      if (next !== undefined) { event.preventDefault(); items[next].focus(); }
      else if (event.key === "Escape" || event.key === "Tab") { if (event.key === "Escape") event.preventDefault(); closeMenu(true); }
    });
    document.addEventListener("pointerdown", event => { if (!menu.contains(event.target)) closeMenu(); });
    document.addEventListener("pointerdown", () => { suppressClickUntil = 0; pointerActive = true; }, true);
    const releasePointer = () => { pointerActive = false; if (groupsDirty) refreshGroups(); };
    document.addEventListener("pointerup", releasePointer, true); document.addEventListener("pointercancel", releasePointer, true);
    document.addEventListener("scroll", () => closeMenu(), true);
    root.addEventListener("resize", () => { closeMenu(); fitHeight(); });
    resizer.addEventListener("pointerdown", event => {
      if (event.button !== 0 || innerWidth <= 780 || !expanded) return;
      event.preventDefault(); event.stopPropagation(); closeMenu();
      drag = { id: event.pointerId, x: event.clientX, width: paneWidth };
      resizer.setPointerCapture(event.pointerId); workspace.classList.add("memory-resizing");
    });
    resizer.addEventListener("pointermove", event => { if (drag?.id === event.pointerId) setPaneWidth(drag.width + event.clientX - drag.x); });
    const finishResize = event => {
      if (drag?.id !== event.pointerId) return;
      drag = null; workspace.classList.remove("memory-resizing"); persist(); fitHeight();
    };
    resizer.addEventListener("pointerup", finishResize); resizer.addEventListener("pointercancel", finishResize); resizer.addEventListener("lostpointercapture", finishResize);
    resizer.addEventListener("keydown", event => {
      const value = { ArrowLeft: paneWidth - 20, ArrowRight: paneWidth + 20, Home: 220, End: 520 }[event.key];
      if (value === undefined) return;
      event.preventDefault(); event.stopPropagation(); setPaneWidth(value); persist();
    });
    // Long press exposes the same secondary actions without adding mobile buttons.
    const cancelPress = () => { if (press) clearTimeout(press.timer); press = null; };
    panel.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch" || event.target === resizer) return;
      cancelPress(); const { clientX: x, clientY: y, target } = event;
      press = { x, y, timer: setTimeout(() => { suppressClickUntil = performance.now() + 1000; openMenu(target, x, y); press = null; }, 550) };
    });
    panel.addEventListener("pointermove", event => { if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancelPress(); });
    panel.addEventListener("pointercancel", cancelPress);
    panel.addEventListener("pointerup", () => {
      cancelPress();
      if (!menu.hidden && performance.now() < suppressClickUntil) setTimeout(() => { if (!menu.hidden) menu.querySelector("button:not([hidden])").focus({ preventScroll: true }); }, 0);
    });
    document.addEventListener("click", event => { if (event.detail && performance.now() < suppressClickUntil) { event.preventDefault(); event.stopPropagation(); } }, true);
    panel.hidden = false; setExpanded(expanded); get("memoryAuto").setAttribute("aria-checked", String(auto));
    get("memoryClose").addEventListener("click", () => setExpanded(false, true));
    panel.addEventListener("toggle", () => {
      if (expanded === panel.open) return; // Ignore the queued initialization toggle.
      closeMenu(); setExpanded(panel.open);
    });
    const flush = () => { if (auto && pending && !restoring) save(capture()); };
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
    root.addEventListener("pagehide", flush);
    setPaneWidth(paneWidth); render(); if (auto) save(capture()); else schedule(); fitHeight();
    return { schedule, save: () => save(capture(), true), restore, flush, get entries() { return clone(entries); }, get restoring() { return restoring; } };
  }
  return create;
})(globalThis);

(function () {
  "use strict";

  const genericCurrents = [0.005, 0.02];
  // Illustrative indicator models are also available without the parts catalog.
  const presets = {
    red: { label: "Red", low: 1.8, high: 2 },
    orange: { label: "Orange", low: 1.8, high: 2.1 },
    yellow: { label: "Yellow", low: 1.9, high: 2.4 },
    green: { label: "Green", low: 2, high: 2.4 },
    blue: { label: "Blue", low: 2.9, high: 3.3 },
    white: { label: "White", low: 2.9, high: 3.2 },
    infrared: { label: "Infrared", low: 1.2, high: 1.4 }
  };
  const catalog = new Map();

  function isHttpsUrl(value) {
    return typeof value === "string" && value.startsWith("https://") && URL.canParse(value);
  }

  function validCatalogPart(part) {
    if (!part || typeof part.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(part.id)
      || !Object.hasOwn(presets, part.color) || !Array.isArray(part.points) || part.points.length !== 2
      || ![part.label, part.manufacturer, part.partNumber, part.package, part.type].every(value => typeof value === "string" && value.trim())
      || !isHttpsUrl(part.source?.url) || (part.source.designUrl !== undefined && !isHttpsUrl(part.source.designUrl))
      || !Number.isFinite(part.temperature?.celsius) || !["ambient", "junction", "solder point"].includes(part.temperature.reference)
      || !Number.isFinite(part.maxDcCurrentMa)
      || (part.color === "infrared" && !(Number.isFinite(part.peakWavelengthNm) && part.peakWavelengthNm > 0))) return false;
    const [low, high] = part.points;
    return part.points.every(point => point && Number.isFinite(point.currentMa) && point.currentMa > 0
      && Number.isFinite(point.volts) && point.volts > 0 && ["typical-table", "typical-curve"].includes(point.basis))
      && high.currentMa > low.currentMa && part.maxDcCurrentMa >= high.currentMa && high.volts > low.volts;
  }

  async function loadLedCatalog() {
    const root = new URL("../parts/LEDs/", document.baseURI);
    const read = async name => {
      const response = await fetch(new URL(name, root));
      return response.ok ? response.json() : null;
    };
    const index = await read("index.json");
    if (index?.schemaVersion !== 1 || !Array.isArray(index.files)) return;
    const files = index.files.filter(name => typeof name === "string" && /^[a-z]+\.json$/.test(name)
      && Object.hasOwn(presets, name.slice(0, -5)));
    const groups = await Promise.allSettled(files.map(read));
    for (const [index, group] of groups.entries()) {
      if (group.status !== "fulfilled" || !Array.isArray(group.value)) continue;
      const color = files[index].slice(0, -5);
      for (const part of group.value) {
        if (validCatalogPart(part) && part.color === color && !catalog.has(part.id)) catalog.set(part.id, part);
      }
    }
  }

  function referenceCurrents(led) {
    return led.part ? led.part.points.map(point => point.currentMa / 1000) : genericCurrents;
  }

  function referenceLabels(led) {
    return referenceCurrents(led).map(current => format(current, "A"));
  }

  function deviceName(led) {
    const part = led.part;
    if (!part) return presets[led.device].label;
    const wavelength = part.peakWavelengthNm ? ` (${part.peakWavelengthNm} nm)` : "";
    return `${part.manufacturer} ${part.partNumber}${wavelength}`;
  }

  function create(id) {
    return { id, device: "red", low: presets.red.low, high: presets.red.high, spread: 0 };
  }

  function valid(led) {
    if (!led || !Number.isSafeInteger(led.id) || led.id < 1 || !Object.hasOwn(presets, led.device)
      || (led.part !== undefined && (!validCatalogPart(led.part) || led.part.color !== led.device))
      || !Number.isFinite(led.low) || led.low <= 0 || !Number.isFinite(led.high) || led.high <= led.low
      || !Number.isFinite(led.spread) || led.spread < 0 || led.spread >= led.low) return false;
    const [lowCurrent, highCurrent] = referenceCurrents(led);
    return Number.isFinite((led.high - led.low) / (highCurrent - lowCurrent));
  }

  function curve(led, offset = 0) {
    const [lowCurrent, highCurrent] = referenceCurrents(led);
    const low = led.low + offset * led.spread, high = led.high + offset * led.spread;
    const upperSlope = (led.high - led.low) / (highCurrent - lowCurrent);
    const knee = Math.max(0, low - lowCurrent * upperSlope);
    return { low, high, lowCurrent, highCurrent, knee, lowerSlope: knee > 0 ? upperSlope : low / lowCurrent, upperSlope };
  }

  function dropAt({ low, high, lowCurrent, highCurrent, knee, lowerSlope, upperSlope }, current) {
    if (current === lowCurrent) return low;
    if (current === highCurrent) return high;
    return current < lowCurrent ? knee + current * lowerSlope : low + (current - lowCurrent) * upperSlope;
  }

  function string(leds, offset = 0) {
    const curves = leds.map(led => curve(led, offset));
    const knee = curves.reduce((total, diode) => total + diode.knee, 0);
    const drop = current => curves.reduce((total, diode) => total + dropAt(diode, current), 0);
    const breakpoints = [...new Set(curves.map(diode => diode.lowCurrent))].sort((a, b) => a - b);
    // Below or above each LED's first reference current, its model has a different slope.
    // Keep the segment boundaries for the entire string so Find Current inverts the same model.
    const segments = [0, ...breakpoints].map((start, index) => ({
      start, end: breakpoints[index] ?? Infinity, volts: start ? drop(start) : knee,
      slope: curves.reduce((total, diode) => total + (start < diode.lowCurrent ? diode.lowerSlope : diode.upperSlope), 0)
    }));
    return {
      knee,
      finite: segments.every(segment => Number.isFinite(segment.volts) && Number.isFinite(segment.slope)),
      voltageAt(current) { return current ? drop(current) : 0; },
      currentAt(voltage, resistance) {
        if (voltage <= knee) return 0;
        for (const { start, end, volts, slope } of segments) {
          const current = start + (voltage - volts - start * resistance) / (resistance + slope);
          if (current <= end) return Math.max(start, current);
        }
        return NaN;
      },
      dropsAt(current, voltage) {
        // With the string off, share the terminal voltage in proportion to each model knee.
        if (!current) return curves.map(diode => knee > 0 ? voltage * (diode.knee / knee) : 0);
        return curves.map(diode => dropAt(diode, current));
      }
    };
  }

  function solve({ mode, voltage, current, resistors, leds, tolerance }) {
    if (mode !== "voltage" && !(Number.isFinite(voltage) && voltage >= 0)) return { error: "Enter a nonnegative supply voltage." };
    if (mode !== "current" && !(Number.isFinite(current) && current >= 0)) return { error: "Enter a nonnegative target LED current." };
    const invalid = leds.find(led => !valid(led));
    if (invalid) {
      const [low, high] = invalid.part && !validCatalogPart(invalid.part) ? ["the lower current", "the higher current"] : referenceLabels(invalid);
      return { error: `For D${invalid.id}, enter a positive Vf at ${low}, a higher Vf at ${high}, and a variation smaller than the lower Vf.` };
    }
    const validTolerance = value => Number.isFinite(value) && value >= 0 && value < 100;
    if (!validTolerance(tolerance) || resistors.some(part => !validTolerance(part.tolerance))) return { error: "Enter tolerances from 0% up to, but below, 100%." };
    if (resistors.some(part => !(Number.isFinite(part.value) && part.value > 0))) return { error: "Enter a positive resistance for each resistor." };

    const add = values => values.reduce((total, value) => total + value, 0);
    const nominal = add(resistors.map(part => part.value));
    const model = string(leds);
    if (!model.finite || !Number.isFinite(nominal)) return { error: "These values exceed the calculator’s numeric range." };
    const turnOnVoltage = mode !== "voltage" && voltage <= model.knee ? model.knee : undefined;
    let values = resistors.map(part => part.value), resistance = nominal;
    if (mode === "resistance") {
      if (!(current > 0)) return { turnOnVoltage, error: "Enter a positive target LED current." };
      const targetVf = model.voltageAt(current);
      if (!Number.isFinite(targetVf)) return { error: "This operating point exceeds the calculator’s numeric range." };
      if (voltage <= targetVf) {
        return { turnOnVoltage, targetVf, targetDrops: model.dropsAt(current, voltage),
          error: "The supply must exceed the LED string’s forward voltage to calculate a positive resistance." };
      }
      resistance = (voltage - targetVf) / current;
      if (!(resistance > 0 && Number.isFinite(resistance))) return { error: "The solved resistance exceeds the calculator’s numeric range." };
      values = values.map(value => resistance * (value / nominal));
      if (values.some(value => !(value > 0))) return { error: "The solved resistor values exceed the calculator’s numeric range." };
    } else if (mode === "current") current = model.currentAt(voltage, resistance);
    else voltage = current * resistance + model.voltageAt(current);

    const power = voltage * current;
    const ledDrops = model.dropsAt(current, voltage);
    if (![voltage, current, power, ...ledDrops].every(Number.isFinite)) return { error: "This operating point exceeds the calculator’s numeric range." };
    const rRange = [-1, 1].map(sign => add(values.map((value, index) => value * (1 + sign * resistors[index].tolerance / 100))));
    const drivenByCurrent = mode === "voltage", drive = drivenByCurrent ? current : voltage;
    const limits = [-1, 1].map(sign => drive * (1 + sign * tolerance / 100));
    const ledCorners = [-1, 1].map(offset => string(leds, offset));
    const corners = ledCorners.flatMap(edge => rRange.flatMap(ohms => limits.map(input => {
      const amps = drivenByCurrent ? input : edge.currentAt(input, ohms);
      const volts = drivenByCurrent ? input * ohms + edge.voltageAt(input) : input;
      return { voltage: volts, current: amps, power: volts * amps };
    })));
    // Find Voltage also checks the LED string when the calculated supply is applied as a fixed voltage.
    const fixedSupplyCurrent = drivenByCurrent
      ? [ledCorners[1].currentAt(voltage, rRange[1]), ledCorners[0].currentAt(voltage, rRange[0])] : undefined;
    const ranges = { resistance: rRange };
    for (const key of ["voltage", "current", "power"]) {
      const readings = corners.map(corner => corner[key]);
      ranges[key] = [Math.min(...readings), Math.max(...readings)];
    }
    return { voltage, current, resistance, power, ranges, values, ledDrops, turnOnVoltage, fixedSupplyCurrent };
  }

  const byId = id => document.getElementById(id);
  const schematic = byId("schematic"), viewport = schematic.parentElement;
  const titleDefault = "LED Current", titleEditor = byId("titleEditor"), titleInput = byId("titleInput");
  const artwork = svg(schematic, "g", {}), editors = svg(schematic, "g", { "data-schematic-editors": "" });
  let state = { version: 1, mode: "current", voltage: 5, current: 0.02, tolerance: 0,
    leds: [create(1)], resistors: [{ id: 1, value: 150, tolerance: 1 }] };
  let nextResistor = 2, result, logo, build, memory;
  const drafts = new Set();

  function circuitTitle(snapshot = state) {
    return typeof snapshot.title === "string" && snapshot.title.trim() || titleDefault;
  }

  function setCircuitTitle(value) {
    const title = typeof value === "string" ? value.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim().slice(0, titleInput.maxLength) : "";
    if (title && title !== titleDefault) state.title = title;
    else delete state.title;
  }

  const prefixes = {
    q: 1e-30, r: 1e-27, y: 1e-24, z: 1e-21, a: 1e-18, f: 1e-15, p: 1e-12, n: 1e-9, µ: 1e-6, m: 1e-3,
    "": 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Z: 1e21, Y: 1e24, R: 1e27, Q: 1e30
  };
  const prefixOrder = Object.keys(prefixes);
  const fixedChoices = { V: ["m", ""], A: ["µ", "m", ""], Ω: ["", "k"] };

  function scaled(value, choices) {
    const magnitude = Number(Math.abs(value).toPrecision(5));
    const prefix = !value || (!choices && magnitude >= 1e33) ? ""
      : (choices ?? prefixOrder).findLast(key => magnitude >= prefixes[key]) ?? choices?.[0] ?? "";
    const precision = (value / prefixes[prefix]).toPrecision(5), number = Number(precision);
    return { prefix, amount: Number.isFinite(number) ? String(number) : precision };
  }

  function format(value, unit) {
    if (!Number.isFinite(value)) return "—";
    const { amount, prefix } = scaled(value);
    const display = amount.replace(/e([+-]?)(\d+)/, (_, sign, digits) =>
      `\u2009×\u200910${sign === "-" ? "⁻" : ""}${[...digits].map(digit => "⁰¹²³⁴⁵⁶⁷⁸⁹"[digit]).join("")}`);
    return `${display} ${prefix}${unit}`;
  }

  function roundVf(value) {
    return Number(value.toFixed(2));
  }

  function formatVf(value) {
    return Number.isFinite(value) ? `${roundVf(value)} V` : "—";
  }

  function parseQuantity(text, unit, defaultPrefix) {
    const input = text.trim().replaceAll("μ", "µ").replaceAll("u", "µ").replace(/ohms?$/i, "Ω");
    const match = input.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-zµΩ]{0,2})$/i);
    if (!match) return null;
    const suffix = match[2];
    const written = suffix.slice(-1).toUpperCase() === unit ? suffix.slice(0, -1) : suffix;
    const prefix = suffix ? written.replace("K", "k") : defaultPrefix;
    const value = Number(match[1]) * prefixes[prefix];
    return Number.isFinite(value) ? value : null;
  }

  function quantityField(host, id, label, unit, write, { preview = false, inline = false } = {}) {
    const field = byId("quantityTemplate").content.firstElementChild.cloneNode(true);
    const input = field.querySelector("input"), select = field.querySelector("select");
    const choices = fixedChoices[unit];
    let prefix, value, displayed;
    input.id = id;
    input.setAttribute("aria-label", label);
    select.setAttribute("aria-label", `${label} unit`);
    select.replaceChildren(...choices.map(key => new Option(key + unit, key)));
    host.append(field);

    const read = () => {
      if (input.value === displayed && select.value === prefix && Number.isFinite(value)) return value;
      const rkm = inline && /^(\d*)([RrKkM])(\d+)$/.exec(input.value.trim());
      if (rkm) return Number(`${rkm[1] || "0"}.${rkm[3]}`) * { R: 1, r: 1, K: 1000, k: 1000, M: 1e6 }[rkm[2]];
      return parseQuantity(input.value, unit, select.value);
    };
    const commit = () => {
      if (input.readOnly) return;
      drafts.delete(input);
      if (input.value === displayed && Number.isFinite(value)) { memory?.schedule(); return; }
      write(read());
      refresh();
    };
    input.addEventListener("input", () => {
      drafts.add(input);
      if (!preview) return;
      const next = input.value === displayed ? value : parseQuantity(input.value, unit, prefix);
      if (!Number.isFinite(next)) return;
      write(next);
      refresh();
    });
    input.addEventListener("change", () => { if (!inline || host.style.display === "none") commit(); });
    input.addEventListener("blur", () => { if (!inline && drafts.has(input)) commit(); });
    input.addEventListener("keydown", event => {
      if (inline) return;
      if (event.key === "Enter") input.blur();
      if (event.key === "Escape") {
        input.value = displayed;
        const hadDraft = drafts.delete(input);
        if (preview && hadDraft) { write(value); refresh(); }
        else memory?.schedule();
      }
    });
    select.addEventListener("change", () => {
      if (inline && host.style.display !== "none") return;
      const chosen = select.value;
      const next = input.value === displayed && Number.isFinite(value)
        ? (value / prefixes[prefix]) * prefixes[chosen] : parseQuantity(input.value, unit, chosen);
      write(Number.isFinite(next) ? next : null);
      refresh();
    });
    return {
      input, select, host, read,
      update(next, calculated = false) {
        if (!inline) host.style.display = calculated ? "none" : "";
        if (!calculated && drafts.has(input)) return;
        value = next;
        const validValue = Number.isFinite(value);
        const quantity = validValue ? scaled(value, choices) : { amount: calculated ? "—" : input.value, prefix: prefix ?? "" };
        prefix = quantity.prefix;
        displayed = quantity.amount;
        input.readOnly = calculated;
        select.disabled = calculated;
        input.setAttribute("aria-invalid", String(!validValue && !calculated));
        if (input.value !== displayed) input.value = displayed;
        select.value = prefix;
      }
    };
  }

  const voltageField = quantityField(svg(editors, "foreignObject", {}), "voltage", "Supply voltage", "V", value => { state.voltage = value; });
  const currentField = quantityField(svg(editors, "foreignObject", {}), "targetCurrent", "LED current", "A", value => { state.current = value; }, { preview: true });
  const toleranceEditor = svg(editors, "foreignObject", {});
  toleranceEditor.append(byId("driveToleranceTemplate").content.cloneNode(true));
  const driveTolerance = byId("driveTolerance"), customTolerance = byId("customTolerance");
  const customToleranceInput = byId("customToleranceInput");
  const toleranceChoices = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const resistorToleranceChoices = [0.1, 0.25, 0.5, 1, 2, 5];
  const variationChoices = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.5];
  const resistorFields = new Map(), ledColors = new Map();
  const tnpwFamilyId = "vishay-tnpw-e3";
  const resistanceDialog = byId("calculatedResistanceDialog"), resistorOptions = byId("resistorOptions"), resistorRatingsDialog = byId("resistorRatings");
  let resistorCatalog, resistorCatalogFailed, nearbyResistor;
  let resistorOptionContext, ratingResistor;
  const options = byId("partOptions"), partSettings = byId("partSettings");
  const constructionMenu = byId("constructionMenu");
  const addSeries = constructionMenu.querySelector("[data-connect]"), removeSeries = constructionMenu.querySelector("[data-component-action]");
  let selectedLed, constructionTarget, customToleranceWrite;

  function trackNumber(input, write, round = value => value) {
    const update = event => {
      const value = Number.isFinite(input.valueAsNumber) ? round(input.valueAsNumber) : null;
      if (event.type === "input") drafts.add(input);
      else {
        drafts.delete(input);
        if (value !== null && value !== input.valueAsNumber) input.value = value;
      }
      write(value);
      refresh();
    };
    input.addEventListener("input", update);
    input.addEventListener("change", update);
    input.addEventListener("blur", event => { if (drafts.has(input)) update(event); });
  }

  function constructionControl(key) {
    return artwork.querySelector(`[data-construction-control="${key}"]`);
  }

  function resistorChoiceControl(id) {
    return artwork.querySelector(`[data-resistance-choice="${id}"]`);
  }

  function closeResistorChoices(restoreFocus = false) {
    if (!nearbyResistor) return;
    const { id, value } = nearbyResistor;
    const { resistance } = resistorFields.get(id), trigger = resistorChoiceControl(id);
    nearbyResistor = undefined;
    drafts.delete(resistance.input);
    resistance.update(value, state.mode === "resistance");
    resistance.host.style.display = "none";
    if (resistanceDialog.open) resistanceDialog.close();
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }

  function positionResistorChoices() {
    const field = resistorFields.get(nearbyResistor.id), { host } = field.resistance;
    const [x, y, width, height] = field.valueBox;
    const compact = schematic.hasAttribute("data-compact");
    positionEditor(host, compact ? 12 : x, y, compact ? Number(schematic.getAttribute("width")) - 24 : width, height);
    field.inline.style.setProperty("--resistor-control-height", `${height}px`);
    field.inline.style.setProperty("--resistor-value-size", `${Math.floor(height * .65)}px`);
    host.setAttribute("height", Math.max(height, field.inline.scrollHeight));
  }

  function activeResistorChoice(index) {
    const { resistance, suggestions } = resistorFields.get(nearbyResistor.id);
    nearbyResistor.active = index;
    for (const [at, option] of [...suggestions.children].entries()) option.setAttribute("aria-selected", String(at === index));
    if (index < 0) resistance.input.removeAttribute("aria-activedescendant");
    else resistance.input.setAttribute("aria-activedescendant", suggestions.children[index].id);
  }

  function renderResistorChoices() {
    const { id, pool } = nearbyResistor, { resistance, suggestions, suggestionLabel, inlineError } = resistorFields.get(id);
    const value = resistance.read();
    const choices = value > 0 && Number.isFinite(value) ? [...pool].sort((a, b) =>
      Math.abs(a.resistanceOhms - value) - Math.abs(b.resistanceOhms - value) || a.resistanceOhms - b.resistanceOhms).slice(0, 6) : [];
    nearbyResistor.choices = choices;
    inlineError.hidden = true;
    resistance.input.removeAttribute("aria-invalid");
    suggestions.replaceChildren();
    activeResistorChoice(-1);
    suggestionLabel.textContent = choices.length ? "Nearest catalog values" : !(value > 0) ? "Enter a positive resistance"
      : resistorCatalog ? "No matching catalog grades" : resistorCatalogFailed ? "Resistor catalog unavailable" : "Loading resistor catalog…";
    for (const [index, part] of choices.entries()) {
      const button = document.createElement("button"), amount = document.createElement("span"), delta = document.createElement("small");
      const difference = (part.resistanceOhms / value - 1) * 100;
      button.type = "button";
      button.id = `resistor-suggestion-${id}-${index}`;
      button.tabIndex = -1;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      button.dataset.resistance = part.resistanceOhms;
      button.title = part.mpn;
      amount.textContent = format(part.resistanceOhms, "Ω");
      delta.textContent = Math.abs(difference) < 1e-9 ? "exact"
        : Math.abs(difference) < 1000 ? `${difference > 0 ? "+" : "−"}${Number(Math.abs(difference).toFixed(2))}%` : "";
      button.append(amount, delta);
      button.addEventListener("pointerdown", event => event.preventDefault());
      button.addEventListener("click", () => chooseResistorValue(index));
      suggestions.append(button);
    }
    resistance.input.setAttribute("aria-expanded", String(choices.length > 0));
    positionResistorChoices();
  }

  function openResistorChoices(id, activateFirst = false) {
    const index = state.resistors.findIndex(part => part.id === id), part = state.resistors[index];
    const calculated = state.mode === "resistance", value = resistorValue(part, index);
    if (calculated && !Number.isFinite(value)) return;
    if (nearbyResistor?.id === id) return;
    closeConstruction();
    closeResistorChoices();
    nearbyResistor = { id, value, calculated, pool: resistorValuePool(part, value) };
    const { resistance, inline, apply, more } = resistorFields.get(id);
    inline.toggleAttribute("data-calculated", calculated);
    apply.hidden = more.hidden = calculated;
    resistance.input.setAttribute("aria-label", calculated ? `R${id} calculated resistance; use arrow keys to choose a nearby catalog value` : `R${id} resistance`);
    editors.append(resistance.host);
    resistance.host.style.display = "";
    resistorChoiceControl(id).setAttribute("aria-expanded", "true");
    renderResistorChoices();
    if (activateFirst && nearbyResistor.choices.length) activeResistorChoice(0);
    resistance.input.focus({ preventScroll: true });
    resistance.input.select();
    resistance.host.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function chooseResistorValue(index) {
    const { id, value, calculated, choices } = nearbyResistor, part = choices[index];
    if (!part) return;
    activeResistorChoice(index);
    nearbyResistor.part = part;
    if (!calculated) { applyResistorChoice(state.mode); return; }
    byId("calculatedResistanceHelp").textContent = `Use ${format(part.resistanceOhms, "Ω")} for R${id} instead of the calculated ${format(value, "Ω")}? Choose what to calculate with ${part.mpn}.`;
    byId("calculatedResistanceError").hidden = true;
    resistanceDialog.showModal();
  }

  function acceptResistorValue(id) {
    const { resistance, inlineError } = resistorFields.get(id);
    const { active, calculated, choices } = nearbyResistor;
    if (active >= 0) { chooseResistorValue(active); return; }
    if (calculated) {
      if (choices.length) activeResistorChoice(0);
      return;
    }
    const value = resistance.read();
    if (!(value > 0) || !Number.isFinite(value)) {
      inlineError.textContent = "Enter a positive resistance.";
      inlineError.hidden = false;
      resistance.input.setAttribute("aria-invalid", "true");
      positionResistorChoices();
      resistance.input.focus();
      return;
    }
    const part = state.resistors.find(part => part.id === id);
    updateResistor(part, { value });
    refresh();
    resistorChoiceControl(id)?.focus({ preventScroll: true });
  }

  function assignedResistor(part, value = part.value) {
    const catalog = part.catalog;
    return catalog?.familyId === tnpwFamilyId && catalog.tolerancePct === part.tolerance
      && catalog.case === resistorFootprint(part) && Math.abs(value / catalog.resistanceOhms - 1) < 1e-12 ? catalog : null;
  }

  function updateResistor(part, fields) {
    const footprint = resistorFootprint(part);
    Object.assign(part, fields);
    if (!assignedResistor(part)) {
      part.footprint ??= footprint;
      delete part.catalog;
    }
  }

  function applyResistorChoice(mode) {
    if (!nearbyResistor?.part) return;
    const { id, part: catalog, calculated } = nearbyResistor;
    const { resistanceOhms, tolerancePct } = catalog;
    const resistors = state.resistors.map((part, index) => {
      if (part.id !== id && !calculated) return part;
      const next = { ...part };
      updateResistor(next, part.id === id
        ? { value: resistanceOhms, tolerance: tolerancePct, footprint: catalog.case, catalog }
        : { value: result.values[index] });
      return next;
    });
    const next = calculated ? { ...state, mode, resistors, voltage: result.voltage, current: result.current }
      : { ...state, resistors };
    const error = calculated && solve(next).error;
    if (error) {
      const output = byId("calculatedResistanceError");
      output.textContent = error;
      output.hidden = false;
      return;
    }
    closeResistorChoices();
    state = next;
    refresh();
    resistorChoiceControl(id)?.focus({ preventScroll: true });
  }

  function openConstruction(target, clientX, clientY) {
    closeResistorChoices();
    closeConstruction();
    const { diode, id, key } = target;
    const parts = diode ? state.leds : state.resistors;
    const type = diode ? "LED" : "resistor";
    constructionTarget = target;
    const label = byId("constructionTarget");
    label.textContent = diode ? "LED actions" : `R${id}`;
    label.hidden = diode;
    addSeries.textContent = `Add ${type} in series`;
    removeSeries.textContent = `Remove ${type}`;
    removeSeries.disabled = parts.length === 1;
    removeSeries.hidden = !diode && removeSeries.disabled;
    constructionMenu.hidden = false;
    addSeries.focus({ preventScroll: true });
    const control = constructionControl(key);
    control.setAttribute("aria-expanded", "true");
    const bounds = control.getBoundingClientRect(), { clientWidth, clientHeight } = document.documentElement;
    constructionMenu.style.left = `${Math.max(12, Math.min(clientX ?? bounds.left, clientWidth - constructionMenu.offsetWidth - 12))}px`;
    constructionMenu.style.top = `${Math.max(12, Math.min(clientY ?? bounds.bottom, clientHeight - constructionMenu.offsetHeight - 12))}px`;
  }

  function closeConstruction(restoreFocus = false) {
    if (constructionMenu.hidden) return;
    constructionMenu.hidden = true;
    const control = constructionControl(constructionTarget.key);
    control?.setAttribute("aria-expanded", "false");
    if (restoreFocus) control?.focus({ preventScroll: true });
    constructionTarget = undefined;
  }

  function availableLedId() {
    const used = new Set(state.leds.map(led => led.id));
    let id = 1;
    while (used.has(id)) id++;
    return id;
  }

  function insertSeriesPart(diode, id) {
    const parts = diode ? state.leds : state.resistors;
    const added = diode ? create(availableLedId()) : { id: nextResistor++, value: 150, tolerance: 1 };
    parts.splice(parts.findIndex(part => part.id === id) + 1, 0, added);
    return added.id;
  }

  function removeSeriesPart(diode, id) {
    const parts = diode ? state.leds : state.resistors;
    const index = parts.findIndex(part => part.id === id);
    if (parts.length === 1 || index < 0) return null;
    parts.splice(index, 1);
    return parts[Math.min(index, parts.length - 1)].id;
  }

  function updateForwardSummary() {
    const summary = partSettings.querySelector("[data-forward-summary]");
    if (!summary || !selectedLed) return;
    const index = state.leds.findIndex(led => led.id === selectedLed);
    const drop = formatVf((result.targetDrops ?? result.ledDrops)?.[index]);
    summary.textContent = result.targetDrops ? `This LED needs about ${drop} at the ${format(state.current, "A")} target.`
      : result.error ? "Enter valid model values to estimate the forward voltage."
      : result.current === 0 ? `At 0 A, ${drop} is across this LED.`
      : `At ${format(result.current, "A")}, the estimated Vf is ${drop}.`;
    const part = state.leds[index];
    const current = result.targetDrops ? state.current : result.current;
    if (part.part && current > 0) {
      const [low, high] = referenceCurrents(part);
      if (current < low || current > high) summary.textContent += " This current is outside the preset’s reference range.";
    }
    for (const choice of partSettings.querySelector('[data-led-field="spread"]').options) {
      if (choice.value && choice.value !== "custom") choice.disabled = Number(choice.value) >= part.low && part.low > 0;
    }
  }

  function setupVariation(part) {
    const select = partSettings.querySelector('[data-led-field="spread"]');
    const custom = partSettings.querySelector("[data-custom-vf]"), input = custom.querySelector("input");
    const values = [...new Set([...variationChoices, part.spread])].filter(Number.isFinite).sort((a, b) => a - b);
    select.replaceChildren(...values.map(value => new Option(`±${formatVf(value)}`, value)), new Option("Custom…", "custom"));
    if (!Number.isFinite(part.spread)) {
      const unset = new Option("—", "");
      unset.disabled = true;
      select.prepend(unset);
    }
    select.value = part.spread ?? "";
    trackNumber(input, value => { part.spread = value; }, roundVf);
    select.addEventListener("change", () => {
      custom.hidden = select.value !== "custom";
      if (!custom.hidden) {
        input.value = Number.isFinite(part.spread) ? roundVf(part.spread) : "";
        input.focus();
        input.select();
        return;
      }
      drafts.delete(input);
      part.spread = Number(select.value);
      refresh();
    });
  }

  function openLedModel(id) {
    closeConstruction();
    const part = state.leds.find(part => part.id === id);
    selectedLed = id;
    byId("partOptionsTitle").textContent = `D${id} forward voltage`;
    partSettings.replaceChildren(byId("ledTemplate").content.cloneNode(true));
    const [low, high] = referenceLabels(part);
    partSettings.querySelector('[data-vf-current="low"]').textContent = low;
    partSettings.querySelector('[data-vf-current="high"]').textContent = high;
    if (part.part) {
      const { package: footprint, type, temperature, maxDcCurrentMa, points, source } = part.part;
      const details = partSettings.querySelector("[data-led-source]");
      const link = details.querySelector("a");
      link.textContent = deviceName(part);
      link.href = source.url;
      details.querySelector("[data-led-package]").textContent = `${type} · ${footprint}`;
      if (source.designUrl) {
        const design = details.querySelector("[data-led-design]");
        design.querySelector("a").href = source.designUrl;
        design.hidden = false;
      }
      const estimated = points.some(point => point.basis === "typical-curve") ? " Values read from graphs are approximate." : "";
      const pulsed = points.some(point => point.pulseWidthUs || point.pulseWidthUsMax) ? " The Vf data include pulse measurements." : "";
      details.querySelector("[data-led-conditions]").textContent =
        `Typical Vf at ${temperature.celsius} °C (${temperature.reference}).${estimated}${pulsed} The absolute DC limit is ${format(maxDcCurrentMa / 1000, "A")} under the datasheet’s conditions.`;
      details.hidden = false;
    }
    for (const input of partSettings.querySelectorAll("input[data-led-field]")) {
      const name = input.dataset.ledField;
      input.value = Number.isFinite(part[name]) ? roundVf(part[name]) : "";
      trackNumber(input, value => { part[name] = value; }, roundVf);
    }
    setupVariation(part);
    updateForwardSummary();
    options.showModal();
  }

  function syncResistorFields() {
    for (const [id, field] of resistorFields) {
      if (state.resistors.some(part => part.id === id)) continue;
      drafts.delete(field.resistance.input);
      field.resistance.host.remove();
      field.toleranceHost.remove();
      field.footprintHost.remove();
      resistorFields.delete(id);
    }
    for (const part of state.resistors) {
      if (resistorFields.has(part.id)) continue;
      const id = part.id, findPart = () => state.resistors.find(entry => entry.id === id);
      const resistance = quantityField(svg(editors, "foreignObject", {}), `resistance-${id}`, `R${id} resistance`, "Ω", value => {
        updateResistor(findPart(), { value });
      }, { inline: true });
      const { host, input, select: unit } = resistance, inline = document.createElement("div");
      const nearby = document.createElement("div"), suggestionLabel = document.createElement("div"), suggestions = document.createElement("div");
      const apply = document.createElement("button"), more = document.createElement("button"), inlineError = document.createElement("p");
      host.style.display = "none";
      inline.className = "resistor-inline";
      inline.id = `resistor-editor-${id}`;
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-controls", `resistor-nearby-${id}`);
      input.setAttribute("enterkeyhint", "done");
      apply.type = more.type = "button";
      apply.textContent = "✓";
      apply.setAttribute("aria-label", "Apply resistance");
      more.className = "schematic-nearby-more";
      more.textContent = "Options";
      nearby.className = "schematic-nearby";
      suggestionLabel.className = "schematic-nearby-label";
      suggestions.id = `resistor-nearby-${id}`;
      suggestions.setAttribute("role", "listbox");
      suggestions.setAttribute("aria-label", "Nearest resistor values");
      inlineError.className = "resistor-inline-error";
      inlineError.setAttribute("role", "alert");
      inlineError.hidden = true;
      const row = input.parentElement;
      row.append(apply);
      nearby.append(suggestionLabel, suggestions);
      inline.append(row, nearby, inlineError, more);
      host.append(inline);
      const updateChoices = () => { if (nearbyResistor?.id === id) renderResistorChoices(); };
      input.addEventListener("input", updateChoices);
      unit.addEventListener("change", updateChoices);
      apply.addEventListener("click", () => acceptResistorValue(id));
      more.addEventListener("click", () => openResistorOptions(id));
      host.addEventListener("focusout", () => setTimeout(() => {
        if (nearbyResistor?.id === id && !resistanceDialog.open && !host.contains(document.activeElement)) closeResistorChoices();
      }, 0));
      host.addEventListener("keydown", event => {
        if (nearbyResistor?.id !== id || event.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          closeResistorChoices(true);
        } else if (event.target === input && event.key === "Enter") {
          event.preventDefault();
          acceptResistorValue(id);
        } else if (event.target === input && ["ArrowDown", "ArrowUp"].includes(event.key) && nearbyResistor.choices.length) {
          event.preventDefault();
          const { choices, active } = nearbyResistor, step = event.key === "ArrowDown" ? 1 : -1;
          activeResistorChoice(active < 0 ? (step === 1 ? 0 : choices.length - 1) : (active + step + choices.length) % choices.length);
        }
      });
      const toleranceHost = svg(editors, "foreignObject", {}), select = document.createElement("select");
      select.className = "schematic-tolerance resistor-tolerance";
      select.id = `tolerance-${id}`;
      select.setAttribute("aria-label", `R${id} tolerance (%)`);
      toleranceHost.append(select);
      const updateTolerance = toleranceField(select, () => findPart().tolerance, value => {
        const part = findPart(), selected = assignedResistor(part);
        const catalog = selected && exactResistorPart(part.value, value, resistorFootprint(part), selected.tcrCode);
        updateResistor(part, { tolerance: value, catalog });
      }, resistorToleranceChoices);
      const footprintHost = svg(editors, "foreignObject", {}), footprint = document.createElement("select");
      footprint.className = "schematic-tolerance resistor-footprint";
      footprint.id = `footprint-${id}`;
      footprint.setAttribute("aria-label", `R${id} footprint`);
      footprint.addEventListener("change", () => {
        const part = findPart();
        if (!resistorFootprints().includes(footprint.value)) return;
        setResistorFootprint(part, footprint.value, assignedResistor(part));
        refresh();
      });
      footprintHost.append(footprint);
      resistorFields.set(id, { resistance, inline, apply, more, suggestions, suggestionLabel, inlineError,
        toleranceHost, updateTolerance, footprintHost, footprint });
    }
  }

  function syncLedColors() {
    for (const [id, field] of ledColors) {
      if (state.leds.some(led => led.id === id)) continue;
      field.host.remove();
      ledColors.delete(id);
    }
    for (const led of state.leds) {
      let field = ledColors.get(led.id);
      if (!field) {
        const host = svg(editors, "foreignObject", {}), select = document.createElement("select");
        const control = document.createElement("div"), label = document.createElement("span");
        control.className = "schematic-device";
        label.className = "schematic-device-label";
        label.setAttribute("aria-hidden", "true");
        select.className = "schematic-color";
        select.dataset.ledColor = led.id;
        select.setAttribute("aria-label", `D${led.id} LED device`);
        select.addEventListener("change", () => {
          const active = state.leds.find(part => part.id === led.id), key = select.value;
          const part = catalog.get(key) ?? (active.part?.id === key ? active.part : undefined);
          if (part) {
            active.device = part.color;
            active.part = part;
            [active.low, active.high] = part.points.map(point => point.volts);
          } else {
            active.device = key;
            delete active.part;
            active.low = presets[key].low;
            active.high = presets[key].high;
          }
          if (active.spread >= active.low) active.spread = 0;
          refresh();
        });
        control.append(select, label);
        host.append(control);
        field = { host, select, label, catalogSize: -1 };
        ledColors.set(led.id, field);
      }
      // A saved circuit can still show its selected part if the catalog is unavailable.
      const savedPart = led.part && !catalog.has(led.part.id) ? led.part : undefined;
      if (field.catalogSize !== catalog.size || field.savedPart !== savedPart) {
        const parts = [...catalog.values()];
        if (savedPart) parts.push(savedPart);
        const groups = Object.entries(presets).map(([key, preset]) => {
          const generic = new Option(preset.label, key);
          const devices = parts.filter(part => part.color === key);
          if (!devices.length) return generic;
          const group = document.createElement("optgroup");
          group.label = preset.label;
          group.append(generic, ...devices.map(part => {
            const footprint = part.package.replace(/ SMD$/, "");
            const option = new Option(`${part.label} (${footprint})`, part.id);
            option.title = `${part.manufacturer} ${part.partNumber} · ${part.type} · ${part.package}`;
            return option;
          }));
          return group;
        });
        field.select.replaceChildren(...groups);
        field.catalogSize = catalog.size;
        field.savedPart = savedPart;
      }
      field.select.value = led.part?.id ?? led.device;
      field.select.title = led.part ? `${deviceName(led)} · ${led.part.package}` : deviceName(led);
      field.label.textContent = led.part?.label ?? presets[led.device].label;
    }
  }

  function toleranceField(select, read, write, choices = toleranceChoices) {
    const min = choices[0], max = choices === resistorToleranceChoices ? choices.at(-1) : 100;
    select.addEventListener("change", () => {
      if (select.value === "custom") {
        select.value = read();
        customToleranceWrite = write;
        customToleranceInput.min = min;
        customToleranceInput.max = max;
        customToleranceInput.value = read();
        customToleranceInput.setCustomValidity("");
        customTolerance.showModal();
        customToleranceInput.select();
        return;
      }
      write(Number(select.value));
      refresh();
    });
    return () => {
      const value = read();
      const options = [...select.options], selected = options.find(option => option.value === String(value));
      if (!selected || options.some(option => option.disabled && option !== selected)) {
        const values = [...new Set([...choices, value])].sort((a, b) => a - b);
        select.replaceChildren(...values.map(entry => {
          const option = new Option(`±${entry}%`, entry);
          // Display a recalled out-of-range tolerance without offering it for new designs.
          option.disabled = entry < min || entry > max;
          return option;
        }), new Option("Custom…", "custom"));
      }
      select.value = value;
    };
  }

  const updateDriveTolerance = toleranceField(driveTolerance, () => state.tolerance, value => { state.tolerance = value; });
  customToleranceInput.addEventListener("input", () => customToleranceInput.setCustomValidity(""));
  byId("cancelTolerance").addEventListener("click", () => customTolerance.close());
  customTolerance.addEventListener("close", () => { if (!customTolerance.open) customToleranceWrite = undefined; });
  customTolerance.querySelector("form").addEventListener("submit", event => {
    event.preventDefault();
    if (!customToleranceWrite) return;
    const value = customToleranceInput.valueAsNumber;
    if (!(value >= 0 && value < 100)) {
      customToleranceInput.setCustomValidity("Enter a tolerance from 0% up to, but below, 100%.");
      customToleranceInput.reportValidity();
      return;
    }
    customToleranceWrite(value);
    customTolerance.close();
    refresh();
  });
  byId("partOptionsClose").addEventListener("click", () => options.close());
  constructionMenu.addEventListener("click", event => {
    const action = event.target.closest("button:not([hidden]):not(:disabled)");
    if (!action || !constructionTarget) return;
    const { diode, id } = constructionTarget;
    const nextId = action === addSeries ? insertSeriesPart(diode, id) : removeSeriesPart(diode, id);
    if (nextId === null) return;
    closeConstruction();
    refresh();
    constructionControl(`${diode ? "D" : "R"}${nextId}-symbol`)?.focus();
  });
  constructionMenu.addEventListener("keydown", event => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      closeConstruction(true);
    } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const buttons = [...constructionMenu.querySelectorAll("button:not([hidden]):not(:disabled)")];
      const index = buttons.indexOf(document.activeElement);
      buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length].focus();
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!constructionMenu.contains(event.target)) closeConstruction();
    if (!titleEditor.contains(event.target)) closeTitleEditor(false, false);
    if (nearbyResistor && !resistanceDialog.open && !resistorFields.get(nearbyResistor.id).resistance.host.contains(event.target)
        && !event.target.closest("[data-resistance-choice]")) closeResistorChoices();
  });
  document.addEventListener("scroll", event => {
    if (!constructionMenu.contains(event.target)) closeConstruction(true);
  }, true);
  window.addEventListener("resize", () => closeConstruction(true));
  byId("calculatedResistanceCancel").addEventListener("click", () => resistanceDialog.close());
  resistanceDialog.addEventListener("close", () => {
    if (!resistanceDialog.open && nearbyResistor?.part) {
      delete nearbyResistor.part;
      resistorFields.get(nearbyResistor.id).resistance.input.focus({ preventScroll: true });
    }
  });
  for (const button of resistanceDialog.querySelectorAll("[data-resistance-solve]")) {
    button.addEventListener("click", () => applyResistorChoice(button.dataset.resistanceSolve));
  }
  options.addEventListener("close", () => {
    if (!selectedLed || options.open) return;
    for (const input of partSettings.querySelectorAll("input")) drafts.delete(input);
    artwork.querySelector(`[data-part-options="D${selectedLed}"]`)?.focus();
    selectedLed = undefined;
    memory?.schedule();
  });
  for (const button of document.querySelectorAll("[data-mode]")) button.addEventListener("click", () => {
    if (state.mode === button.dataset.mode) return;
    if (!result.error) {
      state.voltage = result.voltage;
      state.current = result.current;
      if (state.mode === "resistance") state.resistors.forEach((part, index) => updateResistor(part, { value: result.values[index] }));
    }
    state.mode = button.dataset.mode;
    refresh();
  });

  function currentExtreme(index) {
    const current = result.ranges?.current[index], fixed = result.fixedSupplyCurrent?.[index];
    const fixedSupply = Number.isFinite(fixed) && (!Number.isFinite(current) || (index === 0 ? fixed < current : fixed > current));
    return { current: fixedSupply ? fixed : current, fixedSupply };
  }

  function currentCorner(index, fixedSupply) {
    if (state.mode === "voltage" && !fixedSupply) return `At the ${index === 0 ? "low" : "high"} end of the entered current tolerance`;
    const supply = format(fixedSupply ? result.voltage : result.ranges.voltage[index], "V");
    const resistance = format(result.ranges.resistance[1 - index], "Ω");
    const vf = state.leds.some(led => led.spread > 0) ? ` with ${index === 0 ? "high" : "low"} LED Vf` : "";
    return `At ${fixedSupply ? `the calculated ${supply} supply` : supply} and ${resistance} total resistance${vf}`;
  }

  const lowCurrentGuideline = 1e-3;

  function updateLowCurrentPrompt(off) {
    const prompt = byId("lowCurrentPrompt"), [title, body] = prompt.children;
    const tooLow = amps => Number.isFinite(amps) && amps < lowCurrentGuideline * (1 - 1e-12);
    const { current: minimum, fixedSupply } = currentExtreme(0);
    const nominalLow = off || tooLow(result.current), possibleLow = !nominalLow && tooLow(minimum);
    prompt.hidden = !nominalLow && !possibleLow;
    if (prompt.hidden) return;
    const heading = possibleLow ? "Possible low LED current" : "Low LED current";
    const guideline = format(lowCurrentGuideline, "A");
    const message = possibleLow
      ? `Nominal current is ${format(result.current, "A")}, meeting the ${guideline} guideline. ${currentCorner(0, fixedSupply)}, ${minimum === 0 ? "the LEDs could turn off (0 A)" : `current could fall to ${format(minimum, "A")}`}.`
      : `Below ${guideline}, check the LED’s light output for your application.`;
    if (title.textContent !== heading) title.textContent = heading;
    if (body.textContent !== message) body.textContent = message;
  }

  function exceedsCurrentLimit(amps, limit) {
    // Ignore rounding noise when the nominal current equals the rating.
    return amps > limit * (1 + 1e-12);
  }

  function updateOverCurrentPrompt() {
    const target = Boolean(result.targetDrops);
    const current = target ? state.current : result.current;
    const { current: maximum, fixedSupply } = currentExtreme(1);
    const upper = Number.isFinite(maximum) ? maximum : current;
    const limit = Math.min(...state.leds.filter(led => led.part).map(led => led.part.maxDcCurrentMa / 1000));
    const generic = state.leds.find(led => !led.part);
    const advisory = 0.02;
    const reading = target ? "The target current" : "The LED current";
    const prompt = byId("overCurrentPrompt");
    let heading, message;
    if (exceedsCurrentLimit(upper, limit)) {
      const led = state.leds.find(led => led.part?.maxDcCurrentMa / 1000 === limit);
      const rating = `D${led.id}’s continuous-current limit of ${format(limit, "A")}`;
      const nominalOver = exceedsCurrentLimit(current, limit);
      heading = nominalOver ? "LED overcurrent" : "Possible LED overcurrent";
      message = nominalOver ? `${reading} of ${format(current, "A")} exceeds ${rating}.`
        : `Nominal current is ${format(current, "A")}, within ${rating}. ${currentCorner(1, fixedSupply)}, current could reach ${format(upper, "A")}.`;
    } else if (generic && exceedsCurrentLimit(upper, advisory)) {
      heading = "Possible LED overcurrent";
      const guideline = `the generic ${format(advisory, "A")} guideline`;
      const note = exceedsCurrentLimit(current, advisory) ? `${reading} is ${format(current, "A")}, above ${guideline}.`
        : `Nominal current is ${format(current, "A")}. ${currentCorner(1, fixedSupply)}, current could reach ${format(upper, "A")}, above ${guideline}.`;
      message = `${note} Check D${generic.id}’s datasheet for its limit.`;
    }
    prompt.hidden = !message;
    if (message) {
      const [title, body] = prompt.children;
      if (title.textContent !== heading) title.textContent = heading;
      if (body.textContent !== message) body.textContent = message;
    }
    return !prompt.hidden;
  }

  function refresh() {
    closeResistorChoices();
    result = solve(state);
    const status = byId("calculationStatus"), solving = state.mode;
    status.hidden = !result.error;
    status.textContent = result.error || "";
    for (const button of document.querySelectorAll("[data-mode]")) button.setAttribute("aria-pressed", String(button.dataset.mode === solving));
    voltageField.update(solving === "voltage" ? result.voltage : state.voltage, solving === "voltage");
    currentField.update(solving === "current" ? result.current : state.current, solving === "current");
    driveTolerance.setAttribute("aria-label", solving === "voltage" ? "Current tolerance (%)" : "Supply tolerance (%)");
    updateDriveTolerance();
    syncLedColors();
    syncResistorFields();
    state.resistors.forEach((part, index) => {
      const field = resistorFields.get(part.id);
      field.resistance.update(resistorValue(part, index), solving === "resistance");
      field.updateTolerance();
      updateResistorFootprint(field.footprint, resistorFootprint(part));
    });
    for (const id of ["ltspiceDownload", "markdownDownload"]) byId(id).disabled = Boolean(result.error);
    const prompt = byId("designPrompt");
    const off = result.turnOnVoltage !== undefined;
    const overCurrent = updateOverCurrentPrompt();
    updateLowCurrentPrompt(off);
    // Give the overcurrent warning priority and ignore rounding noise at the advisory threshold.
    byId("highCurrentPrompt").hidden = overCurrent || !(result.current > 0.01 * (1 + 1e-12));
    prompt.hidden = !off && result.targetVf === undefined;
    if (!prompt.hidden) {
      const title = byId("designPromptTitle"), message = byId("designPromptText");
      const heading = off ? "LEDs are off" : "More supply voltage needed";
      const turnOn = off ? `The modeled turn-on voltage is about ${formatVf(result.turnOnVoltage)}. ` : "";
      const description = result.targetVf === undefined ? turnOn + "Raise the supply voltage or use fewer LEDs in series."
        : turnOn + `At ${format(state.current, "A")}, the LEDs need about ${formatVf(result.targetVf)}. Use a higher supply voltage to leave room for the resistor.`;
      if (title.textContent !== heading) title.textContent = heading;
      if (message.textContent !== description) message.textContent = description;
    }
    if (options.open) updateForwardSummary();
    drawCircuit();
    renderCharacteristics();
    renderPartsList();
    memory?.schedule();
  }

  const colors = { net: "#54d2ff", known: "#6ee7ac", calculated: "#ff8e8e", missing: "#ffcf73", muted: "#a8bece" };
  const lead = 20;
  const quantities = [
    ["voltage", "Supply voltage", "V", "#75d5ff", "#12354b"],
    ["current", "LED current", "A", "#81e6b8", "#143d35"],
    ["resistance", "Limiting resistance", "Ω", "#ffd083", "#44331c"],
    ["power", "Total power", "W", "#d0acff", "#2c2348"]
  ];

  function svg(host, name, attrs, content) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    host.append(node);
    return node;
  }

  function line(host, x1, y1, x2, y2, stroke = colors.net) {
    return svg(host, "line", { x1, y1, x2, y2, stroke });
  }

  function text(host, x, y, content, size, fill, attrs = {}) {
    return svg(host, "text", { x, y, fill, "font-size": size, "font-family": "Consolas, monospace", ...attrs }, content);
  }

  function fit(node, width) {
    const length = node.getComputedTextLength();
    if (length > width) node.setAttribute("font-size", +node.getAttribute("font-size") * width / length);
  }

  function wrapTitle(value, max) {
    const lines = [];
    while ([...value].length > max) {
      const prefix = [...value].slice(0, max + 1).join(""), space = prefix.lastIndexOf(" ");
      const end = space > 0 ? space : [...prefix].slice(0, max).join("").length;
      lines.push(value.slice(0, end));
      value = value.slice(end).trimStart();
    }
    return [...lines, value];
  }

  function drawCircuitTitle(title, lines, width, narrow) {
    const control = svg(artwork, "g", { id: "schematicTitle", "data-circuit-title": "", tabindex: 0, role: "button",
      "aria-label": `Edit circuit title: ${title}`, "aria-controls": titleEditor.id });
    for (const [index, line] of lines.entries()) {
      fit(text(control, width / 2, 112 + index * 24, line, narrow ? 20 : 34, "#eaf6ff",
        { "text-anchor": "middle", "font-weight": 600 }), width - 44);
    }
    const box = control.getBBox(), height = Math.max(narrow ? 44 : 34, box.height + 8);
    const hit = svg(control, "rect", { x: box.x - 8, y: box.y - (height - box.height) / 2,
      width: box.width + 16, height, rx: 6, fill: "transparent", "data-editor-only": "" });
    control.prepend(hit);
    control.addEventListener("pointerdown", event => {
      if (event.button === 0 && drafts.has(document.activeElement)) event.preventDefault();
    });
    control.addEventListener("click", openTitleEditor);
    control.addEventListener("keydown", event => {
      if (!["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      openTitleEditor();
    });
  }

  function positionTitleEditor() {
    if (titleEditor.hidden) return;
    const label = byId("schematicTitle").getBoundingClientRect(), frame = viewport.getBoundingClientRect();
    const width = Math.min(Math.max(260, label.width), viewport.clientWidth - 32);
    titleEditor.style.width = `${width}px`;
    titleEditor.style.left = `${(viewport.clientWidth - width) / 2}px`;
    const headerBottom = artwork.querySelector("[data-circuit-build-label]").getBoundingClientRect().bottom;
    const top = Math.max((label.top + label.bottom - titleEditor.offsetHeight) / 2, headerBottom + 4);
    titleEditor.style.top = `${top - frame.top}px`;
  }

  function openTitleEditor() {
    if (!titleEditor.hidden) return;
    closeConstruction();
    closeResistorChoices();
    titleInput.value = circuitTitle();
    drafts.add(titleInput);
    titleEditor.hidden = false;
    positionTitleEditor();
    titleInput.focus({ preventScroll: true });
    titleInput.select();
    titleEditor.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function closeTitleEditor(commit, restoreFocus = true) {
    if (titleEditor.hidden) return;
    titleEditor.hidden = true;
    drafts.delete(titleInput);
    if (commit) {
      setCircuitTitle(titleInput.value);
      drawCircuit();
    }
    memory?.schedule();
    if (restoreFocus) byId("schematicTitle").focus({ preventScroll: true });
  }

  titleEditor.addEventListener("submit", event => { event.preventDefault(); closeTitleEditor(true); });
  titleEditor.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    closeTitleEditor(false);
  });
  titleEditor.querySelector("button").addEventListener("pointerdown", event => event.preventDefault());
  titleEditor.addEventListener("focusout", event => {
    if (!titleEditor.contains(event.relatedTarget)) closeTitleEditor(false, false);
  });

  function panel(host, x, y, width, height, fill = "#142535") {
    svg(host, "rect", { x, y, width, height, rx: 8, fill, stroke: "#39586f", "stroke-width": 1 });
  }

  function valueColor(value, key) {
    if (!Number.isFinite(value)) return colors.missing;
    return state.mode === key ? colors.calculated : colors.known;
  }

  function visibleValue(key) {
    return result[key] ?? (state.mode === key ? undefined : state[key]);
  }

  function positionEditor(host, x, y, width, height = 44) {
    for (const [key, value] of Object.entries({ x, y, width, height })) host.setAttribute(key, value);
  }

  function drawReadout(host, x, y, width, height, caption, fill, attributes = {}, size = 24, trailing = 0) {
    svg(host, "rect", { x, y, width, height, rx: 6, fill: "#172c3d", stroke: "#39586f", "stroke-width": 1 });
    fit(text(host, x + 9, y + height / 2, caption, size, fill,
      { "dominant-baseline": "central", ...attributes }), width - 18 - trailing);
  }

  function drawQuantity(host, field, x, y, width, height, value, unit, fill) {
    positionEditor(field.host, x, y, width, height);
    drawReadout(host, x, y, width, height, format(value, unit), fill,
      field.input.readOnly ? {} : { "data-editor-readout": "", "aria-hidden": "true" }, height === 44 ? 18 : 24);
  }

  function drawSupply(host, x, y, top, bottom, radius) {
    const fill = valueColor(visibleValue("voltage"), "voltage");
    line(host, x, top, x, y - radius - lead, state.mode === "voltage" ? colors.calculated : colors.net);
    line(host, x, y - radius - lead, x, y - radius, fill);
    line(host, x, y + radius, x, y + radius + lead, fill);
    line(host, x, y + radius + lead, x, bottom);
    svg(host, "circle", { cx: x, cy: y, r: radius, fill: "#13202c", stroke: fill });
    text(host, x, y - 3, "+", 15, fill, { "text-anchor": "middle" });
    text(host, x, y + 12, "−", 15, fill, { "text-anchor": "middle" });
  }

  function drawCurrent(host, x, y, radius, narrow) {
    const current = visibleValue("current"), fill = valueColor(current, "current");
    const group = svg(host, "g", { "data-current-indicator": "", "aria-label": `LED current ${format(current, "A")}. Clockwise is positive.` });
    if (result.current > 0) {
      const gap = 10, arcTop = y - Math.sqrt(radius ** 2 - gap ** 2);
      const defs = svg(group, "defs", {});
      const marker = svg(defs, "marker", { id: "ledArrow", orient: "auto", markerUnits: "userSpaceOnUse", markerWidth: 14,
        markerHeight: 14, refX: 12, refY: 7, viewBox: "0 0 14 14" });
      svg(marker, "path", { d: "M2 2L12 7L2 12", fill: "none", stroke: fill, "stroke-width": 2.5, "stroke-linejoin": "round" });
      svg(group, "path", { d: `M${x + gap} ${arcTop}A${radius} ${radius} 0 1 1 ${x - gap} ${arcTop}`, fill: "none", stroke: fill, "marker-end": "url(#ledArrow)" });
    } else svg(group, "circle", { cx: x, cy: y, r: radius, fill: "none", stroke: "#39586f" });
    if (!narrow) {
      const width = Math.min(216, 2 * radius - 18);
      fit(text(group, x, y, format(current, "A"), 24, fill, { "text-anchor": "middle", "dominant-baseline": "central",
        "font-weight": 700, ...(currentField.input.readOnly ? {} : { "data-editor-readout": "", "aria-hidden": "true" }) }), width);
      positionEditor(currentField.host, x - width / 2, y - 17, width, 34);
    }
  }

  function drawDriveFields(host, width, xLeft, center, narrow, driveTop) {
    const voltage = visibleValue("voltage"), current = visibleValue("current");
    const tolerance = Number.isFinite(state.tolerance) ? `±${state.tolerance}%` : "—";
    const toleranceLabel = state.mode === "voltage" ? "Current" : "Supply";
    if (narrow) {
      const left = 13, y = driveTop, cardWidth = width - 26, fieldWidth = Math.max(138, Math.min(200, Math.floor(width * .45)));
      const fieldX = left + cardWidth - fieldWidth - 8;
      panel(host, left, y, cardWidth, 156);
      for (const [index, label] of ["VDC", "LED current", `${toleranceLabel} tol.`].entries()) {
        fit(text(host, left + 9, y + 35 + index * 50, label, 13, colors.muted), fieldX - left - 13);
      }
      drawQuantity(host, voltageField, fieldX, y + 6, fieldWidth, 44, voltage, "V", valueColor(voltage, "voltage"));
      drawQuantity(host, currentField, fieldX, y + 56, fieldWidth, 44, current, "A", valueColor(current, "current"));
      positionEditor(toleranceEditor, fieldX, y + 106, fieldWidth);
      drawReadout(host, fieldX, y + 106, fieldWidth, 44, tolerance, colors.muted, { "data-editor-readout": "", "aria-hidden": "true" }, 18);
    } else {
      const left = xLeft + 36, y = center - 62, cardWidth = 232, fieldWidth = cardWidth - 24;
      panel(host, left, y, cardWidth, 124);
      text(host, left + 12, y + 28, "VDC", 17, valueColor(voltage, "voltage"), { "font-weight": 700 });
      if (state.mode === "voltage") text(host, left + cardWidth - 12, y + 28, "Current tolerance", 12, colors.muted, { "text-anchor": "end" });
      drawQuantity(host, voltageField, left + 12, y + 40, fieldWidth, 34, voltage, "V", valueColor(voltage, "voltage"));
      positionEditor(toleranceEditor, left + 12, y + 82, fieldWidth, 34);
      drawReadout(host, left + 12, y + 82, fieldWidth, 34, `${toleranceLabel} ${tolerance}`, colors.muted,
        { "data-editor-readout": "", "aria-hidden": "true" }, 18);
    }
  }

  function constructionAttributes(key, caption) {
    return { tabindex: 0, role: "button", "aria-label": `${caption} construction options`, "aria-haspopup": "menu",
      "aria-controls": "constructionMenu", "aria-expanded": String(constructionTarget?.key === key), "data-construction-control": key };
  }

  function drawResistorStress(group, id, stress, x, y, width) {
    const stacked = width < 180, cellWidth = stacked ? width : (width - 12) / 2;
    line(group, x, y, x + width, y, "#2b4152").setAttribute("stroke-width", 1);
    for (const [index, [metric, label, limit, unit]] of [["p", "Pstress", stress.powerLimit, "W"], ["v", "Vstress", stress.voltageLimit, "V"]].entries()) {
      const left = stacked ? x : x + index * (cellWidth + 12), top = y + (stacked ? index * 23 : 0);
      const cell = svg(group, "g", { class: "resistor-rating", tabindex: 0, role: "button",
        "aria-label": `R${id} ${label}: ratings and design limits`, "aria-haspopup": "dialog", "aria-controls": "resistorRatings",
        "data-rating-part": id, "data-stress-metric": metric });
      svg(cell, "rect", { x: left, y: top + 2, width: cellWidth, height: 22, rx: 4, fill: "transparent", "data-editor-only": "" });
      const emphasis = stress[metric] === "∞%" || parseFloat(stress[metric]) > 100 ? colors.calculated
        : stress[metric] === "100.00%" ? colors.missing : stress[metric] === "—" ? colors.muted : colors.known;
      text(cell, left, top + 17, label, 10.5, colors.muted);
      fit(text(cell, left + cellWidth, top + 17, stress[metric], 16, emphasis,
        { "text-anchor": "end", "data-stress-value": "" }), cellWidth - 47);
      svg(cell, "title", {}, `Nominal ${label}: ${stress[metric]}. Design limit: ${format(limit, unit)}.`);
      cell.addEventListener("click", () => openResistorRatings(id, metric));
      cell.addEventListener("keydown", event => {
        if (!["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        openResistorRatings(id, metric);
      });
    }
  }

  function ledFailure(led) {
    if (result.current === 0 || result.turnOnVoltage !== undefined) return "LED is off at nominal values";
    const limit = led.part?.maxDcCurrentMa / 1000;
    if (exceedsCurrentLimit(result.current, limit)) {
      return `Nominal current of ${format(result.current, "A")} exceeds the continuous-current rating of ${format(limit, "A")}`;
    }
    return "";
  }

  function drawPartFailure(group, caption, reason, right, top) {
    const badge = svg(group, "g", { "data-part-fail": caption, role: "img", "aria-label": `${caption} FAIL: ${reason}`, "pointer-events": "none" });
    svg(badge, "rect", { x: right - 46, y: top + 6, width: 46, height: 22, rx: 6, fill: "#502b35", stroke: colors.calculated });
    text(badge, right - 23, top + 21, "FAIL", 12, colors.calculated, { "text-anchor": "middle" });
  }

  function drawComponent(host, { id, caption, voltage, power, fill, diode, resistance, tolerance, footprint, stress, device, failure }, x, width, top, rowHeight, narrow, topColor) {
    const y = top + rowHeight / 2, half = diode ? 10 : narrow ? 19 : 26;
    const group = svg(host, "g", { [diode ? "data-led" : "data-resistor"]: id });
    line(group, x, top, x, y - half - lead, topColor);
    line(group, x, y - half - lead, x, y - half, fill);
    if (diode) {
      svg(group, "path", { d: `M${x - 11} ${y - 10}h22L${x} ${y + 10}Z`, fill: "#13202c", stroke: fill });
      line(group, x - 11, y + 10, x + 11, y + 10, fill);
      svg(group, "path", { d: `M${x - 14} ${y - 9}l-13 13m0 -6v6h6M${x - 14} ${y + 2}l-13 13m0 -6v6h6`,
        fill: "none", stroke: fill, "stroke-width": 1.7, "data-emission-arrows": "" });
    } else {
      const bodyWidth = narrow ? 14 : 20;
      svg(group, "rect", { x: x - bodyWidth / 2, y: y - half, width: bodyWidth, height: 2 * half, rx: 2, fill: "#13202c", stroke: fill });
    }
    line(group, x, y + half, x, y + half + lead, fill);
    line(group, x, y + half + lead, x, top + rowHeight);
    const left = x + (narrow ? 17 : 24), cardWidth = width - left - 16, cardTop = top + 7;
    svg(group, "rect", { x: left, y: cardTop, width: cardWidth, height: diode ? rowHeight - 14 : narrow ? 198 : 156, rx: 10,
      fill: "#142535", "data-schematic-info-box": "" });
    const hit = svg(group, "rect", { x: x - 31, y: y - 30, width: 53, height: 60, rx: 6, fill: "transparent",
      class: "symbol-hit", "data-editor-only": "", ...constructionAttributes(`${caption}-symbol`, caption) });
    const trigger = svg(group, "g", { class: "part-trigger", ...(diode
      ? { tabindex: 0, role: "button", "aria-label": `Edit D${id} forward voltage`, "aria-haspopup": "dialog",
        "aria-controls": "partOptions", "data-part-options": caption }
      : constructionAttributes(`${caption}-label`, caption)) });
    for (const control of [hit, trigger]) {
      const key = control.dataset.constructionControl, target = { diode, id, key };
      const activate = key ? () => openConstruction(target) : () => openLedModel(id);
      control.addEventListener("pointerdown", event => {
        // Keep the click target in place if committing a value will redraw the symbols.
        if (event.button === 0 && drafts.has(document.activeElement)) event.preventDefault();
      });
      control.addEventListener("click", activate);
      control.addEventListener("keydown", event => {
        if (!["Enter", " "].includes(event.key) && !(key && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")))) return;
        event.preventDefault();
        activate();
      });
      if (key) control.addEventListener("contextmenu", event => {
        event.preventDefault();
        if (event.button === 2 || event.clientX || event.clientY) openConstruction(target, event.clientX, event.clientY);
        else openConstruction(target);
      });
    }
    const inset = narrow ? 8 : 12, controlHeight = narrow ? 44 : 36;
    const fieldX = left + inset, fieldWidth = cardWidth - 2 * inset;
    const valueY = cardTop + (narrow ? 44 : 34), secondRowY = valueY + controlHeight + (narrow ? 8 : 12);
    const menuWidth = diode ? 0 : 44, referenceWidth = cardWidth - 24 - menuWidth - (failure ? 52 : 0);
    if (!diode) {
      svg(trigger, "rect", { x: left + 2, y: cardTop, width: cardWidth - 4, height: narrow ? 44 : 34,
        rx: 6, fill: "transparent", "data-editor-only": "" });
    }
    fit(text(diode ? group : trigger, left + 12, cardTop + 24, caption, 18, fill, { "data-component-reference": "" }), referenceWidth);
    if (failure) drawPartFailure(group, caption, failure, left + cardWidth - (diode ? 12 : 46), cardTop);

    if (!diode) {
      if (narrow) svg(trigger, "rect", { x: left + cardWidth - 44, y: cardTop, width: 44, height: 44,
        rx: 8, fill: "#20394a", "data-editor-only": "" });
      text(trigger, left + cardWidth - 22, cardTop + 25, "⋯", 21, narrow ? colors.net : colors.muted,
        { "text-anchor": "middle", "data-editor-only": "" });
      const field = resistorFields.get(id), toleranceY = secondRowY;
      field.valueBox = [fieldX, valueY, fieldWidth, controlHeight];
      const chooser = svg(group, "g", { "data-resistance-choice": id, "data-part-control": "value" });
      drawReadout(chooser, fieldX, valueY, fieldWidth, controlHeight, format(resistance, "Ω"), fill, {}, narrow ? 18 : 24);
      chooser.querySelector("rect").setAttribute("fill", "#142535");
      chooser.querySelector("rect").setAttribute("stroke", "#2b4152");
      if (state.mode !== "resistance" || Number.isFinite(resistance)) {
        chooser.querySelector("rect").setAttribute("fill", "#1e3547");
        chooser.querySelector("rect").setAttribute("stroke", "#6a8ca5");
        for (const [key, value] of Object.entries({ class: "resistance-choice", tabindex: 0, role: "button",
          "aria-label": `${caption} resistance, ${format(resistance, "Ω")}`, "aria-controls": `resistor-editor-${id}`,
          "aria-expanded": String(nearbyResistor?.id === id) })) chooser.setAttribute(key, value);
        chooser.addEventListener("pointerdown", event => {
          if (event.button === 0 && drafts.has(document.activeElement)) event.preventDefault();
        });
        chooser.addEventListener("click", () => openResistorChoices(id));
        chooser.addEventListener("keydown", event => {
          if (!["Enter", " ", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          openResistorChoices(id, event.key === "ArrowDown");
        });
      }
      const gap = narrow ? 5 : 12, column = (fieldWidth - gap) / 2;
      positionEditor(field.toleranceHost, fieldX, toleranceY, column, controlHeight);
      positionEditor(field.footprintHost, fieldX + column + gap, toleranceY, column, controlHeight);
      drawReadout(group, fieldX, toleranceY, column, controlHeight, `±${tolerance}%`, "#c6d7e5",
        { "data-editor-readout": "", "aria-hidden": "true", "data-part-control": "tolerance" }, narrow ? 16 : 20);
      drawReadout(group, fieldX + column + gap, toleranceY, column, controlHeight, footprint, colors.known,
        { "data-editor-readout": "", "aria-hidden": "true", "data-part-control": "power" }, narrow ? 16 : 20);
      drawResistorStress(group, id, stress, fieldX, toleranceY + controlHeight + 8, fieldWidth);
      return;
    }
    positionEditor(ledColors.get(id).host, fieldX, valueY, fieldWidth, controlHeight);
    drawReadout(group, fieldX, valueY, fieldWidth, controlHeight, device, fill,
      { "data-editor-readout": "", "aria-hidden": "true" }, narrow ? 16 : 23);
    const dropLabel = result.current === 0 ? "Drop" : "Vf";
    drawReadout(trigger, fieldX, secondRowY, fieldWidth, controlHeight, `${dropLabel} ${formatVf(voltage)}`, colors.calculated,
      { "data-component-drop": "" }, narrow ? 18 : 22, 16);
    text(trigger, fieldX + fieldWidth - 8, secondRowY + controlHeight / 2, "⋯", 18, colors.muted,
      { "text-anchor": "end", "dominant-baseline": "central", "data-editor-only": "" });
    svg(trigger, "rect", { x: fieldX, y: secondRowY, width: fieldWidth, height: controlHeight,
      rx: 6, fill: "transparent", "data-editor-only": "" });
    const dividerY = secondRowY + controlHeight + 8, readingY = dividerY + 18;
    const targetOnly = result.targetDrops;
    const readingLabel = targetOnly ? "At target" : "Power";
    line(group, fieldX, dividerY, fieldX + fieldWidth, dividerY, "#39586f").setAttribute("stroke-width", 1);
    const label = text(group, fieldX, readingY, readingLabel, 12, colors.muted);
    fit(text(group, fieldX + fieldWidth, readingY, targetOnly ? format(state.current, "A") : format(power, "W"), 16, "#eaf6ff",
      { "text-anchor": "end" }), fieldWidth - label.getComputedTextLength() - 5);
  }

  function drawCircuit() {
    const width = Math.max(232, viewport.clientWidth), narrow = width < 850;
    const title = circuitTitle(), titleLines = narrow ? wrapTitle(title, Math.floor((width - 44) / 12.4)) : [title];
    const driveTop = 140 + (titleLines.length - 1) * 24;
    const xLeft = narrow ? 23 : 75, xRight = narrow ? Math.max(69, width - 208) : width - 292;
    const top = narrow ? driveTop + 172 : 148, ledRow = narrow ? 186 : 170, resistorRow = narrow ? 212 : 182;
    const components = state.resistors.map((part, index) => {
      const resistance = resistorValue(part, index);
      const voltage = result.current * result.values?.[index], power = voltage * result.current;
      const stress = resistorStress(part, resistance, voltage, power);
      return { id: part.id, caption: `R${part.id}`, resistance, tolerance: part.tolerance, voltage,
        power, footprint: resistorFootprint(part), stress, failure: stress.failed ? "Nominal resistor stress exceeds the design limit" : "",
        fill: valueColor(resistance, "resistance") };
    }).concat(state.leds.map((led, index) => {
      const voltage = (result.targetDrops ?? result.ledDrops)?.[index];
      return { id: led.id, caption: `D${led.id}`, device: led.part?.label ?? presets[led.device].label, voltage,
        power: voltage * result.current, fill: valid(led) ? colors.known : colors.missing, diode: true, failure: ledFailure(led) };
    }));
    const bottom = top + state.resistors.length * resistorRow + state.leds.length * ledRow;
    const tilesTop = bottom + 40, tileHeight = narrow ? 76 : 82, footer = tilesTop + tileHeight * 2 + 16;
    const height = footer + 44;
    const focusedTitle = document.activeElement === byId("schematicTitle");
    const focusedPart = document.activeElement?.getAttribute("data-part-options");
    const focusedConstruction = document.activeElement?.getAttribute("data-construction-control");
    const focusedResistor = document.activeElement?.getAttribute("data-resistance-choice");
    artwork.replaceChildren();
    schematic.setAttribute("viewBox", `0 0 ${width} ${height}`);
    schematic.setAttribute("width", width);
    schematic.setAttribute("height", height);
    schematic.toggleAttribute("data-compact", narrow);
    schematic.setAttribute("aria-label", `${title}. Supply ${format(visibleValue("voltage"), "V")}. ${result.targetDrops ? "Target current" : "Current"} ${format(visibleValue("current"), "A")}.`);
    svg(artwork, "rect", { x: 1, y: 1, width: width - 2, height: height - 2, rx: 12, fill: "#101823", stroke: "#39586f" });
    svg(artwork, "image", { x: 16, y: 13, width: 112, height: 36, href: logo || "../logo.png", "data-circuit-logo": "" });
    const stamp = build ? svg(artwork, "a", { href: `https://github.com/miniPCB/minipcb.github.io/commit/${build.commit}`,
      target: "_blank", rel: "noopener noreferrer", "data-build-commit": build.commit, "data-built-at": build.builtAt }) : artwork;
    text(stamp, 16, 64, build ? `${build.builtAt.slice(0, 19).replace("T", " ")} UTC · ${build.commit.slice(0, 7)}` : "Unpublished source", 11, colors.muted,
      { "data-circuit-build-label": "" });
    drawCircuitTitle(title, titleLines, width, narrow);

    const circuit = svg(artwork, "g", { "stroke-width": narrow ? 2.5 : 3, "stroke-linecap": "round" });
    const topColor = state.mode === "voltage" ? colors.calculated : colors.net, center = (top + bottom) / 2;
    line(circuit, xLeft, top, xRight, top, topColor); line(circuit, xLeft, bottom, xRight, bottom);
    drawSupply(circuit, xLeft, center, top, bottom, narrow ? 14 : 28);
    const indicatorX = (xLeft + (narrow ? 14 : 268) + xRight) / 2;
    drawCurrent(circuit, indicatorX, center, narrow ? Math.min(52, xRight - indicatorX - 5) : Math.min(120, xRight - indicatorX - 11), narrow);
    drawDriveFields(artwork, width, xLeft, center, narrow, driveTop);
    let partTop = top;
    for (const component of components) {
      const rowHeight = component.diode ? ledRow : resistorRow;
      drawComponent(circuit, component, xRight, width, partTop, rowHeight, narrow, partTop === top ? topColor : colors.net);
      partTop += rowHeight;
    }
    svg(circuit, "circle", { cx: xLeft, cy: bottom, r: narrow ? 4 : 5, fill: colors.net });
    line(circuit, xLeft, bottom, xLeft, bottom + lead);
    for (const [index, size] of [18, 11, 4].entries()) line(circuit, xLeft - size, bottom + lead + index * 7, xLeft + size, bottom + lead + index * 7);
    text(circuit, xLeft + 26, bottom + lead + 14, "GND", 13, colors.net);

    const tileWidth = (width - 42) / 2;
    for (const [index, [key, label, unit, accent, background]] of quantities.entries()) {
      const x = 16 + (index % 2) * (tileWidth + 10), y = tilesTop + Math.floor(index / 2) * (tileHeight + 7);
      const tile = svg(artwork, "g", { "data-operating-point": key });
      svg(tile, "rect", { x, y, width: tileWidth, height: tileHeight, rx: 8, fill: background });
      svg(tile, "rect", { x, y: y + 9, width: 4, height: tileHeight - 18, rx: 2, fill: accent });
      fit(text(tile, x + 12, y + 19, key === "current" && result.targetDrops ? "Target current" : label, narrow ? 15 : 17, accent), tileWidth - 24);
      fit(text(tile, x + tileWidth - 12, y + 46, format(visibleValue(key), unit), narrow ? 29 : 32, accent,
        { "data-operating-value": key, "text-anchor": "end", "font-weight": 700 }), tileWidth - 24);
      fit(text(tile, x + tileWidth - 12, y + tileHeight - 10, formatRange(result.ranges?.[key], unit), narrow ? 16 : 18, accent,
        { "data-operating-range": key, "text-anchor": "end" }), tileWidth - 24);
    }
    for (const [x, label, fill, background, size] of [[16, "Known", colors.known, "#173b31", 83], [107, "Calculated", colors.calculated, "#462b32", 110]]) {
      svg(artwork, "rect", { x, y: footer, width: size, height: 28, rx: 8, fill: background });
      text(artwork, x + 10, footer + 19, label, 14, fill);
    }
    if (focusedTitle) byId("schematicTitle").focus({ preventScroll: true });
    if (focusedPart) artwork.querySelector(`[data-part-options="${focusedPart}"]`)?.focus({ preventScroll: true });
    if (focusedConstruction) constructionControl(focusedConstruction)?.focus({ preventScroll: true });
    if (focusedResistor) resistorChoiceControl(focusedResistor)?.focus({ preventScroll: true });
    if (nearbyResistor) positionResistorChoices();
    positionTitleEditor();
  }

  function formatRange(range, unit) {
    if (!range?.every(Number.isFinite)) return "—";
    return `${format(range[0], unit)} to ${format(range[1], unit)}`;
  }

  function characteristicRows() {
    const rows = quantities.map(([key, label, unit]) => [key === "current" && result.targetDrops ? "Target LED current" : label, format(visibleValue(key), unit), key]);
    for (const [key, label, unit] of quantities) rows.push([`${label} range`, formatRange(result.ranges?.[key], unit), `${key}Range`]);
    const drop = result.targetVf ?? result.ledDrops?.reduce((sum, value) => sum + value, 0);
    rows.push([result.targetDrops ? "LED string Vf at target" : "LED string drop", formatVf(drop), "ledDrop"], ["Resistor voltage drop", format(result.current * result.resistance, "V"), "resistorDrop"],
      ["LED power", format(drop * result.current, "W"), "ledPower"],
      ["Resistor power", format(result.current * (result.current * result.resistance), "W"), "resistorPower"]);
    return rows;
  }

  function resistorValue(part, index) {
    return result.values?.[index] ?? (state.mode === "resistance" ? undefined : part.value);
  }

  function resistorFootprint(part) {
    return part.footprint ?? part.catalog?.case ?? "0805";
  }

  function resistorFamily() {
    return resistorCatalog?.families.find(entry => entry.id === tnpwFamilyId);
  }

  function resistorFootprints() {
    return resistorFamily()?.packages.map(pkg => pkg.case).sort() ?? [];
  }

  function updateResistorFootprint(select, footprint) {
    const choices = [...new Set([...resistorFootprints(), footprint])].sort();
    setSelectOptions(select, choices, footprint);
    select.disabled = !resistorCatalog;
  }

  function setSelectOptions(select, choices, preferred, label = String) {
    const values = choices.map(String);
    if (values.join(",") !== [...select.options].map(option => option.value).join(",")) {
      select.replaceChildren(...choices.map(choice => new Option(label(choice), choice)));
    }
    select.value = values.includes(String(preferred)) ? String(preferred) : (values[0] ?? "");
  }

  function resistorTcrCodes(footprint) {
    const family = resistorFamily(), pkg = family?.packages.find(entry => entry.case === footprint);
    return family?.tcrCodes.filter(tcr => pkg?.limits.some(limit => limit.tcrCodes.includes(tcr.code))) ?? [];
  }

  function resistorCatalogOptions(footprint, tcrCode) {
    const family = resistorFamily(), pkg = family?.packages.find(entry => entry.case === footprint);
    if (!pkg) return null;
    const tcrs = resistorTcrCodes(footprint);
    const tcr = tcrs.find(entry => entry.code === (tcrCode ?? family.defaults.tcrCode)) ?? tcrs[0];
    const packing = family.packaging.filter(entry => pkg.packagingCodes.includes(entry.code) && (!entry.tcrCodes || entry.tcrCodes.includes(tcr?.code)));
    const packaging = packing.find(entry => entry.code === family.defaults.packaging) ?? packing[0];
    return tcr && packaging ? { package: pkg.code, tcrCode: tcr.code, packaging: packaging.code } : null;
  }

  function resistorValuePool(resistor, value) {
    const selected = assignedResistor(resistor, value);
    const footprint = resistorFootprint(resistor), options = resistorCatalogOptions(footprint, selected?.tcrCode);
    if (!options) return [];
    const tolerances = resistorFamily().toleranceCodes.map(grade => grade.pct)
      .filter(grade => selected ? grade === resistor.tolerance : grade <= resistor.tolerance).sort((a, b) => b - a);
    const distinct = new Map();
    for (const tolerancePct of tolerances) {
      const optionsForGrade = { ...options, tolerancePct, minOhms: 1e-9, maxOhms: 1e12 };
      for (const part of ResistorParts.enumerate(resistorCatalog, tnpwFamilyId, optionsForGrade)) {
        if (!distinct.has(part.resistanceOhms)) distinct.set(part.resistanceOhms, part);
      }
    }
    return [...distinct.values()];
  }

  function exactResistorPart(value, tolerancePct, footprint, tcrCode) {
    const options = resistorCatalogOptions(footprint, tcrCode);
    if (!options || !Number.isFinite(value)) return null;
    try {
      return ResistorParts.evaluate(resistorCatalog, tnpwFamilyId, { ...options, resistanceOhms: value, tolerancePct });
    } catch (_) { return null; }
  }

  function setResistorFootprint(part, footprint, selected) {
    if (resistorFootprint(part) === footprint) return;
    const catalog = selected && exactResistorPart(part.value, part.tolerance, footprint, selected.tcrCode);
    updateResistor(part, { footprint, catalog });
  }

  function selectedResistorRatings(selected) {
    if (!selected || Number.isFinite(selected.powerW) || !resistorCatalog) return selected;
    // Older saved selections carry the ordering code without the ratings.
    try {
      return ResistorParts.decode(resistorCatalog, selected.familyId, selected.mpn);
    } catch (_) { return selected; }
  }

  function partStressPercent(load, limit) {
    if (!Number.isFinite(load) || !Number.isFinite(limit) || limit <= 0) return "—";
    const percentage = load / limit * 100;
    return percentage === Infinity ? "∞%" : `${percentage.toFixed(2)}%`;
  }

  function resistorRatings(part, value) {
    const selected = Number.isFinite(value) ? assignedResistor(part, value) : null;
    if (selected) return selectedResistorRatings(selected);
    const family = resistorFamily(), footprint = resistorFootprint(part);
    const pkg = family?.packages.find(entry => entry.case === footprint);
    return { powerW: pkg?.powerW[family.defaults.mode], workingVoltageV: pkg?.workingVoltageV };
  }

  function resistorStress(part, value, voltage, power) {
    const { powerW, workingVoltageV } = resistorRatings(part, value);
    const powerLimit = powerW * ((state.resistorLimits?.power ?? 100) / 100);
    const voltageLimit = workingVoltageV * ((state.resistorLimits?.voltage ?? 100) / 100);
    const failed = power > powerLimit * (1 + 1e-12) || Math.abs(voltage) > voltageLimit * (1 + 1e-12);
    return { powerLimit, voltageLimit, failed, p: partStressPercent(power, powerLimit), v: partStressPercent(Math.abs(voltage), voltageLimit) };
  }

  function openResistorOptions(id) {
    const value = resistorFields.get(id).resistance.read();
    if (!(value > 0) || !Number.isFinite(value)) { acceptResistorValue(id); return; }
    const part = state.resistors.find(entry => entry.id === id), footprint = resistorFootprint(part);
    const selected = assignedResistor(part);
    resistorOptionContext = { id, value, tolerance: part.tolerance, tcrCode: selected?.tcrCode };
    closeResistorChoices();
    byId("resistorOptionsTitle").textContent = `R${id} resistor options`;
    const family = byId("resistorOptionFamily");
    family.value = selected ? "tnpw" : "";
    family.options[1].disabled = !resistorCatalog;
    updateResistorFootprint(byId("resistorOptionFootprint"), footprint);
    updateResistorOptions();
    resistorOptions.showModal();
  }

  function updateResistorOptions() {
    const context = resistorOptionContext, useCatalog = byId("resistorOptionFamily").value === "tnpw";
    const footprint = byId("resistorOptionFootprint").value;
    const tcr = byId("resistorOptionTcr"), tolerance = byId("resistorOptionTolerance");
    const codes = useCatalog ? resistorTcrCodes(footprint) : [];
    setSelectOptions(tcr, codes.map(entry => entry.code), context.tcrCode ?? resistorFamily()?.defaults.tcrCode,
      code => `±${codes.find(entry => entry.code === code).ppm} ppm/°C`);
    tcr.disabled = !useCatalog;
    const pkg = resistorFamily()?.packages.find(entry => entry.case === footprint);
    const grades = useCatalog ? pkg?.limits.filter(limit => limit.tcrCodes.includes(tcr.value)).flatMap(limit => limit.tolerancesPct) ?? []
      : [...resistorToleranceChoices, context.tolerance];
    setSelectOptions(tolerance, [...new Set(grades)].sort((a, b) => a - b), context.tolerance, value => `±${value}%`);
    const candidate = useCatalog && tolerance.value !== "" ? exactResistorPart(context.value, Number(tolerance.value), footprint, tcr.value) : null;
    context.catalog = candidate;
    byId("resistorOptionsSave").disabled = useCatalog && !candidate;
    byId("resistorOptionStatus").textContent = candidate ? `${candidate.mpn}, ${format(candidate.powerW, "W")}, ${format(candidate.workingVoltageV, "V")}`
      : useCatalog ? `${format(context.value, "Ω")} is unavailable with this footprint and grade. Choose a nearby value or use Manual.`
      : "Package reference ratings apply until a catalog part is assigned.";
  }

  for (const id of ["resistorOptionFamily", "resistorOptionFootprint", "resistorOptionTcr", "resistorOptionTolerance"]) {
    byId(id).addEventListener("change", event => {
      if (id === "resistorOptionTcr") resistorOptionContext.tcrCode = event.target.value;
      if (id === "resistorOptionTolerance") resistorOptionContext.tolerance = Number(event.target.value);
      updateResistorOptions();
    });
  }
  byId("resistorOptionsForm").addEventListener("submit", event => {
    event.preventDefault();
    if (byId("resistorOptionsSave").disabled || !resistorOptionContext) return;
    const { id, value, catalog } = resistorOptionContext;
    const part = state.resistors.find(entry => entry.id === id);
    if (part) {
      updateResistor(part, { value, catalog, footprint: byId("resistorOptionFootprint").value,
        tolerance: Number(byId("resistorOptionTolerance").value) });
      refresh();
    }
    resistorOptions.close();
  });
  byId("resistorOptionsCancel").addEventListener("click", () => resistorOptions.close());
  resistorOptions.addEventListener("close", () => {
    resistorChoiceControl(resistorOptionContext?.id)?.focus({ preventScroll: true });
    resistorOptionContext = undefined;
  });

  const ratingPercentages = [100, 90, 80, 75, 60, 50, 40, 25, 20, 10, 5, 1];
  const ratingControls = [byId("resistorPowerLimit"), byId("resistorVoltageLimit")];

  function appendRatingRow(table, label, values) {
    const row = table.insertRow(), heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = label;
    row.append(heading);
    for (const value of values) row.insertCell().textContent = value;
    return row;
  }

  function updateRatingLimits() {
    const { id } = ratingResistor, index = state.resistors.findIndex(entry => entry.id === id), part = state.resistors[index];
    const { powerW, workingVoltageV } = resistorRatings(part, resistorValue(part, index));
    const table = byId("resistorRatingLimits"), [power, voltage] = ratingControls;
    table.replaceChildren();
    appendRatingRow(table, "Power", [format(powerW, "W"), format(powerW * Number(power.value) / 100, "W")]);
    appendRatingRow(table, "Working voltage", [format(workingVoltageV, "V"), format(workingVoltageV * Number(voltage.value) / 100, "V")]);
  }

  function openResistorRatings(id, metric) {
    closeConstruction();
    closeResistorChoices();
    const index = state.resistors.findIndex(entry => entry.id === id), part = state.resistors[index];
    const value = resistorValue(part, index), footprint = resistorFootprint(part);
    const selected = Number.isFinite(value) && assignedResistor(part, value);
    ratingResistor = { id, metric };
    byId("resistorRatingsTitle").textContent = `R${id} ${footprint} ratings`;
    byId("resistorRatingsPart").textContent = selected?.mpn ?? `TNPW ${footprint} package reference at 70 °C`;
    const [power, voltage] = ratingControls, label = value => `${value}% of rating`;
    setSelectOptions(power, ratingPercentages, state.resistorLimits?.power ?? 100, label);
    setSelectOptions(voltage, ratingPercentages, state.resistorLimits?.voltage ?? 100, label);
    updateRatingLimits();
    const family = resistorFamily(), rows = byId("resistorReferenceRows"), link = byId("resistorRatingSource");
    byId("resistorRatingReference").open = false;
    rows.replaceChildren();
    for (const pkg of family?.packages ?? []) {
      const row = appendRatingRow(rows, pkg.case, [format(pkg.powerW[family.defaults.mode], "W"), format(pkg.workingVoltageV, "V")]);
      if (pkg.case === footprint) row.setAttribute("aria-current", "true");
    }
    const source = family?.sources.find(entry => entry.category === "datasheet");
    link.hidden = !source;
    if (source) link.href = source.url;
    resistorRatingsDialog.showModal();
    (metric === "p" ? power : voltage).focus();
  }

  for (const select of ratingControls) select.addEventListener("change", updateRatingLimits);
  byId("resistorRatingsForm").addEventListener("submit", event => {
    event.preventDefault();
    const [power, voltage] = ratingControls.map(select => Number(select.value));
    state.resistorLimits = { power, voltage };
    refresh();
    resistorRatingsDialog.close();
  });
  byId("resistorRatingsCancel").addEventListener("click", () => resistorRatingsDialog.close());
  resistorRatingsDialog.addEventListener("close", () => {
    if (ratingResistor) artwork.querySelector(`[data-rating-part="${ratingResistor.id}"][data-stress-metric="${ratingResistor.metric}"]`)?.focus({ preventScroll: true });
    ratingResistor = undefined;
  });

  const partsListHeader = ["Reference", "Qty", "Value", "Tolerance", "Footprint", "PN", "Description", "Pstress", "Vstress", "Part status"];
  let partsListText = "", partsListCopyGeneration = 0;
  function renderPartsList() {
    const table = byId("partsListRows");
    const labels = [...table.parentElement.tHead.rows[0].cells].slice(1).map(cell => cell.textContent);
    table.replaceChildren();
    const rows = [partsListHeader];
    function append(data, stressBasis) {
      const [reference] = data, visible = data.slice(5, -1);
      const row = table.insertRow(), name = document.createElement("th");
      name.scope = "row";
      name.textContent = reference;
      row.append(name);
      for (const [index, label] of labels.entries()) {
        const cell = row.insertCell();
        cell.dataset.label = label;
        cell.textContent = visible[index];
        if (stressBasis && ["Pstress", "Vstress"].includes(label) && cell.textContent !== "—") cell.title = stressBasis;
      }
      rows.push(data);
    }
    for (const [index, resistor] of state.resistors.entries()) {
      const value = resistorValue(resistor, index);
      const chosen = Number.isFinite(value) ? assignedResistor(resistor, value) : null;
      const footprint = resistorFootprint(resistor), shown = format(value, "Ω"), tolerance = `±${resistor.tolerance}%`;
      const catalogPart = selectedResistorRatings(chosen) ?? exactResistorPart(value, resistor.tolerance, footprint);
      const { mpn: partNumber = "—", tcrPpm } = catalogPart ?? {};
      const description = `${shown}, ${tolerance}, ${footprint}${chosen ? "" : " reference"}, ${Number.isFinite(tcrPpm) ? `±${tcrPpm} ppm/°C` : "TCR not set"}`;
      const drop = result.current * result.values?.[index], power = drop * result.current;
      const { p: pstress, v: vstress } = resistorStress(resistor, value, drop, power);
      const status = chosen ? "Applied" : partNumber !== "—" ? "Exact-value match" : "Unassigned";
      const basis = chosen ? "Nominal load against design limits based on the selected part’s ratings at 70 °C"
        : `Nominal load against design limits based on the TNPW ${footprint} reference ratings at 70 °C`;
      append([`R${resistor.id}`, "1", shown, tolerance, `R${footprint}`, partNumber,
        description, pstress, vstress, status], basis);
    }
    for (const [index, led] of state.leds.entries()) {
      const voltage = (result.targetDrops ?? result.ledDrops)?.[index];
      const { part } = led;
      const footprint = part?.package ?? "—", color = presets[led.device].label;
      const sizeCode = /^(\d{4})(?: SMD)?$/i.exec(footprint)?.[1];
      const bomFootprint = sizeCode ? `LED${sizeCode}` : part ? `LED ${footprint}` : footprint;
      const wavelength = part?.peakWavelengthNm ? `${part.peakWavelengthNm} nm` : "";
      const bomValue = led.device === "infrared" && wavelength ? wavelength : color;
      const description = ["LED", color];
      if (wavelength) description.push(wavelength);
      if (Number.isFinite(voltage)) description.push(`${result.current === 0 ? "Drop" : "Vf"} ${formatVf(voltage)}`);
      if (part) description.push(footprint);
      append([`D${led.id}`, "1", bomValue, "—", bomFootprint, part?.partNumber ?? "—",
        description.join(", "), "—", "—", part ? "Applied" : "Unassigned"]);
    }
    const content = rows.map(row => row.map(value => String(value).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\r\n") + "\r\n";
    if (content !== partsListText) {
      partsListText = content;
      partsListCopyGeneration++;
      byId("partsListStatus").hidden = true;
      byId("partsListCopyFallback").hidden = true;
    }
  }

  byId("copyPartsList").addEventListener("click", async () => {
    const content = partsListText, generation = ++partsListCopyGeneration;
    const output = byId("partsListStatus"), fallback = byId("partsListCopyFallback");
    try {
      await navigator.clipboard.writeText(content);
      if (generation !== partsListCopyGeneration) return;
      fallback.hidden = true;
      output.textContent = "BOM copied.";
    } catch (_) {
      if (generation !== partsListCopyGeneration) return;
      fallback.value = content;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      output.textContent = "Copy the selected BOM text to your clipboard.";
    }
    output.hidden = false;
  });

  function partMeasurements() {
    const resistors = state.resistors.map((part, index) => {
      const value = resistorValue(part, index), voltage = result.current * result.values?.[index], power = voltage * result.current;
      const stress = resistorStress(part, value, voltage, power);
      const rows = [["Resistance", format(value, "Ω")], ["Tolerance", `±${part.tolerance ?? "—"}%`],
        ["Package", resistorFootprint(part)], ["Voltage drop", format(voltage, "V")], ["Power", format(power, "W")],
        ["Pstress", stress.p], ["Vstress", stress.v], ["Design power limit", format(stress.powerLimit, "W")],
        ["Design voltage limit", format(stress.voltageLimit, "V")]];
      const chosen = Number.isFinite(value) && assignedResistor(part, value);
      if (chosen) rows.push(["Part number", chosen.mpn]);
      return [`R${part.id}`, rows];
    });
    const leds = state.leds.map((led, index) => {
      const voltage = (result.targetDrops ?? result.ledDrops)?.[index];
      const [low, high] = referenceLabels(led);
      const rows = [[`Vf at ${low}`, formatVf(led.low)], [`Vf at ${high}`, formatVf(led.high)],
        ["Vf variation", `±${formatVf(led.spread)}`], [result.targetDrops ? "Vf at target" : "Voltage drop", formatVf(voltage)],
        ["Power", format(voltage * result.current, "W")]];
      if (led.part) rows.push(["Package", led.part.package], ["Datasheet", led.part.source.url]);
      return [`D${led.id} · ${deviceName(led)}`, rows];
    });
    return [...resistors, ...leds];
  }

  function fillTable(body, rows) {
    body.replaceChildren();
    for (const [label, value, key] of rows) {
      const row = body.insertRow(), heading = document.createElement("th");
      heading.scope = "row"; heading.textContent = label; row.append(heading);
      const cell = row.insertCell();
      if (label === "Datasheet") {
        const link = document.createElement("a");
        link.href = value;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "Manufacturer PDF";
        cell.append(link);
      } else cell.textContent = value;
      if (key) cell.dataset.field = key;
    }
  }

  function renderCharacteristics() {
    fillTable(byId("characteristicsTable").tBodies[0], characteristicRows());
    const report = byId("partCharacteristics");
    const existing = new Map([...report.children].map(details => [details.dataset.partReport, details]));
    for (const [name, rows] of partMeasurements()) {
      let details = existing.get(name);
      existing.delete(name);
      if (!details) {
        details = document.createElement("details");
        details.dataset.partReport = name;
        const summary = document.createElement("summary"), table = document.createElement("table");
        summary.textContent = name;
        table.setAttribute("aria-label", `${name} measurements`);
        table.createTBody(); details.append(summary, table); report.append(details);
      }
      fillTable(details.lastElementChild.tBodies[0], rows);
    }
    for (const details of existing.values()) details.remove();
  }

  const memoryPanel = byId("calculatorMemory"), drawer = byId("characteristicsDrawer"), tab = byId("characteristicsToggle");
  function closeOverlappingDrawers() {
    return memoryPanel.offsetWidth + drawer.offsetWidth + 96 > document.documentElement.clientWidth;
  }

  function openCharacteristics(open, focus = false) {
    if (open && closeOverlappingDrawers()) memoryPanel.open = false;
    drawer.classList.toggle("is-open", open);
    drawer.inert = !open;
    drawer.setAttribute("aria-hidden", String(!open));
    tab.setAttribute("aria-expanded", String(open));
    if (focus) tab.focus({ preventScroll: true });
  }

  tab.addEventListener("click", () => openCharacteristics(drawer.inert));
  byId("characteristicsClose").addEventListener("click", () => openCharacteristics(false, true));
  memoryPanel.addEventListener("toggle", () => { if (memoryPanel.open && closeOverlappingDrawers()) openCharacteristics(false); });
  const adjustDrawers = () => {
    document.documentElement.style.setProperty("--nav-height", `${byId("toolNav").offsetHeight}px`);
    if (memoryPanel.open && closeOverlappingDrawers()) openCharacteristics(false);
  };
  new ResizeObserver(adjustDrawers).observe(byId("toolNav"));
  memoryPanel.addEventListener("memoryresize", adjustDrawers);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.defaultPrevented && !drawer.inert && !memoryPanel.open && byId("memoryMenu").hidden) {
      event.preventDefault(); openCharacteristics(false, true);
    }
  });
  byId("copyCharacteristics").addEventListener("click", async () => {
    const rows = [["Characteristic", "Value"], ...characteristicRows(), ...partMeasurements().flatMap(([name, measurements]) => [[name, ""], ...measurements])];
    const content = rows.map(([label, value]) => `${label}\t${value}`).join("\n"), fallback = byId("copyFallback");
    try {
      await navigator.clipboard.writeText(content);
      fallback.hidden = true;
      byId("copyStatus").textContent = "Circuit characteristics copied.";
    } catch (_) {
      fallback.value = content; fallback.hidden = false; fallback.select(); fallback.focus();
      byId("copyStatus").textContent = "Copy the selected measurements to your clipboard.";
    }
  });

  function spiceCircuit() {
    const resistors = state.resistors.map((part, index) => {
      const value = result.values[index];
      return { name: `R${part.id}`, from: index ? `N${index}` : "SUPPLY", to: `N${index + 1}`,
        value, partNumber: assignedResistor(part, value)?.mpn };
    });
    const leds = state.leds.map((led, index) => {
      const from = index ? `D${state.leds[index - 1].id}_K` : resistors.at(-1).to;
      const to = index === state.leds.length - 1 ? "0" : `D${led.id}_K`;
      const { low, lowCurrent, knee, lowerSlope, upperSlope } = curve(led), voltage = `V(${from},${to})`;
      const current = `I=if(${voltage}>${low},${lowCurrent}+(${voltage}-${low})/${upperSlope},max(0,(${voltage}-${knee})/${lowerSlope}))`;
      return { id: led.id, name: `D${led.id}`, from, to, current, label: deviceName(led), catalog: Boolean(led.part) };
    });
    return { resistors, leds, voltage: result.voltage, title: circuitTitle(),
      directives: [".op", `.meas op LED_current_A PARAM I(${resistors[0].name})`] };
  }

  function spiceNetlist({ resistors, leds, voltage, title, directives }) {
    const lines = [`* miniPCB ${title} - nominal forward model`, `V1 SUPPLY 0 DC ${voltage}`];
    for (const part of resistors) {
      if (part.partNumber) lines.push(`* ${part.name} ${part.partNumber}`);
      lines.push(`${part.name} ${part.from} ${part.to} ${part.value}`);
    }
    for (const led of leds) {
      if (led.catalog) lines.push(`* ${led.name} ${led.label}`);
      lines.push(`B${led.name} ${led.from} ${led.to} ${led.current}`, `RLEAK${led.id} ${led.from} ${led.to} 1e12`);
    }
    return [...lines, ...directives, ".end", ""].join("\n");
  }

  function ltspiceSchematic({ resistors, leds, voltage, title, directives }) {
    const sourceX = 96, stringX = 352, top = 112, step = 160;
    const bottom = top + (resistors.length + leds.length) * step;
    const upper = top + Math.floor((bottom - top - 80) / 32) * 16, lower = upper + 80;
    const wires = [], flags = [`FLAG ${sourceX} ${top} SUPPLY`, `FLAG ${stringX} ${bottom} 0`];
    const symbols = [`SYMBOL voltage ${sourceX} ${upper - 16} R0`, "WINDOW 123 0 0 Left 0", "WINDOW 39 0 0 Left 0",
      "SYMATTR InstName V1", `SYMATTR Value ${voltage}`];
    const ascii = value => value.normalize("NFKD").replace(/[^\x20-\x7e]|\\/g, "").trim();
    const notes = [`TEXT 64 32 Left 2 ;${ascii(title) || titleDefault}`];
    const wire = (x1, y1, x2, y2) => wires.push(`WIRE ${x2} ${y2} ${x1} ${y1}`);
    wire(sourceX, top, stringX, top);
    wire(sourceX, top, sourceX, upper);
    wire(sourceX, lower, sourceX, bottom);
    wire(sourceX, bottom, stringX, bottom);
    for (const [index, resistor] of resistors.entries()) {
      const y = top + index * step;
      wire(stringX, y, stringX, y + 32);
      wire(stringX, y + 112, stringX, y + step);
      flags.push(`FLAG ${stringX} ${y + step} ${resistor.to}`);
      symbols.push(`SYMBOL res ${stringX - 16} ${y + 16} R0`, `SYMATTR InstName ${resistor.name}`, `SYMATTR Value ${resistor.value}`);
      if (resistor.partNumber) notes.push(`TEXT ${stringX + 96} ${y + 80} Left 2 ;${ascii(resistor.partNumber)}`);
    }
    for (const [index, led] of leds.entries()) {
      const y = top + (resistors.length + index) * step;
      wire(stringX, y, stringX, y + 48);
      wire(stringX, y + 112, stringX, y + step);
      if (led.to !== "0") flags.push(`FLAG ${stringX} ${y + step} ${led.to}`);
      // Rpar replaces the text netlist's leakage resistor to maintain a DC path when the LED is off.
      symbols.push(`SYMBOL LED ${stringX - 16} ${y + 48} R0`, "WINDOW 3 0 0 Left 0", "SYMATTR Prefix B",
        `SYMATTR InstName ${led.name}`, `SYMATTR Value ${led.current} Rpar=1e12`);
      notes.push(`TEXT ${stringX + 96} ${y + 80} Left 2 ;${ascii(led.catalog ? led.label : led.label + " LED")}`);
    }
    return ["Version 4", `SHEET 1 880 ${bottom + 144}`, ...wires, ...flags, ...symbols, ...notes,
      ...directives.map((line, index) => `TEXT 64 ${bottom + 48 + index * 32} Left 2 !${line}`), ""].join("\r\n");
  }

  const modeName = { current: "Find Current", voltage: "Find Voltage", resistance: "Find Resistance" };
  function markdownReport() {
    const table = rows => [["Measurement", "Value"], ["---", "---"], ...rows]
      .map(([label, value]) => `| ${label} | ${value} |`).join("\n");
    const stamp = build ? `Calculator build ${build.builtAt} · [${build.commit}](https://github.com/miniPCB/minipcb.github.io/commit/${build.commit})`
      : "Calculator build unpublished";
    const heading = circuitTitle().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\\`*_#|\[\]]/g, "\\$&");
    return [`# ${heading}`, stamp, `Solve mode · ${modeName[state.mode]}`, "## Circuit characteristics", table(characteristicRows()),
      "## Component measurements", ...partMeasurements().flatMap(([name, rows]) => [`### ${name}`, table(rows)]),
      "## Model", "Each LED uses its two forward-voltage points. The range includes resistor and drive tolerances and the entered forward-voltage variation.",
      "## LTspice netlist", `\`\`\`spice\n${spiceNetlist(spiceCircuit())}\`\`\``, ""].join("\n\n");
  }

  function download(content, filename, type) {
    const url = URL.createObjectURL(new Blob([content], { type })), link = document.createElement("a");
    link.href = url; link.download = filename; link.hidden = true;
    document.body.append(link);
    try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
  }

  function circuitFilename(extension, title = circuitTitle()) {
    const stem = title === titleDefault ? "LED-Current" : title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 64).toLowerCase();
    return `${stem || "LED-Current"}.${extension}`;
  }

  byId("ltspiceDownload").addEventListener("click", () => {
    if (!result.error) download(ltspiceSchematic(spiceCircuit()), circuitFilename("asc"), "text/plain;charset=utf-8");
  });
  byId("markdownDownload").addEventListener("click", () => {
    if (!result.error) download(markdownReport(), circuitFilename("md"), "text/markdown;charset=utf-8");
  });
  const logoReady = fetch("../logo.png").then(response => {
    if (!response.ok) return null;
    return response.blob();
  }).then(blob => blob && new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob);
  })).then(data => { logo = data; drawCircuit(); }).catch(() => {});

  byId("downloadCircuit").addEventListener("click", async () => {
    const status = byId("exportStatus"), copy = schematic.cloneNode(true), filename = circuitFilename("svg");
    status.hidden = true;
    await logoReady;
    if (!logo) {
      status.textContent = "The miniPCB logo could not be embedded in the circuit image.";
      status.hidden = false;
      return;
    }
    copy.removeAttribute("id");
    copy.setAttribute("role", "img");
    copy.querySelectorAll("[data-schematic-editors], [data-editor-only]").forEach(node => node.remove());
    for (const readout of copy.querySelectorAll("[data-editor-readout]")) {
      readout.removeAttribute("data-editor-readout");
      readout.removeAttribute("aria-hidden");
    }
    for (const trigger of copy.querySelectorAll("[data-part-options], [data-construction-control], [data-resistance-choice], [data-rating-part], [data-circuit-title]")) {
      for (const attribute of ["tabindex", "role", "class", "aria-label", "aria-haspopup", "aria-controls", "aria-expanded", "data-part-options", "data-construction-control", "data-resistance-choice", "data-rating-part", "data-circuit-title"]) trigger.removeAttribute(attribute);
    }
    copy.querySelector("[data-circuit-logo]").setAttribute("href", logo);
    download(new XMLSerializer().serializeToString(copy), filename, "image/svg+xml;charset=utf-8");
  });

  function describe(snapshot) {
    const fields = [{ id: "title", label: "Circuit title", value: circuitTitle(snapshot) },
      { id: "mode", label: "Solve mode", value: modeName[snapshot.mode] },
      { id: "tolerance", label: "Drive tolerance", value: `±${snapshot.tolerance}%` },
      { id: "resistorPowerLimit", label: "Resistor power limit", value: `${snapshot.resistorLimits?.power ?? 100}% of rating` },
      { id: "resistorVoltageLimit", label: "Resistor voltage limit", value: `${snapshot.resistorLimits?.voltage ?? 100}% of rating` }];
    if (snapshot.mode !== "voltage") fields.push({ id: "voltage", label: "Supply voltage", value: format(snapshot.voltage, "V") });
    if (snapshot.mode !== "current") fields.push({ id: "current", label: "Target LED current", value: format(snapshot.current, "A") });
    const parts = snapshot.resistors.map(part => {
      const resistance = format(part.value, "Ω"), tolerance = `±${part.tolerance}%`;
      const selected = assignedResistor(part), footprint = resistorFootprint(part);
      return { name: `R${part.id}`, summary: `${resistance}, ${tolerance}, ${footprint}`,
        values: { resistance: { label: "resistance", value: resistance }, tolerance: { label: "tolerance", value: tolerance },
          footprint: { label: "footprint", value: footprint },
          device: { label: "part number", value: selected?.mpn ?? "—" } } };
    });
    for (const led of snapshot.leds) {
      const device = deviceName(led), low = formatVf(led.low), high = formatVf(led.high), spread = `±${formatVf(led.spread)}`;
      const [lowLabel, highLabel] = referenceLabels(led);
      parts.push({ name: `D${led.id}`, summary: `${device}, ${low} at ${lowLabel}, ${high} at ${highLabel}, ${spread}`,
        values: { device: { label: "device", value: device }, low: { label: `Vf at ${lowLabel}`, value: low },
          high: { label: `Vf at ${highLabel}`, value: high }, variation: { label: "Vf variation", value: spread } } });
    }
    return { fields, parts };
  }

  function restore(snapshot) {
    const unique = entries => entries.every(entry => Number.isSafeInteger(entry?.id) && entry.id > 0)
      && new Set(entries.map(entry => entry.id)).size === entries.length;
    if (snapshot?.version !== 1 || !Object.hasOwn(modeName, snapshot.mode)
      || !Array.isArray(snapshot.leds) || !snapshot.leds.length || !unique(snapshot.leds)
      || !Array.isArray(snapshot.resistors) || !snapshot.resistors.length || !unique(snapshot.resistors) || solve(snapshot).error) {
      throw new Error("The saved LED circuit is invalid.");
    }
    closeTitleEditor(false, false);
    state = snapshot;
    setCircuitTitle(snapshot.title);
    if (!ratingPercentages.includes(state.resistorLimits?.power) || !ratingPercentages.includes(state.resistorLimits?.voltage)) {
      delete state.resistorLimits;
    }
    for (const part of state.resistors) {
      if (part.catalog?.familyId !== tnpwFamilyId) delete part.catalog;
    }
    closeConstruction();
    drafts.clear();
    nextResistor = Math.max(nextResistor, ...state.resistors.map(part => part.id + 1));
    refresh();
  }

  refresh();
  const compactPartsList = window.matchMedia("(max-width: 650px)");
  byId("partsList").open = !compactPartsList.matches;
  compactPartsList.addEventListener("change", event => { byId("partsList").open = !event.matches; });
  window.resistorCatalogReady = Promise.resolve().then(() => ResistorParts.load()).then(catalog => {
    resistorCatalog = catalog;
  }).catch(() => {
    resistorCatalogFailed = true;
  }).finally(() => {
    for (const part of state.resistors) updateResistorFootprint(resistorFields.get(part.id).footprint, resistorFootprint(part));
    drawCircuit();
    renderCharacteristics();
    renderPartsList();
    if (nearbyResistor && !resistanceDialog.open) {
      nearbyResistor.pool = resistorValuePool(state.resistors.find(part => part.id === nearbyResistor.id), nearbyResistor.value);
      renderResistorChoices();
    }
  });
  window.ledCatalogReady = loadLedCatalog().catch(() => {}).then(syncLedColors);
  memory = createLedMemory({
    storageKey: "minipcb-led-current-memory-v1", defaultTitle: titleDefault, circuitTitle, describe, restore,
    capture: () => result.error || drafts.size ? null : { title: circuitTitle(),
      summary: `${format(result.voltage, "V")} · ${format(result.current, "A")} · ${format(result.resistance, "Ω")}`, state }
  });
  new ResizeObserver(() => {
    if (Math.max(232, viewport.clientWidth) !== Number(schematic.getAttribute("width"))) drawCircuit();
  }).observe(viewport);
  fetch("build.json", { cache: "no-cache" }).then(response => response.ok ? response.json() : null).then(metadata => {
    if (metadata && /^[a-f0-9]{40}$/i.test(metadata.commit) && typeof metadata.builtAt === "string" && Number.isFinite(Date.parse(metadata.builtAt))) {
      build = { commit: metadata.commit.toLowerCase(), builtAt: new Date(metadata.builtAt).toISOString() };
      drawCircuit();
    }
  }).catch(() => {});
})();
