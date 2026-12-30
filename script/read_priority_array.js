'use strict';
require('./_alias.js');

const fs = require('fs');
const path = require('path');

const bacnet = require('@root/ext/node-bacstack/dist/index.js')
const baEnum = bacnet.enum;

const { print } = require('@root/common/core/util.js')
const { getErrMsg } = require('@root/common/func.js')

const outputFolder = 'output'

// ---------------------------------- expose ----------------------------------
// devices.json is the discover_device output: { network, payload: [devices] } or an array of devices
const devicesData = JSON.parse(fs.readFileSync(path.join(outputFolder, 'devices.json'), 'utf8'));
const devices = Array.isArray(devicesData) ? devicesData : devicesData.payload;
const points = JSON.parse(fs.readFileSync(path.join(outputFolder, 'points_1.json'), 'utf8'));

// ---------------------------------- constants ----------------------------------
const PRIORITY_SLOTS = 16
// object types that support the priority array property
const commandableObjectTypes = [
    baEnum.ObjectType.ANALOG_OUTPUT,
    baEnum.ObjectType.ANALOG_VALUE,
    baEnum.ObjectType.BINARY_OUTPUT,
    baEnum.ObjectType.BINARY_VALUE,
    baEnum.ObjectType.MULTI_STATE_OUTPUT,
    baEnum.ObjectType.MULTI_STATE_VALUE,
]
const config = {
    apduTimeout: 3000,
    interface: '0.0.0.0',
    port: 47809,
    broadcastAddress: '192.168.1.46:47808',
}
const client = new bacnet.Client({
    apduTimeout: config.apduTimeout,
    interface: config.interface,
    port: config.port,
    broadcastAddress: config.broadcastAddress
});

// ---------------------------------- main function ----------------------------------
async function main() {
    const start = performance.now();
    // { "<deviceName>.<pointName>": { "<priority>": value, "rdef": value } }
    const results = {};

    try {
        const deviceMap = {};
        devices.forEach(d => { deviceMap[d.deviceName] = d; });

        const targets = points.filter(p => commandableObjectTypes.includes(p.bacType));
        print(`reading priority array of ${targets.length} point(s)`);

        for (let i = 0; i < targets.length; i++) {
            const p = targets[i];
            const device = deviceMap[p.deviceName];
            const key = `${p.deviceName}.${p.pointName}`;

            if (!device) {
                results[key] = { err: 'device not found' };
                continue;
            }

            const objectId = { type: p.bacType, instance: p.bacInstance };
            try {
                const slots = await readPriorityArray(device, objectId);
                results[key] = Object.fromEntries(slots.map(s => [s.priority, s.value]));

                // keep the priority array if only the relinquish default fails
                try {
                    results[key].rdef = await readRelinquishDefault(device, objectId);
                } catch (err) {
                    results[key].err = `relinquishDefault: ${getErrMsg(err)}`;
                }
            } catch (err) {
                results[key] = { err: getErrMsg(err) };
            }
            print(`progress: ${Math.round(((i + 1) / targets.length) * 100)} %`);
        }

        writeOutput(results);
    } catch (err) {
        print(`error: ${getErrMsg(err)}`);
    }

    const end = performance.now();
    print(`completed in ${calExeTime(start, end)}`);

    client.close();
}

// ---------------------------------- functions ----------------------------------
/**
 * Builds the address used by the bacnet client.
 * @param {object} device
 * @returns {string|object}
 */
function getAddressSet(device) {
    if (device.macAddress != null && device.network != null) {
        return { ip: device.ipAddress, adr: device.macAddress, net: device.network };
    }
    return device.ipAddress;
}

/**
 * Reads one property (optionally one array index) from a device.
 * @returns {Promise<object>}
 */
function readProp(device, objectId, propertyId, arrayIndex) {
    return new Promise((resolve, reject) => {
        const options = { maxApdu: device.maxApdu };
        if (arrayIndex != null) options.arrayIndex = arrayIndex;

        client.readProperty(getAddressSet(device), objectId, propertyId, options, (err, value) => {
            if (err) reject(err);
            else resolve(value);
        });
    });
}


/**
 * Reads the priority array (slots 1-16) of a point.
 * Tries to read the whole array in one request, falls back to reading slot by slot.
 * Slots without a command (NULL) are omitted.
 * @param {object} device
 * @param {{type: number, instance: number}} objectId
 * @returns {Promise<Array<{priority: number, value: any}>>}
 */
async function readPriorityArray(device, objectId) {
    const propertyId = baEnum.PropertyIdentifier.PRIORITY_ARRAY;
    let slots = null;

    try {
        const res = await readProp(device, objectId, propertyId);
        if (Array.isArray(res?.values) && res.values.length === PRIORITY_SLOTS)
            slots = res.values;
    } catch (_) {
        // fallback to single slot read
    }

    if (!slots) {
        slots = [];
        for (let i = 1; i <= PRIORITY_SLOTS; i++) {
            const res = await readProp(device, objectId, propertyId, i);
            slots.push(res.values[0]);
        }
    }

    return slots
        .map((slot, idx) => ({ priority: idx + 1, value: parseSlot(slot) }))
        .filter(s => s.value !== null);
}

/**
 * Reads the relinquish default, the value used when no priority is commanded.
 * @param {object} device
 * @param {{type: number, instance: number}} objectId
 * @returns {Promise<any>}
 */
async function readRelinquishDefault(device, objectId) {
    const res = await readProp(device, objectId, baEnum.PropertyIdentifier.RELINQUISH_DEFAULT);
    return parseSlot(res.values[0]);
}

/**
 * Extracts the value of a priority slot. A slot may be a NULL, a plain value or a value wrapped in a list.
 * @param {object} slot
 * @returns {any}
 */
function parseSlot(slot) {
    if (slot == null || slot.type === baEnum.ApplicationTags.NULL) return null;
    if (Array.isArray(slot.value)) {
        const inner = slot.value[0];
        if (inner == null || inner.type === baEnum.ApplicationTags.NULL) return null;
        return inner.value;
    }
    return slot.value ?? null;
}

function writeOutput(data) {
    if (!fs.existsSync(outputFolder))
        fs.mkdirSync(outputFolder);

    const output = path.resolve(outputFolder, 'priority_array.json');
    fs.writeFileSync(output, JSON.stringify(data, null, 2));
    console.log(`JSON data successfully saved to file: ${output}`);
}

function calExeTime(startTime, endTime) {
    const totalSeconds = (endTime - startTime) / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = (totalSeconds % 60).toFixed(3);
    return `${minutes}m ${seconds}s`;
}

// ---------------------------------- main ----------------------------------
main();

