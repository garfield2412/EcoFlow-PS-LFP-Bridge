# AGENTS.md

Instructions for agents working in this repository. Explicit user instructions
and established authorization take precedence. Keep changes focused and preserve
unrelated local modifications.

## Project map

- `src/`: ESP32 firmware (BMS, CAN/EcoFlow, HTTP, OTA and monitoring).
- `include/`: firmware interfaces, board pins and configuration.
- `lib/Overkill-Solar-BMS_2-Arduino-Library/`: bundled JBD protocol library.
- `data/`: web pages, JavaScript and CSS; source of the SPIFFS filesystem.
- `tests/`: Node.js regression tests; keep these tracked in Git.
- PlatformIO environment: `lilygo_tcan485` in `platformio.ini`.

## Interface conventions

- Keep all interface text in English; do not introduce localization for now.
- Keep navigation consistent across all pages. Shared assets are
  `bridge_navigation.css` and `bridge_navigation.js`.
- Expert Mode hides Events, PowerStream, RS485, CAN Log and Debug Log by default.
  It is a browser preference, not access control or a device configuration change.
- Preserve mobile usability, keyboard access and manual disclosure/zoom choices
  across live updates. Do not hide protection messages in collapsed details.
- Do not reintroduce firmware/build/protocol version lines in Snapshot, Live
  Readings or the parameter page. Identifiers may remain in diagnostic APIs.

## BMS and telemetry

- Parameter browsing and diagnostics are read-only. Add parameter writes,
  calibration, resets or control operations only when explicitly requested.
  Do not change BMS settings merely to test monitoring or repair the display.
- Preserve the original library cell limit; display the count reported by the
  BMS, bounded by supported storage. Do not hard-code an 8S display or silently
  discard an unexpected ninth cell. The existing limit is 16 cells / 4 NTCs.
- The current parameter reader uses JBD V12 `0xFA`; its parameter numbers differ
  from legacy direct-register addresses. Do not substitute legacy setters.
- Respect signed current, extended-unit bits and zero-based cell indices.
- Missing readings must be unavailable, not fabricated zero values. Derive data
  freshness from successful BMS responses, not HTTP/WebSocket activity.
- Distinguish configuration, observed hardware state and inferred values.
  Queued CAN transmission does not prove delivery; an initialized driver does
  not prove PowerStream connectivity. Do not label undecoded mode/power as known.
- Preserve bounded event/history buffers and serial-bus ownership. Do not run
  BMS requests concurrently from HTTP callbacks. Keep hot-path work small and
  avoid per-frame strings, logging, flash writes or unbounded allocations.

## Validation

Run the tests relevant to the changed behavior; a small text-only change does
not require the full suite. The full suite is:

```powershell
Get-ChildItem tests/*.test.cjs | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE -ne 0) { throw "Test failed: $($_.Name)" }
}
```

- Firmware changes: `pio run -e lilygo_tcan485`.
- Web asset changes: `pio run -e lilygo_tcan485 -t buildfs`.
- Before delivery: `git diff --check`.
- Verify changed pages and telemetry on the device when available. Clearly
  distinguish automated tests, API checks and actual visual/hardware testing.
- Document material behavior changes in `README.md`; keep source and tests aligned.

## Deployment and credentials

- Firmware and SPIFFS are separate images. Firmware-only updates do not deploy
  web changes. Web-only changes generally need only a filesystem update.
- The HTTP `/ota_update` handler recognizes a file named `spiffs.bin` as a
  filesystem image; `firmware.bin` is the application image. Never upload an
  image to the wrong partition. Device updates restart the ESP and clear its
  volatile event log. Verify the device returns and serves the expected assets.
- Use the device address from the current session; do not assume an old IP is
  still correct. Never trigger `/reboot` or other control links while merely
  checking navigation targets.
- Never print or commit WiFi/MQTT passwords. `/api/state` contains credentials;
  avoid dumping its response. Prefer narrow read-only endpoints or select only
  the specific non-sensitive fields required.
- Keep `.pio/`, generated images and temporary analysis files out of Git.
  `tests/` and this file belong in version control. Do not push without a request.
