'use strict';

const bacnet = require('@root/ext/node-bacstack/dist/index.js');
const EventEmitter = require('events');

const { describe, beforeAll, afterAll, expect, it, test } = require('@jest/globals');

const { EVENT_UPDATE_STATUS, EVENT_ERROR, EVENT_OUTPUT } = require('@root/common/core/constant.js');
const { ReadPriorityArrayJob } = require('@root/common/job/read_priority_array.js');
const { serverConfig } = require('@root/tests/_test_lib/data.js');
const {
    ERR_INVALID_DATA_TYPE, ERR_DUPLICATED_POINT_ID, ERR_POINT_NOT_ATTACHED_TO_DEVICE
} = require('@root/common/core/constant.js');

// ---------------------------------- constants ----------------------------------
const eventEmitter = new EventEmitter();
const config = {
    apduTimeout: 500,
    interface: '0.0.0.0',
    port: 47808,
    broadcastAddress: '127.0.0.255:47809',
}
const devices = [{
    "deviceName": serverConfig.deviceName,
    "deviceId": serverConfig.deviceId,
    "network": null,
    "ipAddress": "127.0.0.1:47809",
    "macAddress": null,
    "segmentation": serverConfig.segmentation,
    "maxApdu": serverConfig.maxApdu,
    "vendorId": serverConfig.vendorId,
}]

const point = (bacType, bacInstance, pointName) => ({
    "deviceName": serverConfig.deviceName,
    "pointName": pointName,
    "bacType": bacType,
    "bacInstance": bacInstance,
    "bacProp": 85,
    "valueType": 4,
})
const id = (pointName) => `${serverConfig.deviceName}.${pointName}`

// ---------------------------------- test ----------------------------------
describe(`${ReadPriorityArrayJob.name} tests`, () => {
    let client = null
    let progress = 0
    let result = null
    let errors = []

    const run = async (points, inputDevices = devices) => {
        progress = null
        result = null
        errors = []
        const job = new ReadPriorityArrayJob(client, eventEmitter, { devices: inputDevices, points }, 1, 5);
        await job.execute();
        // @ts-ignore
        return result?.payload
    }

    beforeAll(() => {
        client = new bacnet.Client(config);
        eventEmitter.on(EVENT_OUTPUT, (data) => { result = data });
        eventEmitter.on(EVENT_UPDATE_STATUS, (data) => { progress = data });
        eventEmitter.on(EVENT_ERROR, (err) => { errors.push(err) });
    });

    afterAll(() => {
        eventEmitter.removeAllListeners();
        if (client)
            client.close()
    });

    it.each([
        [undefined, []],  // devices is not an array
        [devices, 'hello'],  // points is not an array
    ])('invalid input type',async (inputDevices, points) => {
        const job = new ReadPriorityArrayJob(client, eventEmitter, { devices: inputDevices, points }, 1, 5);
        errors = []
        await job.execute();

        expect(errors[0][`[read priority array] ${ERR_INVALID_DATA_TYPE}`]).not.toBeUndefined();
    });

    test('duplicate point id', async () => {
        await run([point(1, 900, 'Same'), point(2, 900, 'Same')]);

        expect(errors[0][`[read priority array] ${ERR_DUPLICATED_POINT_ID}`]).toStrictEqual([id('Same')]);
    });

    test('point not attached to device', async () => {
        await run([{ ...point(1, 900, 'Orphan'), deviceName: 'Orphan Device' }]);

        expect(errors[0][`[read priority array] ${ERR_POINT_NOT_ATTACHED_TO_DEVICE}`]).not.toBeUndefined();
    });

    test('read priority arrays, whole array and slot by slot, in point order', async () => {
        const payload = await run([
            point(5, 900, 'Binary Value'),
            point(1, 900, 'Analog Output'),
            point(2, 900, 'No Commands'),
            point(0, 0, 'Analog Input'),  // not commandable, ignored
        ]);

        expect(progress).toBe(100);
        expect(errors).toStrictEqual([]);
        expect(payload).toStrictEqual({
            [id('Binary Value')]: { 8: 1, rdef: 0 },
            [id('Analog Output')]: { 10: 62.5, 16: 65.5, rdef: 20.5 },
            [id('No Commands')]: { rdef: 0 },
        });
        expect(Object.keys(payload)).toStrictEqual([id('Binary Value'), id('Analog Output'), id('No Commands')]);
    }, 10000);

    test('failed point does not stop the others', async () => {
        const payload = await run([point(1, 999, 'Missing'), point(1, 900, 'Analog Output')]);

        expect(errors).toHaveLength(1);
        expect(payload[id('Missing')].err).toEqual(expect.any(String));
        expect(payload[id('Analog Output')]).toStrictEqual({ 10: 62.5, 16: 65.5, rdef: 20.5 });
    }, 20000);

    // fake client: answers reads until the request number `timeoutAt`, which times out
    const runWithTimeout = async (timeoutAt) => {
        let requests = 0
        const slots = Array(16).fill({ value: null, type: bacnet.enum.ApplicationTags.NULL })
        const fakeClient = {
            readProperty: (address, objectId, propertyId, options, next) => {
                if (++requests === timeoutAt) return next(new Error('ERR_TIMEOUT'))
                next(null, { values: slots })
            }
        }
        const points = [point(1, 1, 'First'), point(1, 2, 'Second'), point(1, 3, 'Third')]
        const job = new ReadPriorityArrayJob(fakeClient, eventEmitter, { devices, points }, 1, 0);
        result = null
        errors = []
        await job.execute();
        // @ts-ignore
        return { requests, payload: result?.payload }
    }

    test('stops reading a device after its first timeout', async () => {
        const { requests, payload } = await runWithTimeout(1)

        expect(requests).toBe(1); // no slot by slot fallback, no further points
        expect(errors).toHaveLength(2); // the timeout and one summary of the skipped points
        expect(payload).toStrictEqual({
            [id('First')]: { err: 'ERR_TIMEOUT' },
            [id('Second')]: { err: 'skipped: device timed out' },
            [id('Third')]: { err: 'skipped: device timed out' },
        });
    });

    test('stops reading a device after a relinquish default timeout', async () => {
        const { requests, payload } = await runWithTimeout(2)

        expect(requests).toBe(2);
        expect(payload[id('First')]).toStrictEqual({ err: 'relinquishDefault: ERR_TIMEOUT' });
        expect(payload[id('Second')]).toStrictEqual({ err: 'skipped: device timed out' });
    });

    test('missing relinquish default keeps the priority array', async () => {
        const payload = await run([point(1, 901, 'No Default')]);

        expect(errors).toHaveLength(1);
        expect(payload[id('No Default')]).toStrictEqual({
            err: expect.stringMatching(/^relinquishDefault: /)
        });
    }, 10000);
});
