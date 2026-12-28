## node-red-contrib-smartmeter
[![npm version](https://badge.fury.io/js/node-red-contrib-smartmeter.svg)](https://badge.fury.io/js/node-red-contrib-smartmeter)
[![license](https://img.shields.io/github/license/mashape/apistatus.svg)](https://github.com/coolchip/node-red-contrib-smartmeter)

#### Node-RED Node, that reads and parses the data from smartmeter devices. Supports for example Hager eHz Energy Meter, EMH Energy Meter, EFR SmartGridHub, Siemens 2WR5, Elster AS1440, Iskraemeco MT174, Itron EM214 Typ 720.

This work depends on the great smartmeter Module ([smartmeter@github](https://github.com/Apollon77/smartmeter-obis) and [smartmeter@npm](https://www.npmjs.com/package/smartmeter-obis)).

### Install
Use the palette manager of Node-RED or run
```
npm install node-red-contrib-smartmeter
```
in your Node-RED user directory (usually `~/.node-red`). Requires Node.js 18 and Node-RED 3 or newer.

If the installation of an older version failed, remove it first and install the new one afterwards.

### How to use
Connect your reader, add a *smartmeter* node and configure its data source. You can import complete flows using
*Import > Examples > node-red-contrib-smartmeter*.

The output contains all received values, the key is the OBIS code:
```js
msg.payload["1-0:1.8.0*255"].values[0] // { value: 15338.5557, unit: "kWh" }
```

SML values also contain a `status` if the meter sends one.

#### Simple output
Select the output format *Simple* to get only the values, for example for MQTT or a database:
```js
msg.payload // { "1.8.0": 15338.5557, "16.7.0": 563.5, ... }
```
The prefix `1-0:` and the suffix `*255` are removed, all other OBIS codes are kept (for example `1-1:1.8.0`). Units and
status are omitted. A code with several values returns an array.

#### Sign of the power
Many meters already send a negative power while feeding in. Keep the default *As sent by the meter* for them, nothing has to
be configured.

Some meters always send a positive power (`15.7.0` or `16.7.0`) and report the direction with the bit `0x20` in the status
of `1.8.0`. Compare `msg.payload["1-0:1.8.0*255"].status` while feeding in and while consuming, then choose the matching
setting of *Sign of power*. For example an EMH eHZ-H sends `386` (0x182) while consuming and `418` (0x1A2) while feeding in, so
*Negative if status bit 0x20 is set* is right. Other meters may use the bit the other way round. Further bits can be set too, only `0x20` matters. A negative value
sent by the meter is never changed.

#### Protocol and transport
| Reader | Protocol | Transport |
| --- | --- | --- |
| The meter sends SML telegrams on its own (most modern meters) | SmlProtocol | SerialResponseTransport |
| The meter sends D0 telegrams on its own | D0Protocol | SerialResponseTransport |
| The meter has to be asked for D0 data | D0Protocol | SerialRequestResponseTransport |
| Serial to network adapter, the meter sends on its own | SmlProtocol or D0Protocol | Read data from a tcp socket |
| HTTP server (for example EFR SmartGridHub) | depends on the device | HttpRequestTransport |
| The data is received by another node (MQTT, UDP, HTTP request, ...) | depends on the device | Data from input message |

The TCP transport only listens. Meters which have to be asked for data can't be used with it.

#### Request interval
| Value | Behaviour |
| --- | --- |
| `0` | Read continuously. Files and HTTP servers are read once per second at most |
| `> 0` | Wait this number of seconds after each telegram. An incoming message requests the data immediately |
| `< 0` | Read only when a message is received |

#### Data from input message
Send one or more complete telegrams as `msg.payload`. SML telegrams have to be a buffer or a hex encoded string. All other
properties of the message are kept. No data source is needed. Make sure that nodes like *mqtt in* or *http request*
return a buffer.

### Troubleshooting
* **Several meters:** create a separate data source for every meter (*Add new smartmeter-connection...*). Nodes with the
  same data source share its settings.
* **No data:** a serial port can only be used by one program at a time. Remove other *serial* nodes using the same port.
* **Docker:** the container needs access to the device, for example `--device /dev/ttyUSB0`, and the user needs the
  permission to use it.
* **Long gaps after transmission errors:** reduce the timeout. A meter sending every second works well with 5 seconds.
* **Errors:** use a *catch* node to handle them. The node connects again by itself.
* **Missing values:** the node returns everything the meter sends. Some meters have to be unlocked with a PIN to send all
  values.
* **Missing sign:** see *Power without a sign*.

### Development
```
npm install
npm test
```
