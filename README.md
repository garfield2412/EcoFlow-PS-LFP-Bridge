# EcoFlow PS LFP Bridge

ESP32-based bridge that lets you connect a **generic LiFePO₄ pack with a JBD/Overkill BMS** to an **EcoFlow PowerStream** via CAN, and emulate a **Delta 2 battery** on the PowerStream’s battery port.

In short:  
**Any JBD LiFePO₄ pack → ESP32 LilyGO TCAN485 → EcoFlow PowerStream (thinks it's a Delta 2).**

This allows:

- PowerStream to **charge the external pack from PV**  
- PowerStream to **discharge from the pack into your AC loads**, just like with a real EcoFlow battery.

> ⚠️ **High-level hacky project for tinkerers. Not affiliated with or endorsed by EcoFlow.  
> Use at your own risk. You are responsible for your own safety and compliance.**

## Thanks

Many thanks to [@bulldog5046](https://github.com/bulldog5046) for kick-starting all of this - go look at the extensive details in  
[EcoFlow-CanBus-Reverse-Engineering](https://github.com/bulldog5046/EcoFlow-CanBus-Reverse-Engineering).

This project would have been considerably more difficult without the work done by [@stewartoallen](https://github.com/stewartoallen) on  
[wattzup](https://github.com/GridSpace/wattzup), which was invaluable for understanding and validating EcoFlow CAN behaviour.

## Hardware Required

* LilyGO T-CAN485 ESP32 board
* EcoFlow PowerStream
* LiFePO₄ battery with JBD / Overkill Solar BMS
* Suitable wiring and connectors (PS Battery Cable)

## WiFi Behaviour

- On boot:
  - Tries saved WiFi credentials (if any)
  - If connect fails or none saved → starts AP:
    - SSID: `EcoFlowBridge-XXXX` (XXXX = last 4 hex characters of MAC/deviceId)
    - AP IP: `192.168.4.1`
    - Password: ecoflow123
- Web UI available on AP IP or WiFi IP
- WiFi configuration stored

## Web UI
<img width="1893" height="942" alt="Screenshot" src="https://github.com/user-attachments/assets/883dc634-e018-405c-955f-554ae397d038" />

The home page BMS snapshot and BMS Live Readings page display individual cell voltages, minimum/maximum
cell voltage and their difference in mV. It automatically shows the cell count
reported by the BMS, up to the original library limit of 16 cells (8 rows for 8S).
Unavailable cell readings and incomplete min/max/difference values appear as `—`.
The same readings are available via `/api/bms` and the `/bms` WebSocket as
`cell_count`, `cells_mv`, `min_cell_mv`, `max_cell_mv` and `cell_delta_mv`.
Array indices are zero-based; the UI labels start at Cell 1.
Deploy both firmware and the SPIFFS filesystem to update the live page.

## CAN Messages - Delta 2

<img width="938" height="1844" alt="Screenshot_20251212_191706_Samsung Internet(1)" src="https://github.com/user-attachments/assets/9d7ab911-785e-4ebb-bae3-04792293ec46" />

## MQTT & Home Assistant

- Configurable MQTT:
  - Host / port / user / password / base topic (default `ecoflow_bridge`)
  - Enable/disable MQTT
- Uses **Home Assistant MQTT Discovery**

## Wiring

* **PS**   -   **XT150**
* 1    -    5	     Wakeup?
* 2    -    6      Wakeup?
* 3    -    1      CAN +
* 4    -    2      CAN -
* 5&6  -    4      Battery Enable
* N/A  -    3      (Not Connected)

<img width="544" height="215" alt="LilyGo Wiring" src="https://github.com/user-attachments/assets/51085fdf-5517-41a7-a293-b5a3505d484e" />


<img width="667" height="337" alt="Powerstream wiring" src="https://github.com/user-attachments/assets/744ec501-6cf7-4889-a36a-8e9d347f2773" />

### BMS diagnostics (2.1.1-garfield.1)

Both BMS views show a fixed 0-5 V cell bar scale with the lowest cell in amber
and highest in green (equal cells use the neutral color). Data older than 10 s
is marked STALE and dimmed. Age is measured from successful BMS basic/cell
responses, not browser polling or WebSocket traffic. No response is shown as
unavailable, never as a fresh zero. Protection flags are decoded independently;
unknown bits remain visible. A stale protection status is historical.
Firmware release/build identifiers remain available in the API. Snapshot and
live readings omit the version/build line. Deploy firmware and SPIFFS as a pair
and hard-refresh.
API/WebSocket add basic_age_ms, cells_age_ms, protection_bits, fw_version and
fw_build. The existing protection_status field is a legacy boolean summary.

### Read-only JBD parameters (2.1.2-garfield.1)

Home and BMS Live link to `/bms_parameters.html`. The page presents parameters
in JBDTools-style groups. Press **Read parameters** to start a cached read of
V12 parameter numbers 0-122. `POST /api/bms/parameters/read` queues the scan;
`GET /api/bms/parameters` reads the cached raw words, per-register status and
progress without touching the serial bus. A second scan is rejected while busy.
Each BMS loop reads at most eight words using **0xA5 / 0xFA only**, with a 500 ms
timeout and strict start/count/payload-length/checksum/status checks. The scan
never enters factory mode, writes EEPROM, clears faults or controls MOSFETs.
Normal BMS polling continues between blocks. Failed/unsupported blocks remain
unavailable, not zero. No legacy factory-mode fallback is attempted.
Capacity/current scaling follows configuration bit 12; temperature uses the V12
2731 offset. IC-dependent protection words remain raw; this is not a full clone
of every JBDTools/AFE variant. A valid reply does not guarantee every optional
field has a defined meaning on every model. Raw register values remain visible.
Protocol source: https://cdn-files.myshopline.com/file/store/1720492677212/JBD-Smart-BMS-RS485-RS232-UART-Protocl-New-pdf-WiFi.pdf

UI language: keep all interface text in English for now; do not introduce localization.

### Live dashboard

`/bms_readings` adds inline SVG icons, a BMS-reported SOC ring, voltage/current/
power/temperature cards, charge/discharge estimates and separate Canvas charts.
History stays in the browser, is capped at 240 samples and displays up to ten
minutes. Repeated snapshots and stale samples do not add history. Lines break
across gaps over ten seconds. Voltage is auto-scaled; current is symmetric about
zero. Reloading or Clear history discards history. The page uses no external
assets or chart dependencies and does not add BMS polling or change settings.

### Extended live monitoring (2.1.4-garfield.1)

HTTP and WebSocket telemetry include remaining/nominal capacity in Ah, live
cycle count, reported charge/discharge MOS status, per-cell balancing flags and
all reported temperatures up to the original library limit of four sensors.
Sensor labels are numbered, not assigned to unverified physical locations.
No BMS control commands are added. Basic-frame bit 7 selects extended current/
capacity units; balancing combines both 16-bit words. Missing NTC bytes are
unavailable rather than residual values. Browser history adds 0-100% SOC and
all reported temperature channels; missing readings break their series.

### Navigation

All six pages use the same header links: Home, BMS Live, BMS Parameters, CAN Log,
Debug Log and OTA. The current page is marked with aria-current. Reboot is a
separate device action. Status indicators and log controls stay in a secondary
header row. Shared styling lives in data/bridge_navigation.css; links are plain
HTML and work without JavaScript. Controls on Home contain device toggles only.

The canonical parameter-page URL is `/bms_parameters`; `/bms_parameters.html` remains available. UI pages/assets use no-store responses to avoid stale navigation after OTA updates.

### Cell comparison and mobile layout

Snapshot and Live show the cell number(s) matching each reported min/max value,
including ties. The optional **Zoom cell differences** checkbox uses a clearly
labelled automatic millivolt window, at least 20 mV wide, and includes every
valid reported cell/outlier. Default bars keep the 0-5 V scale. Zoom changes only
the display, never BMS values, cell count or protection thresholds.
On phones, Live starts sensor/connection details and history collapsed, while
core measurements, MOS status, protection messages and data age stay visible.
History continues recording while collapsed and redraws when reopened. Manual
open/close choices survive live updates. Navigation scrolls horizontally on
narrow screens and the header scrolls out of view to preserve screen space.

### Monitoring pages (2.1.5-garfield.1)

- `/events`: the last 128 observed state transitions, held in a fixed ESP RAM ring.
  Reloading the browser retains them; ESP reboot resets them. Timestamps use
  synchronized Unix time where available, otherwise uptime. Protection, BMS
  freshness, reported MOS/balance, WiFi, CAN configuration/driver and heartbeat
  changes are sampled every second. Brief changes between samples may be missed.
- `/diagnostics`: passive RS485 counters (all existing bridge requests), valid
  responses, checksum/framing/rejection/noise/timeout counts, response age and RTT.
  Attempts/retries are counted; no percentage implies one reply per request.
- `/powerstream`: configured RX/TX, observed driver state/CAN traffic and decoded
  heartbeat/serial/message observations. No CAN traffic is neutral, not proof
  of disconnection. Driver-queued TX is not confirmation of wire delivery.
  The existing application-message decoder does not validate its message CRC;
  decoded message observations are labelled accordingly. PowerStream operating
  mode/power remain unknown; battery power is explicitly sourced from JBD.

New read-only endpoints: `/api/events` and `/api/diagnostics`. Event capture uses
no filesystem writes and does not add BMS/CAN requests. Diagnostics do not clear
BMS protection/history or change any settings. RS485 malformed oversized frames
are rejected before checksum reads can exceed the receive buffer.

### Expert Mode

The shared header has an **Expert Mode** switch on every page. Off by default,
it hides Events, RS485, PowerStream, CAN Log and Debug Log from navigation.
Home, BMS Live, BMS Parameters and OTA stay visible. The preference is stored in
browser localStorage and synchronized across tabs; storage failures fall back
to the current page. This only changes navigation visibility, not device
settings or direct-page access. Switching it off does not interrupt an open
expert page or change logging/monitoring behavior.

The BMS Live page reconnects automatically when restored from the browser's back/forward cache and keeps its in-memory chart history. See [the audit notes](docs/repository-audit.md) for remaining firmware and UI findings.

The Live view prioritizes pack voltage and power beside state of charge. Cell rows separate the voltage text from the bar and label the lowest and highest readings. Active BMS protections appear above the Live gauges.

Open **Wi-Fi Setup** from the main navigation to connect the bridge to a router. The same page is available from the bridge access point. Home shows connection status. Open **MQTT Setup** in the main navigation to configure the broker.

In **Wi-Fi Setup**, use **Find Wi-Fi networks** and select an SSID before entering its password. Hidden networks can be entered manually.

BMS Live shows the mean voltage across all reported cells when every cell reading is available and fresh.

**Nominal capacity** is the editable BMS parameter. See [the save workflow](docs/jbd-parameter-editing.md#production-workflow) for inline editing, browser confirmation, and readback.

Set **Bridge hostname** in **Wi-Fi Setup** to name the shared web header and advertise that name to your router on the next Wi-Fi connection.
