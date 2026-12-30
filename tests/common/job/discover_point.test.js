'use strict';

const bacnet = require('@root/ext/node-bacstack/dist/index.js');
const EventEmitter = require('events');
const baEnum = bacnet.enum;

const fs = require('fs');
const path = require('path');

// @ts-expect-error
// eslint-disable-next-line
const { assert, print } = require('@tests/_test_lib/util.js');
const { describe, beforeAll, afterAll, expect, it, test } = require('@jest/globals');
const { compareObj } = require('@tests/_test_lib/util.js');

const { EVENT_UPDATE_STATUS, EVENT_ERROR, EVENT_OUTPUT } = require('@root/common/core/constant.js');
const { DiscoverPointJob } = require('@root/common/job/discover_point.js');
const { serverConfig } = require('@root/tests/_test_lib/data.js');
const { EG_BACNET_DEVICES } = require('@root/common/example');
const {
    ERR_SCHEMA_VALIDATION, ERR_INVALID_DATA_TYPE, ERR_IGNORE_DUPLICATED_DEVICE_NAME
} = require('@root/common/core/constant.js');

// ---------------------------------- constants ----------------------------------
const testLibPath = path.join(path.dirname(path.dirname(__dirname)), '_test_lib') // eslint-disable-line
const envPath = path.join(testLibPath, 'env.json')
const testSimple = JSON.parse(fs.readFileSync(envPath, 'utf8')).testSimple
const eventEmitter = new EventEmitter();
const config = {
    apduTimeout: 500,
    interface: '0.0.0.0',
    port: 47808,
    broadcastAddress: '127.0.0.255:47809',
}
const bacnetPointsPath = path.join(testLibPath, testSimple ? 'bacnet_points_simple.json' : 'bacnet_points_full.json')
const bacnetPoints = JSON.parse(fs.readFileSync(bacnetPointsPath, 'utf8'))
    .map(point => ({ ...point, description: `${point.pointName} description` }))
const binaryObjectTypes = [
    baEnum.ObjectType.BINARY_INPUT,
    baEnum.ObjectType.BINARY_OUTPUT,
    baEnum.ObjectType.BINARY_VALUE,
]

