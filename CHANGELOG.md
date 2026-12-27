# Changelog

## Unreleased

Existing flows keep working without changes, the new options are off by default.

### Added
- SML values contain the `status` if the meter sends one (#32)
- Option to derive the sign of the power from the status of 1.8.0 (#32)
- Output format *Simple*: `{ "1.8.0": 15338.5557 }`

## 1.0.0

Existing flows keep working without changes. Requires Node.js 18 and Node-RED 3 or newer.

### Changed
- Update to smartmeter-obis 4 and serialport 12. They contain prebuilt binaries, so no compiler and no Python is needed
  anymore on common platforms (#46, #47, #48, #57, #63, #64, #65, #67, #72, #74)
- Files and HTTP servers are read once per second at most when the request interval is 0

### Added
- Transport *Data from input message* to decode telegrams received by other nodes, for example MQTT, UDP or HTTP
  (#18, #58)
- Configurable timeout (#69)
- The node shows its status
- Help text and example flows
- Automated tests

### Fixed
- Errors trigger catch nodes (#61)
- Exceptions while parsing a telegram don't terminate Node-RED anymore (#49)
- Reconnect when a TCP connection was closed (#45)
- HTTP: host names without `http://` work and binary SML data isn't damaged anymore (#62)
- A serial port which can't be opened is reported immediately and opened again as soon as it is available
- Forced D0 baud rates were rejected as invalid
- Invalid D0 files could block Node-RED
