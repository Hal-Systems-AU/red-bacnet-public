'use strict';
require('./_alias.js');

const EventEmitter = require('events');

const bacnet = require('@root/ext/node-bacstack/dist/index.js')
const baEnum = bacnet.enum;

const { BaseJob } = require('@root/common/job/core.js')
const { bacnetDeviceSchema, bacnetPointSchema } = require('@root/common/schema.js')
const { EVENT_OUTPUT, EVENT_UPDATE_STATUS, EVENT_ERROR } = require('@root/common/core/constant.js')
const { EG_BACNET_DEVICES, EG_BACNET_POINTS } = require('@root/common/example')
const { errMsg, getErrMsg } = require('@root/common/func.js')
const { concurrentTasksWithNetworkAwareness, applyInvokeId } = require('@root/common/core/concurrent.js')
const {
    ERR_GENERIC, ERR_SCHEMA_VALIDATION, ERR_INVALID_DATA_TYPE, ERR_DUPLICATED_DEVICE_NAME,
    ERR_DUPLICATED_POINT_ID, ERR_POINT_NOT_ATTACHED_TO_DEVICE
} = require('@root/common/core/constant.js')

// ---------------------------------- constants ----------------------------------
const PRIORITY_SLOTS = 16
// object types that can have a priority array, other types are ignored
const COMMANDABLE_OBJECT_TYPES = [
    baEnum.ObjectType.ANALOG_OUTPUT,
    baEnum.ObjectType.ANALOG_VALUE,
    baEnum.ObjectType.BINARY_OUTPUT,
    baEnum.ObjectType.BINARY_VALUE,
    baEnum.ObjectType.MULTI_STATE_OUTPUT,
    baEnum.ObjectType.MULTI_STATE_VALUE,
];
const POINT_ID_SEPARATOR = '.';
// error message of a request the device did not answer in time
const TIMEOUT_MESSAGE = 'ERR_TIMEOUT';
const SKIPPED_MESSAGE = 'skipped: device timed out';

// ---------------------------------- helpers ----------------------------------
const getPointId = (point) => `${point.deviceName}${POINT_ID_SEPARATOR}${point.pointName}`;

const isTimeout = (err) => getErrMsg(err) === TIMEOUT_MESSAGE;

const getAddressSet = (device) => {
    return device.macAddress != null && device.network != null
        ? { ip: device.ipAddress, adr: device.macAddress, net: device.network }
        : device.ipAddress;
};

/**
 * Reads a property of an object, or a single array element of it if arrayIndex is given.
 * @returns {Promise<object[]>}
 */
const readValues = async (client, device, objectId, propertyId, getNextInvokeId, arrayIndex) => {
    const res = await new Promise((resolve, reject) => {
        /** @type {{invokeId?: number, arrayIndex?: number}} */
        const options = {};
        if (arrayIndex != null) options.arrayIndex = arrayIndex;
        // use the shared invoke id generator so concurrent device reads don't collide
        const releaseInvokeId = applyInvokeId(options, getNextInvokeId);

        client.readProperty(
            getAddressSet(device),
            objectId,
            propertyId,
            options,
            (err, value) => {
                releaseInvokeId();
                if (err) reject(err);
                else resolve(value);
            }
        );
    });
    return res?.values ?? [];
};

/**
 * Extracts the value of a priority slot. A slot may be a NULL, a plain value or a value wrapped in a list.
 * @param {object} slot
 * @returns {*} null if the slot has no command
 */
const parseSlot = (slot) => {
    const inner = Array.isArray(slot?.value) ? slot.value[0] : slot;
    if (inner == null || inner.type === baEnum.ApplicationTags.NULL) return null;
    return inner.value ?? null;
};

/**
 * Reads the priority array of a point. Tries to read the whole array in one request,
 * falls back to reading slot by slot. Slots without a command are omitted.
 * @returns {Promise<object>} eg: { "10": 62.9, "16": 65.5 }
 */
