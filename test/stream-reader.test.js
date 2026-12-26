'use strict';
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const mock = require('./helpers/mock-serialport');
const StreamReader = require('../lib/stream-reader');
const { buildOptions } = require('../lib/options');
const { waitFor, sleep, recorder, close } = require('./helpers/util');
const t = require('./helpers/telegrams');

const PORT = '/dev/meter';

describe('StreamReader', () => {
    const cleanup = [];
    afterEach(async () => {
        while (cleanup.length) {
            await cleanup.pop()();
        }
        mock.reset();
    });

    function start(config, source) {
        const log = recorder();
        const options = buildOptions(Object.assign({
            protocol: 'SmlProtocol', transport: 'SerialResponseTransport', requestInterval: '0'
        }, config), Object.assign({
            serialport: PORT, serialbaud: 9600, databits: 8, stopbits: 1, parity: 'none', tcphost: '127.0.0.1'
        }, source), () => {});
        options.retryDelay = 30;
        const reader = new StreamReader(options, log.handlers);
        cleanup.push(() => close(reader));
        reader.start();
        return { reader, log };
    }

    const lastPort = () => mock.ports[mock.ports.length - 1];
    const isOpen = () => lastPort() && lastPort().isOpen;

    describe('serial', () => {
        it('reads continuously and handles split telegrams', async () => {
            mock.binding.createPort(PORT);
            const { log } = start();
            await waitFor(isOpen, 'open port');
            await sleep(20);
            lastPort().emitData(t.SML.subarray(0, 100));
            await sleep(10);
            lastPort().emitData(t.SML.subarray(100));
            await waitFor(() => log.data.length === 1, 'first telegram');
            lastPort().emitData(t.SML);
            await waitFor(() => log.data.length === 2, 'second telegram');
            assert.strictEqual(mock.ports.length, 1, 'port stays open');
            assert.deepStrictEqual(log.errors, []);
        });

        it('reports a missing port once and connects when it appears', async () => {
            const { log } = start();
            await waitFor(() => log.errors.length >= 3, 'retries');
            assert.strictEqual(log.repeated, log.errors.length - 1);
            mock.binding.createPort(PORT);
            await waitFor(isOpen, 'open port');
            await sleep(20);
            lastPort().emitData(t.SML);
            await waitFor(() => log.data.length, 'data');
        });

        it('recovers from a damaged telegram', async () => {
            mock.binding.createPort(PORT);
            const { log } = start();
            await waitFor(isOpen, 'open port');
            await sleep(20);
            lastPort().emitData(t.SML_BROKEN);
            await waitFor(() => log.errors.length, 'error');
            await waitFor(() => mock.ports.length === 2 && isOpen(), 'open port');
            await sleep(20);
            lastPort().emitData(t.SML);
            await waitFor(() => log.data.length, 'data');
        });

        it('survives exceptions of the parser (#49)', async () => {
            // Some modules extend the prototype of arrays, smartmeter-obis uses for...in
            Object.defineProperty(Array.prototype, 'evil', { value: () => {}, enumerable: true, configurable: true });
            cleanup.push(() => delete Array.prototype.evil);
            mock.binding.createPort(PORT);
            const { log } = start();
            await waitFor(isOpen, 'open port');
            await sleep(20);
            lastPort().emitData(t.SML);
            await waitFor(() => log.errors.length, 'error');
            assert.match(log.errors[0], /getMessageTag is not a function/);
        });

        it('uses the configured timeout and keeps reading (#69)', async () => {
            mock.binding.createPort(PORT);
            const { log } = start({ messageTimeout: '0.1' });
            await waitFor(() => log.errors.length, 'timeout');
            assert.match(log.errors[0], /No or too long answer/);
            await waitFor(() => mock.ports.length > 1 && isOpen(), 'open port');
            await sleep(20);
            lastPort().emitData(t.SML);
            await waitFor(() => log.data.length, 'data');
        });

        it('reads once per trigger with a negative interval', async () => {
            mock.binding.createPort(PORT);
            const { reader, log } = start({ requestInterval: '-1' });
            await sleep(20);
            assert.strictEqual(mock.ports.length, 0);
            for (let i = 1; i <= 2; i++) {
                assert.strictEqual(reader.trigger(), true);
                assert.strictEqual(reader.trigger(), false, 'busy');
                await waitFor(() => mock.ports.length === i && isOpen(), 'open port');
                await sleep(20);
                lastPort().emitData(t.SML);
                await waitFor(() => log.data.length === i, 'data');
                await waitFor(() => !isOpen() && !reader.run, 'closed port');
            }
            assert.deepStrictEqual(log.errors, []);
        });

        it('a trigger skips the request interval', async () => {
            mock.binding.createPort(PORT);
            const { reader, log } = start({ requestInterval: '60' });
            for (let i = 1; i <= 2; i++) {
                await waitFor(() => mock.ports.length === i && isOpen(), 'open port');
                await sleep(20);
                lastPort().emitData(t.SML);
                await waitFor(() => log.data.length === i, 'data');
                await waitFor(() => !isOpen(), 'closed port');
                await sleep(10);
                if (i === 1) {
                    assert.strictEqual(reader.trigger(), true);
                }
            }
        });

        it('releases the port when closed, even while opening', async () => {
            mock.binding.createPort(PORT);
            const first = start();
            await close(first.reader); // open is still pending
            assert.strictEqual(mock.ports.filter((p) => p.isOpen).length, 0);
            const second = start();
            await waitFor(isOpen, 'open port');
            await close(second.reader);
            assert.strictEqual(mock.ports.filter((p) => p.isOpen).length, 0);
            assert.deepStrictEqual(second.log.errors, []);
        });

        it('reads two meters independently (#51)', async () => {
            mock.binding.createPort('/dev/a');
            mock.binding.createPort('/dev/b');
            const a = start({}, { serialport: '/dev/a' });
            const b = start({}, { serialport: '/dev/b' });
            await waitFor(() => mock.ports.length === 2, 'open ports');
            await sleep(20);
            mock.ports.find((p) => p.openOptions.path === '/dev/b').emitData(t.SML);
            await waitFor(() => b.log.data.length, 'data');
            assert.strictEqual(a.log.data.length, 0);
        });

        it('requests D0 data', async () => {
            mock.binding.createPort(PORT, { record: true });
            const { reader, log } = start({
                protocol: 'D0Protocol', transport: 'SerialRequestResponseTransport', requestInterval: '60'
            }, { serialbaud: 300 });
            await waitFor(() => isOpen() && lastPort().recording.includes('/?!\r\n'), 'sign on message');
            lastPort().emitData(t.D0_IDENTIFICATION);
            await waitFor(() => reader.run.connection.baudRate === 2400, 'changed baud rate');
            await sleep(50);
            lastPort().emitData(t.D0_DATA);
            await waitFor(() => log.data.length, 'data');
            assert.strictEqual(log.data[0]['6-0:9.20'].values[0].value, 64030874);
            assert.deepStrictEqual(log.errors, []);
        });
    });

    describe('tcp', () => {
        async function serve(handler) {
            const sockets = new Set();
            const server = net.createServer((socket) => {
                sockets.add(socket);
                socket.on('error', () => {});
                handler(socket);
            });
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
            cleanup.push(() => new Promise((resolve) => {
                sockets.forEach((s) => s.destroy());
                server.close(resolve);
            }));
            return server.address().port;
        }

        it('reconnects after the server closed the connection (#45)', async () => {
            let connections = 0;
            const port = await serve((socket) => {
                connections++;
                setTimeout(() => socket.end(t.SML), 20);
            });
            const { log } = start({ transport: 'TCPTransport' }, { tcpport: port });
            await waitFor(() => log.data.length >= 3, 'data of several connections');
            assert.ok(connections >= 3);
            assert.ok(log.errors.every((e) => e === 'Connection closed'), log.errors.join());
        });

        it('reports a refused connection and tries again', async () => {
            const { log } = start({ transport: 'TCPTransport' }, { tcpport: 1 });
            await waitFor(() => log.errors.length >= 2, 'errors');
            assert.match(log.errors[0], /ECONNREFUSED/);
            assert.strictEqual(log.repeated, log.errors.length - 1);
        });

        it('reads once per trigger with a negative interval', async () => {
            const port = await serve((socket) => setTimeout(() => socket.write(t.SML), 20));
            const { reader, log } = start({ transport: 'TCPTransport', requestInterval: -1 }, { tcpport: port });
            for (let i = 1; i <= 2; i++) {
                assert.strictEqual(reader.trigger(), true);
                await waitFor(() => log.data.length === i && !reader.run, 'data');
            }
            assert.deepStrictEqual(log.errors, []);
        });
    });
});
