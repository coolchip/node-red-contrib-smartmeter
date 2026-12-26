'use strict';

// Reads a telegram with the native serial port binding from a virtual serial
// port. Needs socat. Usage: node serial-pty.js <path of the installed module>
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { waitFor, sleep, recorder, close } = require('../helpers/util');
const { SML } = require('../helpers/telegrams');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const StreamReader = require(path.join(root, 'lib', 'stream-reader'));
const { buildOptions } = require(path.join(root, 'lib', 'options'));

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartmeter-'));
    const meter = path.join(dir, 'meter');
    const reading = path.join(dir, 'reading');
    const socat = spawn('socat', [`pty,raw,echo=0,link=${meter}`, `pty,raw,echo=0,link=${reading}`], { stdio: 'inherit' });
    try {
        await waitFor(() => fs.existsSync(meter) && fs.existsSync(reading), 'virtual serial port');
        const log = recorder();
        const reader = new StreamReader(buildOptions({
            protocol: 'SmlProtocol', transport: 'SerialResponseTransport', requestInterval: 0
        }, { serialport: reading, serialbaud: 9600, databits: 8, stopbits: 1, parity: 'none' }, console.log), log.handlers);
        reader.start();
        await sleep(500);
        for (let i = 1; i <= 3; i++) {
            fs.writeFileSync(meter, SML);
            await waitFor(() => log.data.length === i || log.errors.length, 'telegram');
            if (log.errors.length) {
                throw new Error(log.errors.join());
            }
        }
        await close(reader);
        console.log(`OK: ${process.platform}-${process.arch}, node ${process.version}, `
            + `${log.data[2]['1-0:1.8.1*255'].valueToString()}`);
    } finally {
        socat.kill();
        fs.rmSync(dir, { recursive: true });
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