const readPriorityArray = async (client, device, objectId, getNextInvokeId) => {
    const propertyId = baEnum.PropertyIdentifier.PRIORITY_ARRAY;
    let slots = null;
    try {
        const values = await readValues(client, device, objectId, propertyId, getNextInvokeId);
        if (values.length === PRIORITY_SLOTS) slots = values;
    } catch (err) {
        // a device that didn't answer would only time out again
        if (isTimeout(err)) throw err;
        // otherwise fall back to single slot reads
    }

    if (!slots) {
        slots = [];
        for (let index = 1; index <= PRIORITY_SLOTS; index++) {
            const [slot] = await readValues(client, device, objectId, propertyId, getNextInvokeId, index);
            slots.push(slot);
        }
    }

    const result = {};
    slots.forEach((slot, i) => {
        const value = parseSlot(slot);
        if (value !== null) result[i + 1] = value;
    });
    return result;
};

/**
 * Reads the relinquish default, the value used when no priority is commanded.
 * @returns {Promise<*>}
 */
const readRelinquishDefault = async (client, device, objectId, getNextInvokeId) => {
    const [first] = await readValues(
        client, device, objectId, baEnum.PropertyIdentifier.RELINQUISH_DEFAULT, getNextInvokeId
    );
    return parseSlot(first);
};

