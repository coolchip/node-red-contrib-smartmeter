'use strict';

const DEFAULT_MESSAGE_TIMEOUT = 120; // seconds, same default as smartmeter-obis
const DEFAULT_HTTP_TIMEOUT = 2; // seconds, same default as smartmeter-obis
const MAX_BUFFER_SIZE = 300000;

function toNumber(value, fallback) {
    if (value === undefined || value === null || String(value).trim() === '') {
        return fallback;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

/**
 * Builds the request url. The host may be a plain host name or a complete url
 * (http://host/path). The port of the node configuration is only used when the
 * url doesn't contain one.
 */
function buildHttpUrl(host, port) {
    const text = String(host || 'localhost').trim();
    const hasScheme = /^https?:\/\//i.test(text);
    const url = new URL(hasScheme ? text : `http://${text}`);
    const authority = text.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
    if (!/:\d+$/.test(authority) && port) {
        url.port = String(port);
    }
    return url.href;
}

/**
 * Translates the configuration of both nodes to the options of smartmeter-obis.
 * Node-RED stores many of the values as strings, but smartmeter-obis compares
 * them strictly, so numbers have to be converted.
 */
function buildOptions(config, datasource, logger) {
    const source = datasource || {};
    const messageTimeout = toNumber(config.messageTimeout, 0);
    const streamTimeout = (messageTimeout > 0 ? messageTimeout : DEFAULT_MESSAGE_TIMEOUT) * 1000;

    const options = {
        protocol: config.protocol,
        transport: config.transport,
        requestInterval: toNumber(config.requestInterval, 0),
        transportSerialPort: source.serialport,
        transportSerialBaudrate: source.serialbaud,
        transportSerialDataBits: source.databits,
        transportSerialStopBits: source.stopbits,
        transportSerialParity: source.parity,
        transportSerialMessageTimeout: streamTimeout,
        // The TCP transport reads the buffer size of the serial transport too
        transportSerialMaxBufferSize: MAX_BUFFER_SIZE,
        transportTcpHost: source.tcphost,
        transportTcpPort: toNumber(source.tcpport, 502),
        transportTcpMessageTimeout: streamTimeout,
        transportTcpMaxBufferSize: MAX_BUFFER_SIZE,
        transportHttpRequestTimeout: (messageTimeout > 0 ? messageTimeout : DEFAULT_HTTP_TIMEOUT) * 1000,
        transportLocalFilePath: source.filepath,
        protocolD0WakeupCharacters: toNumber(config.d0WakeupCharacters, 0),
        protocolD0SignOnMessage: config.d0SignOnMessage,
        protocolD0BaudrateChangeoverOverwrite: toNumber(config.d0BaudrateChangeoverOverwrite, 0),
        protocolSmlIgnoreInvalidCRC: Boolean(config.protocolSmlIgnoreInvalidCRC),
        powerSign: config.powerSign,
        obisNameLanguage: 'de',
        obisFallbackMedium: 6,
        debug: config.debugging ? 2 : 0,
        logger
    };
    if (config.transport === 'HttpRequestTransport') {
        options.transportHttpRequestUrl = buildHttpUrl(source.httphost, source.httpport);
    }
    return options;
}

module.exports = { buildOptions, buildHttpUrl, toNumber };
