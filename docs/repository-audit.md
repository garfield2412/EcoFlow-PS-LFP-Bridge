# Repository audit (2026-12-11)

Baseline: `35ec6ba` (firmware `2.1.5-garfield.1`), main on the Garfield fork. Scope: firmware with hardware implications. Local .vscode files are outside the audit changes.

| Priority | Evidence and impact | Disposition |
| --- | --- | --- |
| High | `src/web.cpp:124,192,200` includes Wi-Fi and MQTT credentials in state responses. `src/ota.cpp:43-96,110-125` uses global updater error state as its HTTP success signal and the legacy handler restarts unconditionally. OTA routes need a request-scoped completion result and an access-control review. | Confirm API and compatibility requirements before changing endpoint behavior. Static review only. |
| High | `src/web.cpp:41-94,212-224` reads mutable BMS fields individually while `bms2.cpp:2101-2151` publishes field updates. A response can combine different polls, particularly around a cell count change or failed cell query. | Add a bounded coherent snapshot, copied under a short lock. Keep serial I/O outside the lock and preserve response fields. Requires a firmware regression harness. |
| High | `src/bms.cpp:248` casts the NTC float into an unsigned byte consumed by `src/ecoflow.cpp:445-453,499,548`. Missing or negative temperatures need a defined representation. | Agree on CAN encoding and missing-data behavior before changing values sent to PowerStream. Verify on hardware. |
| Medium | `bms2.cpp:209,2108-2114` uses a previous protection status that is never updated and misattributes pack fault bits 2 and 3. Persistent faults can increment the legacy counters repeatedly. | Verify intended counter semantics and add a host test before a separate protection-related change. |
| Medium | `src/ecoflow.cpp:1072` reads the application CRC without validating it. The diagnostic API reports that limitation. | Establish expected CRC from known-good captures and agree on frame acceptance changes before implementation. |
| Medium | `data/bms_live.js` closed its socket and timers on pagehide without restoration. The VM regression failed before the fix. Monitoring and BMS Parameters also lack restore handlers (`data/monitoring.js:72`, `data/bms_parameters.js:147`). | Live fixed and regression-tested. Extend polling pages in a separate change with tests for cancellation and old responses. |

The JBD receive path bounds payloads and checks status and checksum before accepting frames (`bms2.cpp:1790-1894`). Basic and cell decoders validate lengths, and the parameter scan runs from the polling loop (`src/bms.cpp`, `src/bms_parameters.cpp`). The Node suites exercise browser decoding, age, unavailable values, navigation and expert visibility. They do not execute the C++ receiver. Add host fixtures for valid, incomplete and rejected responses plus signed and extended units before modifying the decoder.

The build reports 80,216 bytes of static RAM and 1,146,885 bytes of application flash. Event and chart histories are bounded. Stack high-water marks, concurrent request memory use, serial timings, real browser cache eligibility and physical CAN behavior remain unmeasured.

Implementation order: fix the reproduced Live lifecycle issue; address read-only snapshots and polling lifecycle with targeted tests; review public HTTP/OTA behavior and CAN or protection changes with the maintainer. Verification of this change is local only: six Node suites, application and SPIFFS PlatformIO builds, and Git whitespace checks. No device or visual tests were performed.