// ---------------------------------- export ----------------------------------
module.exports = {
    ReadPriorityArrayJob: class ReadPriorityArrayJob extends BaseJob {
        results = {};

        constructor(
            client, eventEmitter, msg, maxConcurrentDeviceRead = 1, concurrentTaskDelay = 50,
            name = 'read priority array'
        ) {
            super();
            this.client = client
            this.eventEmitter = eventEmitter
            this.msg = msg
            this.devices = msg?.devices
            this.points = msg?.points
            this.maxConcurrentDeviceRead = maxConcurrentDeviceRead
            this.concurrentTaskDelay = concurrentTaskDelay
            this.name = name
        }

        async execute() {
            this.#updateProgress(0);
            try {
                if (!this.#validateData()) return;

                this.#updateProgress(10);
                await this.#readPriorityArrays();
                this.#exportPriorityArrays();
            } catch (err) {
                this.eventEmitter.emit(EVENT_ERROR, errMsg(this.name, ERR_GENERIC, getErrMsg(err)));
            } finally {
                this.#updateProgress(100);
            }
        }

        #emitError(errName, errDesc) {
            this.eventEmitter.emit(EVENT_ERROR, errMsg(this.name, errName, errDesc));
        }

        #validateData() {
            if (!Array.isArray(this.devices)) {
                this.#emitError(
                    ERR_INVALID_DATA_TYPE,
                    { devices: this?.devices, expected: 'array', example: EG_BACNET_DEVICES }
                );
                return false
            }

            if (!Array.isArray(this.points)) {
                this.#emitError(
                    ERR_INVALID_DATA_TYPE,
                    { points: this?.points, expected: 'array', example: EG_BACNET_POINTS }
                );
                return false
            }

            // validate devices
            const deviceSchemaErrList = [];
            const deviceNames = new Set();
            const dupDeviceNames = [];
            this.devices.forEach(d => {
                const { error } = bacnetDeviceSchema.validate(d, { stripUnknown: true });
                if (error) {
                    deviceSchemaErrList.push(error);
                    return
                }
                if (deviceNames.has(d.deviceName)) dupDeviceNames.push(d.deviceName);
                deviceNames.add(d.deviceName);
            });

            if (deviceSchemaErrList.length > 0) {
                this.#emitError(`${ERR_SCHEMA_VALIDATION} (devices)`, deviceSchemaErrList);
                return false
            }

            if (dupDeviceNames.length > 0) {
                this.#emitError(ERR_DUPLICATED_DEVICE_NAME, dupDeviceNames);
                return false
            }

            // validate points
            const pointSchemaErrList = [];
            const pointIds = new Set();
            const dupPointIds = [];
            this.points.forEach(p => {
                const { error } = bacnetPointSchema.validate(p, { stripUnknown: true });
                if (error) {
                    pointSchemaErrList.push(error);
                    return
                }
                // the point id is the output key, so it must be unique
                const id = getPointId(p);
                if (pointIds.has(id)) dupPointIds.push(id);
                pointIds.add(id);
            });

            if (pointSchemaErrList.length > 0) {
                this.#emitError(`${ERR_SCHEMA_VALIDATION} (points)`, pointSchemaErrList);
                return false
            }

            if (dupPointIds.length > 0) {
                this.#emitError(ERR_DUPLICATED_POINT_ID, dupPointIds);
                return false
            }

            // ensure point is attached to device
            const orphanPoints = this.points.filter(p => !this.devices.find(d => d.deviceName === p.deviceName));
            if (orphanPoints.length > 0) {
                this.#emitError(ERR_POINT_NOT_ATTACHED_TO_DEVICE, orphanPoints);
                return false
            }

            return true
        }

        async #readPriorityArrays() {
            const targets = this.points.filter(p => COMMANDABLE_OBJECT_TYPES.includes(p.bacType));
            const deviceTargets = this.devices
                .map(d => ({ device: d, points: targets.filter(p => p.deviceName === d.deviceName) }))
                .filter(i => i.points.length > 0);

            const readEvent = new EventEmitter();
            const size = deviceTargets.length;
            let count = 0;
            const results = {};

            readEvent.on(EVENT_OUTPUT, () => {
                count++;
                this.#updateProgress(Math.round((85 / size) * count + 10));
            });

            readEvent.on(EVENT_ERROR, (data) => {
                this.eventEmitter.emit(EVENT_ERROR, data)
            });

            const tasks = deviceTargets.map(({ device, points }) => ({
                id: device.deviceName,
                device: device,
                task: async (getNextInvokeId) => {
                    // stop reading this device after its first timeout, so it can't hold up the queue
                    let timedOut = false;
                    let skipped = 0;
                    for (const point of points) {
                        const id = getPointId(point);
                        const objectId = { type: point.bacType, instance: point.bacInstance };
                        if (timedOut) {
                            results[id] = { err: SKIPPED_MESSAGE };
                            skipped++;
                            continue;
                        }
                        try {
                            results[id] = await readPriorityArray(this.client, device, objectId, getNextInvokeId);
                        } catch (err) {
                            // keep going so one failing point doesn't lose the rest
                            this.#emitError(ERR_GENERIC, `${id}: ${getErrMsg(err)}`);
                            results[id] = { err: getErrMsg(err) };
                            timedOut = isTimeout(err);
                            continue;
                        }

                        // keep the priority array if only the relinquish default fails
                        try {
                            results[id].rdef = await readRelinquishDefault(
                                this.client, device, objectId, getNextInvokeId
                            );
                        } catch (err) {
                            const message = `relinquishDefault: ${getErrMsg(err)}`;
                            this.#emitError(ERR_GENERIC, `${id}: ${message}`);
                            results[id].err = message;
                            timedOut = isTimeout(err);
                        }
                    }

                    // one error for all skipped points, to not flood the debug pane
                    if (skipped > 0)
                        this.#emitError(ERR_GENERIC, `${device.deviceName}: ${skipped} point(s) ${SKIPPED_MESSAGE}`);
                }
            }));

            await concurrentTasksWithNetworkAwareness(
                readEvent, tasks, this.maxConcurrentDeviceRead, this.concurrentTaskDelay
            );

            // keep the input point order
            targets.forEach(p => {
                const id = getPointId(p);
                if (id in results) this.results[id] = results[id];
            });
        }

        #updateProgress(progress) {
            this.eventEmitter.emit(EVENT_UPDATE_STATUS, progress);
        }

        #exportPriorityArrays() {
            this.msg.payload = this.results;
            this.eventEmitter.emit(EVENT_OUTPUT, this.msg);
        }
    }
}
