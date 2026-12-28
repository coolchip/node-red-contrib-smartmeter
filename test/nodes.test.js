'use strict';
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const mock = require('./helpers/mock-serialport');
const helper = require('node-red-node-test-helper');
const smartmeterNode = require('../smartmeter.js');
const connectionNode = require('../smartmeter-connection.js');
const { waitFor, sleep } = require('./helpers/util');
const t = require('./helpers/telegrams');

helper.init(require.resolve('node-red'));

describe('nodes', () => {
    before(() => new Promise((resolve) => helper.startServer(resolve)));
    after(() => new Promise((resolve) => helper.stopServer(resolve)));
    afterEach(async () => {
        await helper.unload();
        mock.reset();
    });

    const load = (flow) => helper.load([connectionNode, smartmeterNode], [{ id: 'f', type: 'tab' }].concat(flow));

    function collect(id) {
        const messages = [];
        helper.getNode(id).on('input', (msg) => messages.push(msg));
        return messages;
    }

    // A node as it was saved by version 0.6.3
    const SERIAL = [
        {
            id: 'c', type: 'smartmeter-connection', sourcetype: 'serial', serialport: '/dev/meter', serialbaud: '9600',
            databits: '8', parity: 'none', stopbits: '1', httphost: 'localhost', httpport: '80', tcphost: 'localhost',
            tcpport: '502', filepath: '/dev/null'
        },
        {
            id: 'n', z: 'f', type: 'smartmeter', datasource: 'c', protocol: 'SmlProtocol',
            transport: 'SerialResponseTransport', requestInterval: '0', d0WakeupCharacters: '', d0SignOnMessage: '',
            d0BaudrateChangeoverOverwrite: '', protocolSmlIgnoreInvalidCRC: false, debugging: false, wires: [['out']]
        },
        { id: 'out', z: 'f', type: 'helper' },
        { id: 'c1', z: 'f', type: 'catch', scope: null, wires: [['errors']] },
        { id: 'errors', z: 'f', type: 'helper' }
    ];

    it('works with a flow of version 0.6.3', async () => {
        mock.binding.createPort('/dev/meter');
        await load(SERIAL);
        const out = collect('out');
        await waitFor(() => mock.ports.length && mock.ports[0].isOpen, 'open port');
        await sleep(20);
        mock.ports[0].emitData(t.SML);
        await waitFor(() => out.length, 'message');
        assert.deepStrictEqual(out[0].payload['1-0:1.8.1*255'].values, [{ value: 15338.5557, unit: 'kWh' }]);
    });

    it('errors trigger a catch node (#61)', async () => {
        const catchNode = require('@node-red/nodes/core/common/25-catch.js');
        await helper.load([connectionNode, smartmeterNode, catchNode], [{ id: 'f', type: 'tab' }].concat(SERIAL));
        const errors = collect('errors');
        await waitFor(() => errors.length, 'caught error');
        assert.match(errors[0].error.message, /^smartmeter-obis error: (?!Error)/);
        assert.strictEqual(errors[0].error.source.id, 'n');
    });

    it('decodes the payload of messages and keeps the other properties (#18, #58)', async () => {
        await load([
            { id: 'n', z: 'f', type: 'smartmeter', protocol: 'SmlProtocol', transport: 'MessageTransport', wires: [['out']] },
            { id: 'out', z: 'f', type: 'helper' }
        ]);
        const out = collect('out');
        const node = helper.getNode('n');
        node.receive({ topic: 'meter1', payload: t.SML });
        node.receive({ topic: 'meter2', payload: Buffer.concat([t.SML, t.SML]) });
        node.receive({ topic: 'broken', payload: 'nothing' });
        node.receive({ topic: 'meter3', payload: t.SML_HEX });
        await waitFor(() => out.length === 4, 'messages');
        assert.deepStrictEqual(out.map((m) => m.topic), ['meter1', 'meter2', 'meter2', 'meter3']);
        assert.strictEqual(out[3].payload['1-0:1.8.1*255'].values[0].value, 15338.5557);
    });

    it('returns the simple format on demand', async () => {
        const [connection, meter, ...others] = SERIAL;
        mock.binding.createPort('/dev/meter');
        await load([
            connection, { ...meter, outputFormat: 'simple' }, ...others,
            {
                id: 'm', z: 'f', type: 'smartmeter', protocol: 'SmlProtocol', transport: 'MessageTransport',
                outputFormat: 'simple', wires: [['out']]
            }
        ]);
        const out = collect('out');
        await waitFor(() => mock.ports.length && mock.ports[0].isOpen, 'open port');
        await sleep(20);
        mock.ports[0].emitData(t.SML);
        await waitFor(() => out.length === 1, 'serial message');
        helper.getNode('m').receive({ topic: 'meter', payload: t.SML });
        await waitFor(() => out.length === 2, 'decoded message');
        for (const { payload } of out) {
            assert.strictEqual(payload['1.8.0'], 15338.5557);
            assert.strictEqual(payload['16.7.0'], 563.5);
        }
        assert.strictEqual(out[1].topic, 'meter');
    });

    it('does nothing without a data source', async () => {
        await load([{ id: 'n', z: 'f', type: 'smartmeter', transport: 'SerialResponseTransport', wires: [] }]);
        assert.ok(helper.getNode('n'));
    });

    it('lists serial ports', async () => {
        mock.binding.createPort('/dev/meter');
        await load(SERIAL);
        await helper.request().get('/smartmeter-serialports').expect(200, ['/dev/meter']);
    });
});