// ---------------------------------- test ----------------------------------
describe(`${DiscoverPointJob.name} tests`, () => {
    let client = null
    let progress = 0
    let result = null
    let device = null
    let error = null
    let resultAll = []
    let errorAll = []

    beforeAll(() => {
        client = new bacnet.Client({
            apduTimeout: config.apduTimeout,
            interface: config.interface,
            port: config.port,
            broadcastAddress: config.broadcastAddress,
        });
    });

    afterAll(() => {
        eventEmitter.removeAllListeners();
        if (client)
            client.close()
    });

    it.each([
        [true],
        [123],
        ['hello'],
        [null],
        [undefined],
        [{ 'hello': 'world' }],
    ])('invalid device format', async (devices) => {
        progress = null;
        error = null;

        const expected = {
            [`[discover point] ${ERR_INVALID_DATA_TYPE}`]: {
                devices: devices,
                expected: 'array',
                example: EG_BACNET_DEVICES
            }
        }

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            0, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();
        // console.log(error)
        expect(progress).toBe('completed');
        expect(error).toStrictEqual(expected);
        expect(result).toStrictEqual(null);
    }, 10000);

    it.each([
        [[{
            "deviceName": serverConfig.deviceName,
            "deviceId": serverConfig.deviceId,
            "network": -1, // invalid network
            "ipAddress": "127.0.0.1",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }]],
        [[{
            "deviceName": serverConfig.deviceName,
            "deviceId": serverConfig.deviceId,
            "network": 1,
            "ipAddress": "127.0.0.1889", // invalid ip address
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }]]
    ])('schema validation error', async (devices) => {
        error = null;

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            0, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();
        // console.log(error)
        expect(progress).toBe('completed');
        expect(error).not.toBeNull();
        // @ts-expect-error
        expect(error[`[discover point] ${ERR_SCHEMA_VALIDATION}`]).not.toBeUndefined();
        expect(result).toStrictEqual(null);
    }, 10000);

    test('duplicate device name', async () => {
        error = null
        errorAll = []
        device = null

        const devices = [{
            "deviceName": serverConfig.deviceName,
            "deviceId": serverConfig.deviceId,
            "network": 1,
            "ipAddress": "127.0.0.1:47809",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }, {
            "deviceName": serverConfig.deviceName,
            "deviceId": serverConfig.deviceId,
            "network": 1,
            "ipAddress": "127.0.0.1:47809",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }]

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            0, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();
        // console.log(errorAll)
        expect(progress).toBe('completed');
        expect(errorAll.length).toBeGreaterThan(0)
        expect(errorAll.find(obj => obj[`[discover point] ${ERR_IGNORE_DUPLICATED_DEVICE_NAME}`])).not.toBeUndefined();
        expect(device).toStrictEqual(devices[0]);
    }, 10000);

    test('discover not existant device', async () => {
        progress = null
        error = null
        device = null

        const devices = [{
            "deviceName": serverConfig.deviceName,
            "deviceId": serverConfig.deviceId,
            "network": 1,
            "ipAddress": "192.168.1.133",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }]

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            0, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();

        // console.log(error)
        expect(progress).toBe('completed');
        expect(error).not.toBeNull();
        // @ts-expect-error
        expect(error[`[discover point] Error reading ${devices[0].deviceName} points`]).not.toBeUndefined();
        expect(device).toStrictEqual(devices[0]);
    }, 10000);

    test('discover single device basic mode', async () => {
        progress = null
        error = null
        result = null
        device = null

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

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            0, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();

        // filter out proprietary points
        const filterbacnetPoints = bacnetPoints
            .filter(item => item.bacType <= 128)
            .map(point => {
                // Check if it's a binary type
                if (binaryObjectTypes.includes(point.bacType)) {
                    // Convert value true/false → 1/0
                    const newValue = point.value === true ? 1 : 0;

                    // Replace empty facets with default
                    const newFacets = point.facets?.trim() === ""
                        ? "falseText:false;trueText:true"
                        : point.facets;

                    return {
                        ...point,
                        value: newValue,
                        facets: newFacets,
                    };
                }

                // Non-binary types remain unchanged
                return point;
            });
        // console.log(error)
        // console.log(result)
        // console.log(bacnetPoints)
        expect(progress).toBe('completed');
        // expect(error).toBeNull();

        expect(compareObj(result, filterbacnetPoints, ['priority'])).toBe(true);
        expect(device).toStrictEqual(devices[0]);
    }, 10000);

    test('discover single device full mode', async () => {
        progress = null
        error = null
        result = null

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

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            1, 1,
            1, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();

        const filterbacnetPoints = bacnetPoints
            .map(point => {
                // Check if it's a binary type
                if (binaryObjectTypes.includes(point.bacType)) {
                    // Convert value true/false → 1/0
                    const newValue = point.value === true ? 1 : 0;

                    // Replace empty facets with default
                    const newFacets = point.facets?.trim() === ""
                        ? "falseText:false;trueText:true"
                        : point.facets;

                    return {
                        ...point,
                        value: newValue,
                        facets: newFacets,
                    };
                }

                // Non-binary types remain unchanged
                return point;
            });
        // console.log(error)
        // console.log(result)
        // console.log(bacnetPoints.length)
        // console.log(filterbacnetPoints.length)
        expect(progress).toBe('completed');

        if (Array.isArray(result)) {
            // @ts-ignore
            result.forEach(point => {
                delete point.facets;
            });
        }

        filterbacnetPoints.forEach(point => {
            delete point.facets;
        });

        // export points
        // fs.writeFileSync('result.json', JSON.stringify(result, null, 4));
        // fs.writeFileSync('filterbacnetPoints.json', JSON.stringify(filterbacnetPoints, null, 4));

        expect(compareObj(result, filterbacnetPoints, ['priority'])).toBe(true);
    }, 10000);

    test('discover single device full mode read single', async () => {
        progress = null
        error = null
        result = null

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

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            1, 0,
            50, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();

        // console.log(error)
        // console.log(result)
        // console.log(bacnetPoints)
        expect(progress).toBe('completed');

        // mode read single will fail if readProperty failure count > threshold
        // some of the properties such as unit intentionally not setup in server to fail this
        // if threshold is raise in future, this test may need to be updated or deleted
        // may fail on full mode but pass on simple mode
        // @ts-expect-error
        expect(result.length).toEqual(bacnetPoints.length);
    }, 10000);

    // test with multiple devices (x3)
    test('discover multiple devices', async () => {
        progress = null
        error = null
        result = null
        resultAll = []

        const maxConcurrentDeviceRead = 2
        const devices = [{
            "deviceName": 'Device1',
            "deviceId": serverConfig.deviceId,
            "network": null,
            "ipAddress": "127.0.0.1:47809",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }, {
            "deviceName": 'Device2',
            "deviceId": serverConfig.deviceId,
            "network": null,
            "ipAddress": "127.0.0.1:47809",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }, {
            "deviceName": 'Device3',
            "deviceId": serverConfig.deviceId,
            "network": null,
            "ipAddress": "127.0.0.1:47809",
            "macAddress": null,
            "segmentation": serverConfig.segmentation,
            "maxApdu": serverConfig.maxApdu,
            "vendorId": serverConfig.vendorId,
        }]

        const msg = { devices };
        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, msg,
            1, 1,
            maxConcurrentDeviceRead, 50, 0, 'discover point', true,
        );

        await discoverPointJob.execute();

        const expected = ([...bacnetPoints, ...bacnetPoints, ...bacnetPoints])
            .map(point => {
                // Check if it's a binary type
                if (binaryObjectTypes.includes(point.bacType)) {
                    // Convert value true/false → 1/0
                    const newValue = point.value === true ? 1 : 0;

                    // Replace empty facets with default
                    const newFacets = point.facets?.trim() === ""
                        ? "falseText:false;trueText:true"
                        : point.facets;

                    return {
                        ...point,
                        value: newValue,
                        facets: newFacets,
                    };
                }

                // Non-binary types remain unchanged
                return point;
            });
        // console.log(error)
        // console.log(result)
        // console.log(resultAll)
        // console.log(expected)
        expect(progress).toBe('completed');

        if (Array.isArray(result)) {
            // @ts-ignore
            result.forEach(point => {
                delete point.facets;
            });
        }

        expected.forEach(point => {
            delete point.facets;
        });

        expect(compareObj(result, expected, ['priority', 'deviceName'])).toBe(true);
    }, 10000);

    test('description is not read by default', async () => {
        result = null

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

        const discoverPointJob = new DiscoverPointJob(
            client, eventEmitter, { devices },
            1, 1,
            1, 50, 0,
        );

        await discoverPointJob.execute();

        // @ts-ignore
        expect(result.length).toEqual(bacnetPoints.length);
        // @ts-ignore
        expect(result.some(point => 'description' in point)).toBe(false);
    }, 10000);

    // ---------------------------------- events ----------------------------------
    eventEmitter.on(EVENT_OUTPUT, (msg) => {
        // console.log(`data: ${JSON.stringify(msg)}`)
        result = msg.payload
        device = msg.device
        resultAll = [...resultAll, ...msg.payload]
    });

    eventEmitter.on(EVENT_UPDATE_STATUS, (msg) => {
        // console.log(`msg: ${msg}`)
        progress = msg
    });

    eventEmitter.on(EVENT_ERROR, (err) => {
        // console.log(`err: ${JSON.stringify(err)}`)
        error = err
        errorAll = [...errorAll, err]
    });
});

