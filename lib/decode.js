'use strict';

const smartmeterObis = require('smartmeter-obis');
const { addStatus } = require('./sml-status');

const PROTOCOLS = ['SmlProtocol', 'D0Protocol', 'JsonEfrProtocol'];

/**
 * Converts the payload of an incoming message to a buffer. SML telegrams are
 * binary, so a string has to contain them hex encoded.
 */
function toBuffer(payload, protocol) {
    if (Buffer.isBuffer(payload)) {
        return payload;
    }
    if (payload instanceof Uint8Array) {
        return Buffer.from(payload);
    }
    if (typeof payload === 'string') {
        if (protocol !== 'SmlProtocol') {
            return Buffer.from(payload);
        }
        const hex = payload.replace(/\s+/g, '');
        if (hex.length > 0 && hex.length % 2 === 0 && /^[0-9a-f]+$/i.test(hex)) {
            return Buffer.from(hex, 'hex');
        }
        throw new Error('A SML telegram has to be a buffer or a hex encoded string');
    }
    if (protocol === 'JsonEfrProtocol' && payload !== null && typeof payload === 'object') {
        return Buffer.from(JSON.stringify(payload));
    }
    throw new Error(`Unsupported payload type: ${payload === null ? 'null' : typeof payload}`);
}

/**
 * Decodes the complete telegrams in a buffer without using a transport.
 * Returns the results and all errors, it never throws because of invalid data.
 */
function decode(data, options, { all = false } = {}) {
    if (!PROTOCOLS.includes(options.protocol)) {
        throw new Error(`Unsupported protocol: ${options.protocol}`);
    }

    const results = [];
    const errors = [];
    const protocol = new smartmeterObis[options.protocol](Object.assign({}, options), (err, result) => {
        if (err) {
            errors.push(err);
        } else {
            results.push(result);
        }
    });

    addStatus(protocol, options);

    let rest = data;
    try {
        protocol.initState();
        while (rest && rest.length > 0) {
            const known = errors.length;
            if (!protocol.checkMessage(rest)) {
                // Whatever follows a decoded telegram is just padding
                if (results.length === 0 && errors.length === known) {
                    errors.push(new Error('Received data does not contain a complete telegram'));
                }
                break;
            }
            const remaining = protocol.handleMessage(rest);
            if (remaining && remaining.length >= rest.length) {
                break;
            }
            rest = remaining;
            if (protocol.isProcessComplete()) {
                if (!all) {
                    break;
                }
                protocol.initState();
            }
        }
    } catch (err) {
        errors.push(err);
    }

    if (results.length === 0 && errors.length === 0) {
        errors.push(new Error('Received data does not contain any values'));
    }
    return { results, errors };
}

module.exports = { decode, toBuffer };
