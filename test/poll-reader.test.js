'use strict';
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
require('./helpers/mock-serialport');
const PollReader = require('../lib/poll-reader');
const { buildOptions } = require('../lib/options');
const { waitFor, sleep, recorder, close } = require('./helpers/util');
const t = require('./helpers/telegrams');

describe('PollReader', () => {
    const cleanup = [];
    afterEach(async () => {
        while (cleanup.length) {
            await cleanup.pop()();
        }
    });

    async function serve(handler) {
        const server = http.createServer(handler);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        cleanup.push(() => new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
        }));
        return server.address().port;
    }

    function start(config, source) {
        const log = recorder();
        const reader = new PollReader(buildOptions(Object.assign({
            protocol: 'SmlProtocol', transport: 'HttpRequestTransport', requestInterval: -1
        }, config), source, () => {}), log.handlers);
        cleanup.push(() => close(reader));
        reader.start();
        return { reader, log };
    }

    it('reads binary SML by http without a scheme in the host', async () => {
        const port = await serve((req, res) => res.end(t.SML));
        const { log } = start({ requestInterval: 60 }, { httphost: '127.0.0.1', httpport: port });
        await waitFor(() => log.data.length, 'data');
        assert.strictEqual(log.data[0]['1-0:1.8.1*255'].values[0].value, 15338.5557);
        assert.deepStrictEqual(log.errors, []);
    });

    it('sends credentials of the url', async () => {
        let header;
        const port = await serve((req, res) => {
            header = req.headers.authorization;
            res.end(t.SML);
        });
        const { log } = start({ requestInterval: 60 }, { httphost: 'http://me:p%40ss@127.0.0.1', httpport: port });
        await waitFor(() => log.data.length, 'data');
        assert.strictEqual(header, `Basic ${Buffer.from('me:p@ss').toString('base64')}`);
    });

    it('reports http errors, refused connections and timeouts', async () => {
        const failing = await serve((req, res) => {
            res.statusCode = 500;
            res.end();
        });
        const silent = await serve(() => {});
        const cases = [[failing, /500/], [1, /./], [silent, /timed out after 50 ms/]];
        for (const [port, expected] of cases) {
            const { reader, log } = start({ messageTimeout: 0.05 }, { httphost: '127.0.0.1', httpport: port });
            assert.strictEqual(reader.trigger(), true);
            assert.strictEqual(reader.trigger(), false, 'busy');
            await waitFor(() => log.errors.length, 'error');
            assert.match(log.errors[0], expected);
        }
    });

    it('reads a file only when triggered and limits an interval of 0', async () => {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'smartmeter-')), 'data.sml');
        cleanup.push(() => fs.rmSync(path.dirname(file), { recursive: true }));
        fs.writeFileSync(file, t.SML);

        const triggered = start({ transport: 'LocalFileTransport' }, { filepath: file });
        await sleep(30);
        assert.strictEqual(triggered.log.data.length, 0);
        triggered.reader.trigger();
        await waitFor(() => triggered.log.data.length, 'data');

        const continuous = start({ transport: 'LocalFileTransport', requestInterval: 0 }, { filepath: file });
        await sleep(300);
        assert.strictEqual(continuous.log.data.length, 1);
        await waitFor(() => continuous.log.data.length === 2, 'second read');
    });

    it('reports a missing file', async () => {
        const { log } = start({ transport: 'LocalFileTransport', requestInterval: 60 }, { filepath: '/does/not/exist' });
        await waitFor(() => log.errors.length, 'error');
        assert.match(log.errors[0], /ENOENT/);
    });

    it('is silent after closing', async () => {
        const port = await serve(() => {});
        const { reader, log } = start({ requestInterval: 1 }, { httphost: '127.0.0.1', httpport: port });
        await sleep(20);
        await close(reader);
        await sleep(30);
        assert.deepStrictEqual(log.errors, []);
    });
});
