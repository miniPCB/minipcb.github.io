# Moving the calculators to another website

Voltage Divider, Ohm’s Law, LED Current, Optocoupler, and RC Timing run in the browser. You can publish any one or any combination on a static web host. Their calculations, catalogs, Memory, and downloads use local assets and browser APIs. The [GitLab Pages example](#gitlab-pages-example) automates the same copy steps.

## Files to copy

Paths are relative to the repository root. Copy the shared files once, then add the files for each calculator you want to publish.

| Calculator | Entry point | Additional files |
| --- | --- | --- |
| Voltage Divider | [calculators/voltage_divider.html](voltage_divider.html) | [js/resistor-environment.js](../js/resistor-environment.js), [js/divider-current-load.js](../js/divider-current-load.js), and [images/voltage_divider.svg](../images/voltage_divider.svg). Keep the full HTML, which contains the application, styles, and hidden schematic inputs. |
| Ohm’s Law | [calculators/ohms_law.html](ohms_law.html) | [calculators/ohms_law.css](ohms_law.css) and [js/ohms-law.js](../js/ohms-law.js). |
| LED Current | [calculators/led_current.html](led_current.html) | [calculators/led_current.css](led_current.css), [js/led-current.js](../js/led-current.js), and [parts/LEDs/index.json](../parts/LEDs/index.json) with every file in its `files` list. Retain the uppercase `LEDs` directory name. |
| Optocoupler | [calculators/optocoupler.html](optocoupler.html) | [calculators/optocoupler.css](optocoupler.css), [js/optocoupler.js](../js/optocoupler.js), and [parts/optocouplers/index.json](../parts/optocouplers/index.json) with every file in its `files` list. Each device file defines its package, pinout, electrical limits, model parameters, and datasheet source. |
| RC Timing | [calculators/rc_timing.html](rc_timing.html) | [calculators/rc_timing.css](rc_timing.css), [js/resistor-environment.js](../js/resistor-environment.js), [js/capacitor-parts.js](../js/capacitor-parts.js), [js/rc-timing-model.js](../js/rc-timing-model.js), [js/rc-timing.js](../js/rc-timing.js), and [parts/capacitors/index.json](../parts/capacitors/index.json) with every file in its `files` list. Load the environment, catalog and model scripts before the page script. |

| Shared file | Purpose |
| --- | --- |
| [js/calculator-memory.js](../js/calculator-memory.js) | Memory drawer, autosave, and saved calculation recall. Use the version from the same checkout as the pages. |
| [calculators/calculator-memory.css](calculator-memory.css) | Shared Memory drawer layout, menu, and resize controls. |
| [js/circuit-image-export.js](../js/circuit-image-export.js) | Framed image exports for all calculators. |
| [js/ltspice-export.js](../js/ltspice-export.js) | LTspice sheet formatting, source attribution and download time for all calculators. |
| [calculators/circuit-image-export.css](circuit-image-export.css) | Framed download button and format chooser styling for LED Current, Optocoupler, and RC Timing. |
| [js/resistor-parts.js](../js/resistor-parts.js) | Local resistor catalog loader for part selection, footprint ratings, or both, depending on the calculator. |
| [parts/index.json](../parts/index.json) | Catalog manifest and preferred-value series. Copy every family file listed in `families[].file`, relative to `parts/`. |
| [parts/resistors/vishay-tnpw-e3.json](../parts/resistors/vishay-tnpw-e3.json) and [parts/resistors/vishay-eh-m55342.json](../parts/resistors/vishay-eh-m55342.json) | The two families in the current manifest. Retain their source and revision fields. |
| [logo.png](../logo.png) | Logo used in the circuit, export dialog, and generated images. A missing logo can prevent image exports. |
| [favicon.png](../favicon.png) | Browser icon. Copy it with the existing icon links, or change those links to your site’s icon. |
| [calculators/build.json](build.json) | Optional build attribution. Generate plain JSON at this path for a generic static host. The repository file is a GitHub Pages/Jekyll template. |

For catalog maintenance, keep [parts/schema.json](../parts/schema.json) and [parts/README.md](../parts/README.md). The browser loader validates the data itself. The [divider calculation notes](../md/voltage_divider_sch.md), [static LTspice example](../ltspice/voltage_divider.asc), [calculator editing conventions](AGENTS.md), and [browser tests](tests/) can stay in the development checkout.

[Part Number Radar](../part_number_radar.html) can use the same resistor catalog at the site root and is a fixture for the catalog integration test. Its part request and availability features use a separate service. If you are also migrating that tool, see the [proxy deployment guide](../proxy-vercel/README.md).

## Publish on a static host

1. Keep the copied files in sibling directories under your chosen publishing root. This works at a domain root or under a project prefix.

   ```text
   site-root/
   ├── index.html                 # Your landing page, if needed
   ├── logo.png
   ├── favicon.png
   ├── calculators/
   │   ├── calculator-memory.css
   │   ├── …                      # Selected calculator pages and styles
   │   └── build.json             # Optional generated metadata
   ├── js/                        # Shared modules and selected tool scripts
   ├── parts/                     # Resistor manifest and any selected device catalogs
   └── images/                    # Fallback schematic if publishing Voltage Divider
   ```

2. Link your navigation to the selected entries. Repoint the `../tools.html` breadcrumbs to your landing page or provide a replacement `tools.html`. For a project prefix, change the Voltage Divider’s `/favicon.png` to `../favicon.png`. The other three use relative icon links. Configure the destination domain through your host. The repository’s [CNAME](../CNAME) belongs to miniPCB.
3. Keep the page-relative paths and exact filename case. Stylesheets are beside the pages and scripts are in `../js/`. The resistor catalog loader resolves `../parts/` from its own script URL. LED Current and Optocoupler resolve their device catalogs from the page. Preserve script loading order and attributes. The Voltage Divider loads its dependencies before the inline app, and the standalone calculators use ordered `defer` scripts.
4. Preview over HTTP, then publish over HTTPS. From the publishing root, run `python -m http.server 8000` and open `/calculators/<entry>.html` from the table above on that server. Preview again from one directory above the publishing root, with that directory name in the URL, to catch root-relative references before publishing under a prefix.

Serve JavaScript, catalog JSON, and images from the same origin and return the actual files for those requests. Missing files can disable resistor search or ratings, prevent LED catalog choices from loading, or prevent Optocoupler from starting. Publish pages, scripts, styles, and catalogs from the same checkout. On updates, revalidate unversioned assets or update their query-string versions. A `?v=…` suffix is part of the URL only.

Use a current browser that supports interactive SVG, `foreignObject` editors, native dialogs, canvas, and browser downloads. If the destination uses Content Security Policy, account for the calculators’ inline scripts and styles, same-origin fetches, and `data:` and `blob:` URLs for images and downloads. A sandboxed iframe also needs the permissions those features require. Clipboard copying has a manual fallback for browsers that restrict clipboard access.

## Move saved calculations

Memory is local to the browser profile and origin. A new path on the same origin keeps the history for that calculator. A new origin, including switching from HTTP to HTTPS, has its own history.

| Calculator | Local Storage key |
| --- | --- |
| Voltage Divider | `minipcb-divider-memory-v1` |
| Ohm’s Law | `minipcb-ohms-law-memory-v1` |
| LED Current | `minipcb-led-current-memory-v1` |
| Optocoupler | `minipcb-optocoupler-memory-v1` |
| RC Timing | `minipcb-rc-timing-memory-v1` |

To keep editable snapshots across origins, save the current calculation and copy the complete JSON value for that key from the old origin’s Local Storage viewer in browser developer tools. On the new origin, close any open calculator tabs and use the landing page’s storage viewer to add the same key and value. Back up an existing destination value before replacing it. This copies one complete history. Open the calculator and confirm it can recall a saved circuit. Download Markdown or schematic reports separately when you only need a record of the circuit.

## Build and source attribution

All calculators read `calculators/build.json` from beside their HTML. For a published build, write plain JSON with these fields.

| Field | Value |
| --- | --- |
| `builtAt` | ISO 8601 timestamp generated once when the site is packaged, with its timezone. |
| `commit` | Full 40-character hexadecimal Git revision of the code being published. |

The build stamp stays fixed while the circuit changes. The Voltage Divider also shows a separate analysis timestamp. The calculators show **Unpublished source** in local previews without valid build metadata. A plain server will not expand the checked-in [Jekyll template](build.json).

Each LTspice schematic includes a box above the circuit with the public calculator URL, the browser's UTC download time and the build stamp. Published builds include the full commit URL. Unpublished builds identify the repository only.

For a fork, update the corresponding source links as well as the metadata.

- In [voltage_divider.html](voltage_divider.html), replace the original public calculator URL used in reports and CSV exports. Set `calculatorRepository` to the repository being published and update its commit URL pattern and accessible label for the destination Git host.
- In [js/ohms-law.js](../js/ohms-law.js), [js/led-current.js](../js/led-current.js), [js/optocoupler.js](../js/optocoupler.js), and [js/rc-timing.js](../js/rc-timing.js), update the commit URLs in the schematic stamp and Markdown report for each tool you publish.
- In [js/ltspice-export.js](../js/ltspice-export.js), set the repository, commit path and public calculator directory to match the deployed pages.
- Keep manufacturer evidence links intact. If the build points to an upstream revision, ensure the timestamp, revision, and commit link all describe the build being served.

## GitLab Pages example

This job packages the selected calculators, generates a landing page, rewrites navigation and attribution, and versions scripts and stylesheets by content. Use it in a dedicated calculator repository or incorporate the copy steps into your existing build. GitLab Pages serves the output from `public/`. [GitLab Pages guide](https://docs.gitlab.com/user/project/pages/) · [GitLab CI publish syntax](https://docs.gitlab.com/ci/yaml/#pagespublish)

Put this in `.gitlab-ci.yml` on GitLab 17.10 or later. It publishes all five calculators by default. To publish a subset, set `CALCULATORS` to one or more comma-separated entry names. The valid names are `voltage_divider`, `ohms_law`, `led_current`, `optocoupler`, and `rc_timing`. For example, `CALCULATORS=led_current,optocoupler` publishes the two LED-based tools.

```yaml
deploy-calculators:
  image: python:3.13-alpine
  stage: deploy
  rules:
    - if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
  script:
    - |
      python - <<'PY'
      import hashlib
      import json
      import os
      import re
      import shutil
      from datetime import datetime, timezone
      from html import escape
      from pathlib import Path

      tools = {
          "voltage_divider": (
              "Voltage Divider Calculator",
              ["js/resistor-environment.js", "js/divider-current-load.js", "images/voltage_divider.svg"],
          ),
          "ohms_law": (
              "Ohm’s Law Calculator",
              ["calculators/ohms_law.css", "js/ohms-law.js"],
          ),
          "led_current": (
              "LED Current Calculator",
              ["calculators/led_current.css", "js/led-current.js"],
          ),
          "optocoupler": (
              "Optocoupler Calculator",
              ["calculators/optocoupler.css", "js/optocoupler.js"],
          ),
          "rc_timing": (
              "RC Timing Calculator",
              ["calculators/rc_timing.css", "js/resistor-environment.js", "js/capacitor-parts.js", "js/rc-timing-model.js", "js/rc-timing.js"],
          ),
      }
      device_indexes = {
          "led_current": Path("parts/LEDs/index.json"),
          "optocoupler": Path("parts/optocouplers/index.json"),
          "rc_timing": Path("parts/capacitors/index.json"),
      }
      standalone_scripts = {
          "ohms_law": "js/ohms-law.js",
          "led_current": "js/led-current.js",
          "optocoupler": "js/optocoupler.js",
          "rc_timing": "js/rc-timing.js",
      }
      requested = os.getenv("CALCULATORS", ",".join(tools))
      selected = list(dict.fromkeys(name.strip() for name in requested.split(",") if name.strip()))
      if not selected or any(name not in tools for name in selected):
          raise SystemExit("CALCULATORS must select from: " + ", ".join(tools))

      output = Path("public")
      manifest = Path("parts/index.json")
      catalog = json.loads(manifest.read_text(encoding="utf-8"))
      files = [
          "logo.png", "favicon.png", "calculators/calculator-memory.css",
          "calculators/circuit-image-export.css", "js/circuit-image-export.js", "js/ltspice-export.js",
          "js/calculator-memory.js", "js/resistor-parts.js", manifest,
          *(manifest.parent / family["file"] for family in catalog["families"]),
      ]
      for name in selected:
          files.extend([f"calculators/{name}.html", *tools[name][1]])
          if name in device_indexes:
              index = device_indexes[name]
              catalog_files = json.loads(index.read_text(encoding="utf-8"))["files"]
              files.extend([index, *(index.parent / file for file in catalog_files)])

      for path in dict.fromkeys(map(Path, files)):
          target = output / path
          target.parent.mkdir(parents=True, exist_ok=True)
          shutil.copy2(path, target)

      repository = os.environ["CI_PROJECT_URL"].rstrip("/")
      public_base = (os.getenv("CALCULATORS_PUBLIC_BASE_URL") or os.environ["CI_PAGES_URL"]).rstrip("/")
      upstream_repository = "https://github.com/miniPCB/minipcb.github.io"
      commit_path = "/-/commit/"
      spice = output / "js/ltspice-export.js"
      source = spice.read_text(encoding="utf-8").replace(json.dumps(upstream_repository), json.dumps(repository))
      source = source.replace("${repository}/commit/", "${repository}" + commit_path)
      source = source.replace("https://www.minipcb.com/calculators/", public_base + "/calculators/")
      spice.write_text(source, encoding="utf-8")
      for name in selected:
          if name not in standalone_scripts:
              continue
          script = output / standalone_scripts[name]
          source = script.read_text(encoding="utf-8").replace(
              upstream_repository + "/commit/", repository + commit_path
          )
          script.write_text(source, encoding="utf-8")

      asset_url = re.compile(r'\b(src|href)="(\.\./js/[^"?]+\.js|[a-z_][a-z0-9_-]*\.css)(?:\?[^"]*)?"')
      links = []
      for name in selected:
          label = tools[name][0]
          path = f"calculators/{name}.html"
          page = output / path
          source = page.read_text(encoding="utf-8")
          source = source.replace('href="/favicon.png"', 'href="../favicon.png"')
          source = source.replace('href="../tools.html"', 'href="../index.html"')
          if name == "voltage_divider":
              url = os.getenv("CALCULATOR_PUBLIC_URL") or f"{public_base}/{path}"
              source = source.replace("https://www.minipcb.com/calculators/voltage_divider.html", url)
              source = source.replace(json.dumps(upstream_repository), json.dumps(repository))
              source = source.replace("${calculatorRepository}/commit/", "${calculatorRepository}" + commit_path)
              source = source.replace("; GitHub commit", "; GitLab commit")

          def version_asset(match):
              attribute, relative_url = match.groups()
              digest = hashlib.sha256((page.parent / relative_url).read_bytes()).hexdigest()[:12]
              return f'{attribute}="{relative_url}?v={digest}"'

          page.write_text(asset_url.sub(version_asset, source), encoding="utf-8")
          links.append(f'<li><a href="{path}">{escape(label)}</a></li>')

      commit = os.environ["CI_COMMIT_SHA"]
      if not re.fullmatch(r"[a-fA-F0-9]{40}", commit):
          raise SystemExit("Expected a full source revision")
      metadata = {"builtAt": datetime.now(timezone.utc).isoformat(), "commit": commit}
      (output / "calculators/build.json").write_text(json.dumps(metadata) + "\n", encoding="utf-8")
      (output / "index.html").write_text(
          '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
          '<meta name="viewport" content="width=device-width, initial-scale=1">'
          '<title>Calculators</title></head><body><main><h1>Calculators</h1><ul>\n'
          + "\n".join(links) + '\n</ul></main></body></html>\n',
          encoding="utf-8",
      )
      PY
  pages:
    publish: public
```

The job uses GitLab’s `CI_PROJECT_URL`, `CI_COMMIT_SHA`, and `CI_PAGES_URL`. To use a custom domain in attribution, set `CALCULATORS_PUBLIC_BASE_URL` to the published site base URL, including any project prefix. `CALCULATOR_PUBLIC_URL` can override the full Voltage Divider URL. The replacements assume the original miniPCB source strings, so review them if you have already customized the code. If you run the copy steps locally, start with an empty output directory so it contains only the selected calculators. [GitLab predefined variables](https://docs.gitlab.com/ci/variables/predefined_variables/)

To add another calculator to the recipe, add a `tools` entry keyed by its HTML filename without `.html`. List its styles, scripts, and fetched assets. Add a device manifest to `device_indexes` if needed. Register its main script in `standalone_scripts` if it uses the same GitHub commit links. Adapt the rewrites if it uses different paths or attribution.

## Verify the moved copy

Serve the prepared output itself with `python -m http.server 8000 --directory public`. If you adapted the example for an existing site, use its own publishing directory.

1. Open each selected calculator from the landing page and confirm that its breadcrumb returns there. Check the browser Network and Console panels for script, stylesheet, catalog, and image failures. If you publish build metadata, verify that the stamp opens the exact deployed revision and stays fixed during edits.
2. **Voltage Divider.** Confirm that equal divider resistors and an open load produce half the input voltage. Check the solve modes, a signed current load, tolerance bounds, real-part search, and the parts list. Verify a selection from each catalog family under compatible settings.
3. **Ohm’s Law.** Confirm that 12 V across 1 kΩ produces 12 mA. Add series and parallel resistors, edit their values, tolerances, and footprints, and check dissipation and stress. Switch to a current source and verify the calculated load voltage and tolerance range.
4. **LED Current.** Choose a manufacturer LED in the device list and add a second LED in series. Edit the forward-voltage variation and try a parallel resistor branch. Confirm that Copy BOM includes the selected LED part number. Download a circuit SVG and LTspice `.asc` schematic.
5. **Optocoupler.** Select OLS449, enable the base-emitter shunt in U1, and switch between Inverting and Non-inverting. Confirm that the driven and dark output ranges update, and that R3 follows the emitter. Edit both supply tolerances and check the resistor ratings. Download a circuit SVG and LTspice `.asc` schematic.
6. **RC Timing.** Check that the default rise reaches 1.2 V in about 4.52 ms. Try Find R, Find C and Find t for both directions. Check that current is negative during discharge. Change the capacitor family, apply a nearby value and verify its part number in the BOM. Change the plotted quantity from the chart title. Open **LTspice** and press Enter for **Transient**. Compare the measured crossing time with the nominal delay. Reopen the chooser and select **Operating Point** to check the settled voltage and current.
7. Try the direct editors, Memory recall, and Circuit Characteristics on desktop and at phone width. Reload and recall a saved circuit. Check the Markdown report and use the in-frame Download circuit button to check SVG, PNG, JPEG and BMP output for the title, values, units, and attribution. Verify the direct toolbar SVG on Voltage Divider, LED Current, Optocoupler, and RC Timing and the parts-list copy where available.
8. Download the same LTspice schematic twice. Check that the download time advances, the source matches the page, and the circuit runs with measurements for the selected analysis. The [schematic source checks](tests/ltspice_export.html) cover published and unpublished builds.

For browser regression checks, keep [calculators/tests/](tests/) in the development tree and serve it over HTTP. Start with the [Voltage Divider](tests/mode_interactions.html), [Ohm’s Law](tests/ohms_law.html), [LED Current](tests/led_current.html), [Optocoupler](tests/optocoupler.html), and [RC Timing](tests/rc_timing.html) checks. The [build stamp](tests/calculator_stamp.html), framed export ([Voltage Divider](tests/frame_export.html), [standalone calculators](tests/standalone_frame_export.html)), and [Memory drawer](tests/memory_drawer.html) checks cover shared workflows.

Some integration checks expect the original site navigation, page markup, or GitHub attribution. The [broader divider suite](tests/voltage_divider.html) fetches [tools.html](../tools.html) and still expects the retired `.live-tag` heading. The [catalog integration test](tests/resistor_parts.html) loads [Part Number Radar](../part_number_radar.html). Copy the fixtures or adapt the assertions for the destination. The test pages can stay out of production.

The catalog gives supported part families with documented limits. Keep power and continuous working voltage as independent limits, and retain the calculation assumptions if you adapt the tools. The Voltage Divider’s part search is bounded by its search budget. The LTspice downloads use nominal component values. Use the calculators’ tolerance results for the reported bounds.
