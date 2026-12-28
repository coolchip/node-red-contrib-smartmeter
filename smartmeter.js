module.exports = function (RED) {
    'use strict';
    const { buildOptions } = require('./lib/options');
    const { decode, toBuffer } = require('./lib/decode');
    const { simplify } = require('./lib/simplify');
    const PollReader = require('./lib/poll-reader');
    const StreamReader = require('./lib/stream-reader');

    const STATUS = {
        idle: { fill: 'grey', shape: 'ring' },
        connecting: { fill: 'yellow', shape: 'ring' },
        ok: { fill: 'green', shape: 'dot' },
        error: { fill: 'red', shape: 'ring' }
    };
    const POLL_TRANSPORTS = ['HttpRequestTransport', 'LocalFileTransport'];

    function SmartmeterNode(config) {
        RED.nodes.createNode(this, config);
        const node = this;
        const format = config.outputFormat === 'simple' ? simplify : (result) => result;
        let currentStatus = null;

        function setStatus(name) {
            // Some meters send data every second, only report changes
            if (name !== currentStatus) {
                currentStatus = name;
                node.status(Object.assign({ text: RED._(`smartmeter.status.${name}`) }, STATUS[name]));
            }
        }

        function logger(message) {
            node.log(message instanceof Error ? message.message : String(message));
        }

        // Decodes telegrams which are received by other nodes
        if (config.transport === 'MessageTransport') {
            const options = buildOptions(config, null, logger);
            setStatus('idle');
            node.on('input', function (msg, send, done) {
                let outcome;
                try {
                    outcome = decode(toBuffer(msg.payload, config.protocol), options, { all: true });
                } catch (err) {
                    outcome = { results: [], errors: [err] };
                }
                outcome.results.forEach((result) => {
                    const output = RED.util.cloneMessage(msg);
                    output.payload = format(result);
                    send(output);
                });
                setStatus(outcome.results.length > 0 ? 'ok' : 'error');
                if (outcome.errors.length > 0) {
                    done(new Error(outcome.errors.map((err) => err.message).join('; ')));
                } else {
                    done();
                }
            });
            return;
        }

        const datasource = RED.nodes.getNode(config.datasource);
        if (!datasource) {
            return;
        }

        const handlers = {
            onData: (obisResult) => {
                setStatus('ok');
                node.send({ payload: format(obisResult) });
            },
            onError: (err, repeated) => {
                setStatus('error');
                if (!repeated) {
                    // The message object is required to trigger catch nodes
                    node.error(`smartmeter-obis error: ${err.message.replace(/^Error: /, '')}`, {});
                }
            },
            onStatus: setStatus
        };

        let options;
        try {
            options = buildOptions(config, datasource, logger);
        } catch (err) {
            handlers.onError(err);
            return;
        }

        const Reader = POLL_TRANSPORTS.includes(config.transport) ? PollReader : StreamReader;
        const reader = new Reader(options, handlers);

        node.on('input', function (msg, send, done) {
            if (!reader.trigger()) {
                node.warn(RED._('smartmeter.error.busy'));
            }
            done();
        });
        node.on('close', function (done) {
            reader.close(done);
        });

        reader.start();
    }
    RED.nodes.registerType('smartmeter', SmartmeterNode);
};
