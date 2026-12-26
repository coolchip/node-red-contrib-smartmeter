#!/bin/sh
# Runs in a container, the repository is mounted to /src
set -e
if command -v apk > /dev/null; then
    apk add --no-cache socat > /dev/null
else
    apt-get update > /dev/null && apt-get install -y socat > /dev/null
fi
mkdir /app && cd /app
npm init -y > /dev/null
npm install --omit=dev --engine-strict --no-audit --no-fund /src/node-red-contrib-smartmeter-*.tgz
cp -r /src/test /app/test
node test/integration/serial-pty.js node_modules/node-red-contrib-smartmeter
