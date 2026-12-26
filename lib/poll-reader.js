'use strict';

const fs = require('fs');
const { decode } = require('./decode');

// An interval of 0 means "as fast as possible". Files and http servers are
// always ready, so this would block Node-RED without a lower limit.
const MIN_INTERVAL = 1000;

async function readHttp(options, signal) {
    const url = new URL(options.transportHttpRequestUrl);
    const headers = {};
    if (url.username || url.password) {
        // fetch rejects urls containing credentials
        const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
        headers.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
        url.username = '';
        url.password = '';
    }
    const response = await fetch(url, { headers, signal });
    if (!response.ok) {
        // Discard the body to release the connection
        await response.arrayBuffer();
        throw new Error(`HTTP request failed: ${response.status} ${response.statusText}`.trim());
    }
    return Buffer.from(await response.arrayBuffer());
}

function describe(err, options, timedOut) {
    if (options.transport !== 'HttpRequestTransport') {
        return err;
    }
    if (timedOut) {
        return new Error(`HTTP request timed out after ${options.transportHttpRequestTimeout} ms`);
    }
    // fetch hides the reason ("fetch failed") in the cause
    return err.cause ? new Error(`HTTP request failed: ${err.cause.message || err.cause.code}`) : err;
}

/**
 * Reads complete telegrams from a http server or a file.
 */
class PollReader {
    constructor(options, handlers) {
        this.options = options;
        this.handlers = handlers;
        this.timer = null;
        this.abort = null;
        this.closed = false;
    }

    start() {
        if (this.options.requestInterval >= 0) {
            this.read();
        } else {
            this.handlers.onStatus('idle');
        }
    }

    /** Reads immediately. Returns false if a request is still running. */
    trigger() {
        if (this.closed || this.abort) {
            return false;
        }
        clearTimeout(this.timer);
        this.read();
        return true;
    }

    async read() {
        const abort = new AbortController();
        this.abort = abort;
        let timedOut = false;
        const timeout = setTimeout(() => {
            timedOut = true;
            abort.abort();
        }, this.options.transportHttpRequestTimeout);

        let outcome;
        try {
            const data = this.options.transport === 'HttpRequestTransport'
                ? await readHttp(this.options, abort.signal)
                : await fs.promises.readFile(this.options.transportLocalFilePath);
            outcome = decode(data, this.options);
        } catch (err) {
            outcome = { results: [], errors: [describe(err, this.options, timedOut)] };
        }
        clearTimeout(timeout);
        this.abort = null;
        if (this.closed) {
            return;
        }

        if (this.options.requestInterval >= 0) {
            this.timer = setTimeout(() => this.read(), Math.max(this.options.requestInterval * 1000, MIN_INTERVAL));
        }
        outcome.errors.forEach((err) => this.handlers.onError(err));
        outcome.results.forEach((result) => this.handlers.onData(result));
    }

    close(done) {
        this.closed = true;
        clearTimeout(this.timer);
        if (this.abort) {
            this.abort.abort();
        }
        done();
    }
}

module.exports = PollReader;
