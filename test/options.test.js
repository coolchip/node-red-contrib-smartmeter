'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert');
const { buildOptions, buildHttpUrl } = require('../lib/options');

describe('buildHttpUrl', () => {
    const cases = [
        ['192.168.1.10', 80, 'http://192.168.1.10/'],
        ['192.168.1.10', '8080', 'http://192.168.1.10:8080/'],
        ['http://meter', 8080, 'http://meter:8080/'],
        ['http://meter:81/data.json?a=1', 80, 'http://meter:81/data.json?a=1'],
        ['meter/data.json', 8080, 'http://meter:8080/data.json'],
        ['https://meter', 443, 'https://meter/'],
        [undefined, undefined, 'http://localhost/']
    ];
    for (const [host, port, expected] of cases) {
        it(`${host} + ${port} -> ${expected}`, () => assert.strictEqual(buildHttpUrl(host, port), expected));
    }
});

describe('buildOptions', () => {
    it('converts the strings of the editor to numbers', () => {
        const options = buildOptions({
            transport: 'SerialResponseTransport', requestInterval: '0', messageTimeout: '1.5',
            d0WakeupCharacters: '40', d0BaudrateChangeoverOverwrite: '9600'
        }, { tcpport: '502' });
        assert.strictEqual(options.requestInterval, 0);
        assert.strictEqual(options.transportSerialMessageTimeout, 1500);
        assert.strictEqual(options.transportTcpMessageTimeout, 1500);
        assert.strictEqual(options.transportHttpRequestTimeout, 1500);
        assert.strictEqual(options.protocolD0WakeupCharacters, 40);
        assert.strictEqual(options.protocolD0BaudrateChangeoverOverwrite, 9600);
        assert.strictEqual(options.transportTcpPort, 502);
    });

    it('uses the defaults for flows of older versions', () => {
        const options = buildOptions({ transport: 'SerialResponseTransport', requestInterval: '' }, {});
        assert.strictEqual(options.requestInterval, 0);
        assert.strictEqual(options.transportSerialMessageTimeout, 120000);
        assert.strictEqual(options.transportHttpRequestTimeout, 2000);
    });

    it('keeps a negative interval', () => {
        assert.strictEqual(buildOptions({ requestInterval: '-1' }, {}).requestInterval, -1);
    });
});
