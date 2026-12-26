'use strict';

async function waitFor(condition, what, timeout = 5000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        const value = condition();
        if (value) {
            return value;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Timeout while waiting for ${what}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Handlers for a reader which record everything */
function recorder() {
    const log = { data: [], errors: [], repeated: 0, status: [] };
    log.handlers = {
        onData: (result) => log.data.push(result),
        onError: (err, repeated) => {
            log.errors.push(err.message);
            log.repeated += repeated ? 1 : 0;
        },
        onStatus: (status) => log.status.push(status)
    };
    return log;
}

const close = (reader) => new Promise((resolve) => reader.close(resolve));

module.exports = { waitFor, sleep, recorder, close };
