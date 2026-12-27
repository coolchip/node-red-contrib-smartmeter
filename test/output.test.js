'use strict';
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert');
const mock = require('./helpers/mock-serialport');
const StreamReader = require('../lib/stream-reader');
const { decode } = require('../lib/decode');
const { simplify } = require('../lib/simplify');
const { addStatus } = require('../lib/sml-status');
const { buildOptions } = require('../lib/options');
const { waitFor, sleep, recorder, close } = require('./helpers/util');
const t = require('./helpers/telegrams');

const ENERGY = '1-0:1.8.0*255';
const POWER = '1-0:16.7.0*255';

const options = (config) => buildOptions(Object.assign({
    protocol: 'SmlProtocol', transport: 'MessageTransport', protocolSmlIgnoreInvalidCRC: true
}, config), null, () => {});
const read = (data, config) => decode(data, options(config)).results[0];

describe('status', () => {
    it('is added only to values which have one', () => {
        const result = read(t.SML);
        assert.strictEqual(result[ENERGY].status, 0x182);
        assert.ok(!('status' in result[POWER]));
        assert.strictEqual(read(t.SML_FEED_IN)[ENERGY].status, 0x1a2);
    });

    it('is the only change of the complete format', () => {
        const { SmlProtocol } = require('smartmeter-obis');
        let original;
        new SmlProtocol(options(), (err, result) => { original = result; }).handleMessage(t.SML);
        const result = read(t.SML);
        delete result[ENERGY].status;
        assert.deepStrictEqual(result, original);
    });

    describe('of a serial meter', () => {
        afterEach(() => mock.reset());

        it('is returned and used for the sign', async () => {
            mock.binding.createPort('/dev/meter');
            const log = recorder();
            const reader = new StreamReader(buildOptions({
                protocol: 'SmlProtocol', transport: 'SerialResponseTransport', protocolSmlIgnoreInvalidCRC: true,
                powerSign: 'bitSet'
            }, { serialport: '/dev/meter', serialbaud: 9600 }, () => {}), log.handlers);
            reader.start();
            await waitFor(() => mock.ports.length && mock.ports[0].isOpen, 'open port');
            await sleep(20);
            mock.ports[0].emitData(t.SML_FEED_IN);
            await waitFor(() => log.data.length, 'data');
            await close(reader);
            assert.strictEqual(log.data[0][ENERGY].status, 0x1a2);
            assert.strictEqual(log.data[0][POWER].values[0].value, -563.5);
        });
    });
});

describe('sign of power', () => {
    const cases = [
        [undefined, 563.5, 563.5],
        ['', 563.5, 563.5],
        ['bitSet', 563.5, -563.5],
        ['bitCleared', -563.5, 563.5]
    ];
    for (const [powerSign, consuming, feedingIn] of cases) {
        it(`${powerSign}: ${consuming} / ${feedingIn}`, () => {
            assert.strictEqual(read(t.SML, { powerSign })[POWER].values[0].value, consuming);
            assert.strictEqual(read(t.SML_FEED_IN, { powerSign })[POWER].values[0].value, feedingIn);
        });
    }

    // Runs the hook with a synthetic list of [objName, status, value]
    function prepare(entries) {
        const protocol = {
            prepareResult: () => Object.fromEntries(entries.filter(([name]) => name.length === 6).map(([name, , value]) => [
                `${name[0]}-${name[1]}:${name[2]}.${name[3]}.${name[4]}*${name[5]}`, { values: [{ value }] }
            ]))
        };
        addStatus(protocol, { protocol: 'SmlProtocol', powerSign: 'bitSet' });
        return protocol.prepareResult({
            getLength: () => entries.length,
            getListEntryAt: (i) => ({ getObjName: () => Buffer.from(entries[i][0]), getStatus: () => entries[i][1] })
        });
    }

    it('supports 15.7.0 and 64 bit states, keeps negative values and other codes', () => {
        const result = prepare([
            [[1, 0, 1, 8, 0, 255], '9223372036854775840', 5],
            [[1, 0, 15, 7, 0, 255], undefined, 100],
            [[1, 0, 16, 7, 0, 255], undefined, -100],
            [[1, 0, 36, 7, 0, 255], undefined, 30],
            [[1, 2], 1, 0]
        ]);
        assert.deepStrictEqual(Object.values(result).map((r) => r.values[0].value), [5, -100, -100, 30]);
    });

    it('changes nothing without a status', () => {
        const result = prepare([[[1, 0, 1, 8, 0, 255], undefined, 5], [[1, 0, 16, 7, 0, 255], undefined, 100]]);
        assert.strictEqual(result[POWER].values[0].value, 100);
    });
});

describe('simplify', () => {
    it('returns short codes and values', () => {
        const result = simplify(read(t.SML));
        assert.strictEqual(result['1.8.0'], 15338.5557);
        assert.strictEqual(result['16.7.0'], 563.5);
        assert.strictEqual(Object.keys(result).length, Object.keys(read(t.SML)).length);
    });

    it('keeps other channels and previous values, returns several values as array', () => {
        assert.deepStrictEqual(simplify({
            '1-0:1.8.0*255': { values: [{ value: 1 }] },
            '1-1:1.8.0*255': { values: [{ value: 2 }] },
            '1-0:1.8.0*1': { values: [{ value: 3 }] },
            '6-0:6.8': { values: [{ value: 4 }, { value: 'x' }] },
            '1-0:0.0.0*255': { values: [] }
        }), { '1.8.0': 1, '1-1:1.8.0': 2, '1.8.0*1': 3, '6-0:6.8': [4, 'x'], '0.0.0': undefined });
    });
});
