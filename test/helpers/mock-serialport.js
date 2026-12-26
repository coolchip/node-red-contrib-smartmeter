'use strict';

// Replaces the serial port for all modules, has to be loaded before them
const serialport = require('serialport');

const { SerialPortMock } = serialport;
require.cache[require.resolve('serialport')].exports = Object.assign({}, serialport, { SerialPort: SerialPortMock });

const ports = [];
const { open } = SerialPortMock.binding;
SerialPortMock.binding.open = async function (options) {
    const port = await open.call(this, options);
    ports.push(port);
    return port;
};

module.exports = {
    binding: SerialPortMock.binding,
    ports,
    reset() {
        SerialPortMock.binding.reset();
        ports.length = 0;
    }
};
