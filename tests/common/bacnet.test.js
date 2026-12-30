'use strict';

/* global setImmediate */

const { describe, expect, test } = require('@jest/globals');

const { readPropertyMultipleReturnArr, readPropertyReturnArr } = require('@root/common/bacnet.js');

const device = { ipAddress: '10.0.0.1' }
const objectId = { type: 8, instance: 1 }
const OBJECT_LIST = 76
const item = { type: 12, value: { type: 0, instance: 1 } }

// ---------------------------------- test ----------------------------------
describe('array read tests', () => {
    // fake client: reading the whole array fails, then each index is answered with `reply`
    const multipleClient = (reply) => {
        /** @type {any} partial stand-in for bacnet.Client */
        const client = {
            requests: 0,
            readPropertyMultiple: (address, reqArr, options, next) => {
                const index = reqArr[0].properties[0].index
                const first = ++client.requests === 1
                setImmediate(() => first
                    ? next(new Error('BacnetAbort'))
                    : next(null, { values: [{ values: [{ value: reply(index) }] }] })
                )
            }
        }
        return client
    }

    test('index read stops at an empty reply', async () => {
        const client = multipleClient(index => index < 3 ? [item] : [])

        const result = await readPropertyMultipleReturnArr(client, device, objectId, OBJECT_LIST);

        expect(result).toStrictEqual([item, item, item]);
        expect(client.requests).toBe(5); // whole array, indexes 0 to 3
    });

    test('index read is limited when the device never ends the array', async () => {
        const client = multipleClient(() => [item])

        const result = await readPropertyMultipleReturnArr(client, device, objectId, OBJECT_LIST);

        expect(result).toHaveLength(100001); // indexes 0 to 100000
    }, 60000);

    test('single property index read is limited when the device never ends the array', async () => {
        /** @type {any} partial stand-in for bacnet.Client */
        const client = {
            readProperty: (address, id, propertyId, options, next) =>
                setImmediate(() => next(null, { values: [item] }))
        }

        const result = await readPropertyReturnArr(client, device, objectId, OBJECT_LIST);

        expect(result).toHaveLength(100000);
    }, 60000);
});
