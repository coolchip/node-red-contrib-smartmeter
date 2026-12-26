'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
require('./helpers/mock-serialport');
const { decode, toBuffer } = require('../lib/decode');
const { buildOptions } = require('../lib/options');
const t = require('./helpers/telegrams');

const options = (protocol) => buildOptions({ protocol, transport: 'MessageTransport' }, null, () => {});

describe('decode', () => {
    it('decodes SML', () => {
        const { results, errors } = decode(t.SML, options('SmlProtocol'));
        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(results[0]['1-0:1.8.1*255'].values, [{ value: 15338.5557, unit: 'kWh' }]);
    });

    it('decodes all SML telegrams of a buffer only on demand', () => {
        const data = Buffer.concat([Buffer.from([1, 2, 3]), t.SML, t.SML]);
        assert.strictEqual(decode(data, options('SmlProtocol'), { all: true }).results.length, 2);
        assert.strictEqual(decode(data, options('SmlProtocol')).results.length, 1);
    });

    it('decodes D0', () => {
        const data = Buffer.from(t.D0_IDENTIFICATION + t.D0_DATA);
        for (const all of [true, false]) {
            const { results, errors } = decode(data, options('D0Protocol'), { all });
            assert.deepStrictEqual(errors, []);
            assert.strictEqual(results.length, 1);
            assert.deepStrictEqual(results[0]['6-0:6.8'].values, [{ value: 29.055, unit: 'MWh' }]);
        }
    });

    it('decodes JSON', () => {
        const data = toBuffer(t.JSON_EFR, 'JsonEfrProtocol');
        const { results } = decode(data, options('JsonEfrProtocol'), { all: true });
        assert.deepStrictEqual(results[0]['1-1:1.8.1*255'].values, [{ value: 255.16, unit: 'kWh' }]);
    });

    for (const protocol of ['SmlProtocol', 'D0Protocol', 'JsonEfrProtocol']) {
        it(`reports exactly one error for invalid data (${protocol})`, () => {
            const { results, errors } = decode(Buffer.from('garbage'), options(protocol), { all: true });
            assert.strictEqual(results.length, 0);
            assert.strictEqual(errors.length, 1);
        });
    }

    it('reports empty data and damaged telegrams', () => {
        assert.strictEqual(decode(Buffer.alloc(0), options('SmlProtocol')).errors.length, 1);
        const { errors } = decode(t.SML_BROKEN, options('SmlProtocol'));
        assert.match(errors[0].message, /Wrong TL-Field/);
    });
});

describe('toBuffer', () => {
    it('accepts buffers, typed arrays and hex strings', () => {
        assert.deepStrictEqual(toBuffer(t.SML, 'SmlProtocol'), t.SML);
        assert.deepStrictEqual(toBuffer(new Uint8Array(t.SML), 'SmlProtocol'), t.SML);
        assert.deepStrictEqual(toBuffer(t.SML_HEX.replace(/(..)/g, '$1 '), 'SmlProtocol'), t.SML);
    });

    it('rejects everything else', () => {
        for (const payload of ['no hex', 'abc', '', 1234, null, undefined, {}]) {
            assert.throws(() => toBuffer(payload, 'SmlProtocol'));
        }
    });
});
