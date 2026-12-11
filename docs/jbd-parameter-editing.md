# JBD parameter editing investigation

## Evidence

- [JBDTools PC manual, section 4.3](https://cdn-files.myshopline.com/file/store/1720492677212/JBD-PC-Software-Manual-20240719-EN%281%29.pdf#page=13) documents reading settings from the board before editing, writing the current page settings, and export/import. UI defaults do not establish actual board settings. Some sections require application login. The manual describes regular and UPXX protocols and AFE selection.
- Static inspection of the local JBDTools.exe string extraction found UPXX and several distinct AFE families, including SH303, BQ76XX and DC10XX. Windows file version metadata was 0.0.0.0. This inspection gives no evidence about the exact wire traffic, batch boundaries, or validation of a specific executable build.
- [JBD universal protocol V12, section 5](https://cdn-files.myshopline.com/file/store/1720492677212/JBD-Smart-BMS-RS485-RS232-UART-Protocl-New-pdf-WiFi.pdf#page=12) documents a factory session: enter via write command 0x00, write selected V12 words via 0xFA, exit via write command 0x01 with the documented save value. A write acknowledgement echoes start index and word count. Request address and values are 16-bit. No assumption of atomic writes or rollback follows from this.
- The bridge has a read-only V12 implementation in src/bms_parameters.cpp and bms2.cpp (read_parameter_block). The existing legacy setters in bms2.cpp use a different parameter mapping. The old factory-session helper is not proof of abort or rollback semantics for V12 OH17SA01.

## Validation groups

| Group | Relationship to verify before accepting an edit |
| --- | --- |
| Cell and pack voltage | OV release below trip, UV release above trip. Check delays and sensible ordering of operating, release, and protective limits. Pack limits and cell limits are independent protections, so compare pack limits against the verified count and intended per-cell operating envelope without auto-rewriting them as exact products. |
| Temperature | Validate each charge/discharge trip and release pair in its own direction. Check that the corresponding NTC inputs are physically present/enabled. Protocol temperatures use a 2731 offset and tenths of a degree. |
| Capacity and SOC | Nominal and cycle capacity are separate. Check full/empty SOC reference voltages and monotonic voltage-to-SOC points against cell chemistry. Keep learned capacity and cycle counters intact. Current and capacity scale depends on the units flag. |
| Balancing | Start voltage and cell delta interact with enable and charge-only flags, measured cell count and cell voltage limits. Preserve other packed bits when changing a flag. |
| Current and hardware | Separate charge and discharge limits and sign conventions. Validate delay and release behavior. AFE-specific hardware thresholds, multiplier bits, hardware delays and shunt configuration need their own profile and should stay read-only. |
| Cell count | Requires confirmed wiring, cell chemistry, pack limits and actual channels reported. OH17SA01 write support for the chosen count and the previously observed extra channel are unresolved. Do not infer this setting from UI cell count. |
| Ratings | Rated voltage/current/power fields are separate from safety thresholds. The effect of rewriting these on other integrations is unverified. |

See the protocol parameter table and JBDTools manual sections 4.3.2 and 4.3.3 for context. Hardware, manufacturing, calibration, cell-count and protection fields should remain out of the first write profile.

## Proposed implementation

1. Confirm the OH17SA01 firmware/AFE and match its V12 session with the manufacturer or a passive capture from JBDTools on a disconnected test setup. Establish acknowledgement, save, lost-link and exit behavior before a device write. Record the exact JBDTools release, model and firmware in the test report.
2. Start with one explicitly approved setting, such as nominal capacity, after confirming its effect on SOC and external integrations. Read a fresh baseline, export old raw values and validate the proposed delta server-side. Admit only known model/profile/parameter combinations; use the current units flags.
3. Queue a single job in the BMS loop. Keep it exclusive with polling and parameter scans for the duration of the factory session. Require an authenticated explicit write action, show old and new values, recheck baseline before entering factory mode, and send only changed words.
4. Verify response command, status, checksum, start index and count. End the session as documented, read the values back and confirm ordinary telemetry returns. On a timeout report an unknown result until a readback confirms the state, and avoid automatic retries or blind restoration. Recheck adjacent and related settings.
5. Test first with a simulated serial peer, including bad acknowledgements and lost responses, then an isolated compatible board. Confirm persistence by reading again after reboot. No live pack configuration was changed in this investigation.

The parameter page now includes a read-only nominal capacity preview. The bundled library documents that legacy factory exit value 0x2828 can reset the 0xAA protection counters, while the V12 manual specifies that value for exit. Confirm its OH17SA01 behavior and any alternative save method before enabling writes.

## Production workflow

The nominal capacity editor is available in the standard lilygo_tcan485 build. The owner confirmed that the experimental build wrote 100 Ah and that this value survived a BMS restart. The effect on the persistent protection counters remains unknown.

Read parameters, then edit Nominal capacity directly in its row. The edit stays in the browser until Save changes is confirmed. Discard changes restores the current readback. Export current parameters remains available for a backup. Disconnect charging and loads before saving. Only nominal capacity is currently writable. The endpoint requires the confirmation header and accepts the request only against the current parameter snapshot. The BMS loop then rechecks recent near-zero current, the old capacity and the units word before issuing the single-register write. The bridge checks acknowledgements and readback and reschedules an ordinary parameter scan. An unknown outcome blocks further edits until a bridge reboot. Check the actual BMS state before trying again.

The export contains parameter words. Protection history is outside that export and the save command may reset it. The existing firmware is intended for a trusted network. The HTTP endpoint does not authenticate individual users.

## OH17SA01 cell count

The [vendor 8S wiring diagram](https://jiabaida-bms.com/blogs/content/jbd-oh17sa01-smart-bms-7s-17s-wiring-diagram) shows BC7 and BC16 at cell 7 positive, BC17 at cell 8 positive, and BC8 through BC15 unconnected. The previously described wiring with BC8 through BC17 at cell 8 positive differs. Match the diagram to the exact board revision before changing physical connections. The [manufacturer product description](https://jbdbms.com/zh-hans-cn/pages/about-this-item-oh17sa01-) advertises automatic string count detection.

Read-only device check: parameter 31 = 9, live count = 9, cell frame = 18 bytes, ninth channel = 202 mV and protection mask = 2. Cached pack OV trip/release = 33.75/31.95 V; pack UV trip/release = 20.70/21.60 V. These are configuration observations and should be checked against the actual 8S operating envelope and cell datasheet.

Verify wiring and automatic detection before considering a write. Compare parameter 31, 0x03 live count and 0x04 payload length after correction. Follow with cell-to-pack voltage consistency, protection state, and a fresh parameter comparison. Check pack trip/release limits, configured chemistry, balance activation, and any PowerStream charge target independently. V12 supplies a generic write mechanism; persistence and the interaction of automatic detection with attempts to write parameter 31 remain unverified. Keep the field read-only pending these checks. The current bridge displays at most 16 cells, even though the BMS supports 17.
