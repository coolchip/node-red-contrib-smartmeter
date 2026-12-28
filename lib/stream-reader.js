'use strict';

const smartmeterObis = require('smartmeter-obis');
const { addStatus } = require('./sml-status');

const RETRY_DELAY = 10000;

/**
 * Reads from a serial port or a tcp socket using the transports of
 * smartmeter-obis.
 *
 * The transports ignore failures when opening a port, stop silently when a tcp
 * connection ends and let exceptions of the parsers through, which would
 * terminate Node-RED. That's why the created transport is instrumented here:
 * every failed connection is reported and opened again.
 */
class StreamReader {
    constructor(options, handlers) {
        this.options = options;
        this.handlers = handlers;
        this.retryDelay = options.retryDelay || RETRY_DELAY;
        this.run = null;
        this.retryTimer = null;
        this.lastFailure = null;
        this.closed = false;
    }

    start() {
        if (this.options.requestInterval >= 0) {
            this.connect();
        } else {
            this.handlers.onStatus('idle');
        }
    }

    /** Requests data immediately. Returns false if a request is still running. */
    trigger() {
        if (this.closed) {
            return false;
        }
        if (!this.run) {
            clearTimeout(this.retryTimer);
            this.lastFailure = null;
            this.connect();
            return true;
        }
        if (this.options.requestInterval < 0) {
            return false;
        }
        const { transport } = this.run;
        if (!transport.protocol.isProcessComplete()) {
            return false;
        }
        if (transport.requestTimer) {
            // Skip the rest of the request interval
            clearTimeout(transport.requestTimer);
            transport.requestTimer = null;
            if (transport.serialComm || transport.socket) {
                transport.protocol.initState();
            } else {
                transport.init();
            }
            transport.process();
        }
        return true;
    }

    connect() {
        this.handlers.onStatus('connecting');
        const run = { transport: null, opening: false, afterOpen: null, delivered: false };
        this.run = run;
        try {
            // smartmeter-obis modifies the options
            run.transport = smartmeterObis.init(Object.assign({}, this.options), (err, result) => {
                if (this.run !== run) {
                    return;
                }
                run.delivered = true;
                if (err) {
                    this.handlers.onError(err);
                } else {
                    this.lastFailure = null;
                    this.handlers.onData(result);
                }
            });
            this.instrument(run);
            run.transport.process();
        } catch (err) {
            this.fail(run, err);
        }
    }

    instrument(run) {
        const { transport } = run;
        const { protocol } = transport;

        const guard = (name, fallback) => {
            const original = protocol[name];
            protocol[name] = function (...args) {
                try {
                    return original.apply(this, args);
                } catch (err) {
                    protocol.callUserCallback(new Error(`Error while processing data: ${err.message}`), null);
                    return fallback;
                }
            };
        };
        addStatus(protocol, this.options);
        guard('checkMessage', false);
        guard('handleMessage', null);

        const init = transport.init;
        transport.init = (...args) => {
            init.apply(transport, args);
            this.observe(run);
        };
        this.observe(run);

        const stop = transport.stop;
        transport.stop = (callback) => {
            const connection = transport.serialComm || transport.socket;
            stop.call(transport, () => {
                if (connection) {
                    // All listeners are removed now, late errors would be thrown
                    connection.on('error', () => {});
                }
                if (callback) {
                    callback();
                } else {
                    // The transport decided on its own to stop
                    this.finished(run);
                }
            });
        };
    }

    /** Watches the connection, the transport creates a new one after errors */
    observe(run) {
        const { transport } = run;
        const port = transport.serialComm;
        const connection = port || transport.socket;
        if (!connection || connection === run.connection) {
            return;
        }
        run.connection = connection;

        if (!port) {
            connection.on('error', (err) => this.fail(run, err));
            return;
        }

        port.on('close', (err) => {
            if (err && err.disconnected) {
                this.fail(run, err);
            }
        });
        const open = port.open;
        port.open = (callback) => {
            run.opening = true;
            open.call(port, (err) => {
                run.opening = false;
                if (run.afterOpen) {
                    run.afterOpen();
                } else if (err && !port.isOpen) {
                    this.fail(run, err);
                } else if (callback) {
                    callback(err);
                }
            });
        };
    }

    finished(run) {
        if (this.run !== run) {
            return;
        }
        if (this.options.requestInterval >= 0) {
            this.fail(run, new Error('Connection closed'));
            return;
        }
        this.run = null;
        if (!run.delivered) {
            this.handlers.onError(new Error('Connection closed without receiving data'));
        }
    }

    fail(run, err) {
        if (this.run !== run) {
            return;
        }
        this.run = null;
        this.stopRun(run, () => {});

        const { requestInterval } = this.options;
        if (requestInterval >= 0) {
            this.retryTimer = setTimeout(() => this.connect(), Math.max(requestInterval * 1000, this.retryDelay));
        }
        // Don't flood the log while the device is unavailable
        const repeated = this.lastFailure === err.message;
        this.lastFailure = err.message;
        this.handlers.onError(err, repeated);
    }

    stopRun(run, done) {
        if (!run.transport) {
            done();
        } else if (run.opening) {
            // Closing isn't possible until the port is open
            run.afterOpen = () => run.transport.stop(done);
        } else {
            run.transport.stop(done);
        }
    }

    close(done) {
        this.closed = true;
        clearTimeout(this.retryTimer);
        const run = this.run;
        this.run = null;
        if (run) {
            this.stopRun(run, done);
        } else {
            done();
        }
    }
}

module.exports = StreamReader;
