'use strict';

const EventEmitter = require('events');

const { describe, expect, it, test } = require('@jest/globals');

const { concurrentTasks, concurrentTasksWithNetworkAwareness, applyInvokeId } = require('@root/common/core/concurrent.js');
const { ERR_NO_FREE_INVOKE_ID } = require('@root/common/core/constant.js');

// ---------------------------------- test ----------------------------------
describe('invoke ID tests', () => {
    const device = (ipAddress) => ({ id: ipAddress, device: { ipAddress } })
    const run = (tasks) => concurrentTasksWithNetworkAwareness(new EventEmitter(), tasks, 2, 0)

    test('an outstanding ID is never reused by another device', async () => {
        let outstandingId = null
        const otherIds = []
        let finishSlow
        const slowReply = new Promise(resolve => { finishSlow = resolve })

        await run([
            {
                ...device('10.0.0.1'),
                task: async (getNextInvokeId) => {
                    const options = {}
                    const release = applyInvokeId(options, getNextInvokeId)
                    outstandingId = options.invokeId
                    await slowReply
                    release()
                }
            },
            {
                ...device('10.0.0.2'),
                task: async (getNextInvokeId) => {
                    for (let i = 0; i < 600; i++) {
                        const options = {}
                        const release = applyInvokeId(options, getNextInvokeId)
                        otherIds.push(options.invokeId)
                        release()
                    }
                    finishSlow()
                }
            },
        ])

        expect(otherIds).toHaveLength(600);
        expect(otherIds).not.toContain(outstandingId);
    });

    test('throws instead of reusing when every ID is outstanding', async () => {
        const ids = new Set()
        /** @type {any} assigned inside the task, which type checking can't follow */
        let error = null

        await run([{
            ...device('10.0.0.1'),
            task: async (getNextInvokeId) => {
                for (let i = 0; i < 255; i++) ids.add(getNextInvokeId())
                try {
                    getNextInvokeId()
                } catch (err) {
                    error = err
                }
            }
        }])

        expect(ids.size).toBe(255);
        expect(error?.message).toBe(ERR_NO_FREE_INVOKE_ID);
    });

    test('options are left alone without a generator', () => {
        const options = {}
        applyInvokeId(options)()

        expect(options).toStrictEqual({});
    });
});

describe('concurrency limit tests', () => {
    it.each([
        ['concurrentTasks', concurrentTasks],
        ['concurrentTasksWithNetworkAwareness', concurrentTasksWithNetworkAwareness],
    ])('%s runs one at a time when the limit is not at least 1', async (_, runTasks) => {
        for (const limit of [0, -1, NaN, undefined, 0.5]) {
            let running = 0
            let maxRunning = 0
            const tasks = ['10.0.0.1', '10.0.0.2', '10.0.0.3'].map(ipAddress => ({
                id: ipAddress,
                device: { ipAddress },
                task: async () => {
                    maxRunning = Math.max(maxRunning, ++running)
                    await new Promise(resolve => setTimeout(resolve, 5))
                    running--
                }
            }))

            const results = await runTasks(new EventEmitter(), tasks, limit, 0)

            expect(results).toHaveLength(3);
            expect(maxRunning).toBe(1);
        }
    }, 5000);
});
