'use strict';

const { ObisMeasurement } = require('smartmeter-obis');

const ENERGY = '1-0:1.8.0*255';
const POWER = ['1-0:15.7.0*255', '1-0:16.7.0*255'];
const DIRECTION_BIT = 0x20n;

/**
 * Some meters send the power without a sign, the direction is just a bit in the
 * status of 1.8.0. Its meaning isn't standardized, so it has to be configured.
 */
function applySign(result, powerSign) {
    const status = result[ENERGY] && result[ENERGY].status;
    if (status === undefined || !['bitSet', 'bitCleared'].includes(powerSign)) {
        return;
    }
    // 64 bit numbers are strings if they can't be represented as a number
    const isSet = (BigInt(status) & DIRECTION_BIT) !== 0n;
    if (isSet !== (powerSign === 'bitSet')) {
        return;
    }
    POWER.filter((id) => result[id]).forEach((id) => {
        result[id].values.forEach((entry) => {
            // Never touch a sign which was sent by the meter
            if (typeof entry.value === 'number' && entry.value > 0) {
                entry.value = -entry.value;
            }
        });
    });
}

/**
 * smartmeter-obis parses the status of the SML values, but doesn't return it.
 * Adds it to the results of a protocol instance.
 */
function addStatus(protocol, options) {
    if (options.protocol !== 'SmlProtocol') {
        return;
    }
    const prepareResult = protocol.prepareResult;
    protocol.prepareResult = function (list) {
        const result = prepareResult.call(this, list);
        for (let i = 0; i < list.getLength(); i++) {
            const entry = list.getListEntryAt(i);
            // The entries of a profile list don't have a status
            const status = entry.getStatus ? entry.getStatus() : undefined;
            if (status !== undefined) {
                let id;
                try {
                    id = new ObisMeasurement(entry.getObjName()).idToString();
                } catch (err) {
                    continue; // Invalid entries are ignored by smartmeter-obis too
                }
                if (result[id]) {
                    result[id].status = status;
                }
            }
        }
        applySign(result, options.powerSign);
        return result;
    };
}

module.exports = { addStatus };
