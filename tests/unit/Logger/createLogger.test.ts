import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { DestinationStream, Logger as Pino, LoggerOptions } from 'pino';

import type { ApplicationConfig } from '../../../src/Contracts/Config/ApplicationConfig.js';
import { CompositeLogger } from '../../../src/Logger/CompositeLogger.js';

const createDelegate = () => ({
    debug: jest.fn<Pino['debug']>(),
    info: jest.fn<Pino['info']>(),
    warn: jest.fn<Pino['warn']>(),
    error: jest.fn<Pino['error']>(),
    child: jest.fn(),
});
const delegate = createDelegate();
const stream = { write: jest.fn<DestinationStream['write']>() };
const destination = jest.fn((_options: { dest: string; sync: boolean }) => stream);
const pino = Object.assign(
    jest.fn((_options: LoggerOptions, _destination?: DestinationStream) => delegate),
    { destination },
);

// Keep the real adapters to verify the factory connects them to Pino correctly.
jest.unstable_mockModule('pino', () => ({ default: pino }));

const { createLogger } = await import('../../../src/Logger/createLogger.js');

// Each test supplies only the logging settings used by the factory.
const config = {} as ApplicationConfig;

describe('createLogger', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test.each([
        { name: 'omitted logging settings', settings: {}, options: {} },
        { name: 'omitted minimum level', settings: { logging: {} }, options: {} },
        { name: 'empty minimum level', settings: { logging: { minLevel: '' } }, options: {} },
        ...['debug', 'info', 'warn', 'error'].map((level) => ({
            name: `${level} minimum level`,
            settings: { logging: { minLevel: level } },
            options: { level },
        })),
    ])('creates a composite logger with $name', async ({ settings, options }) => {
        await expect(createLogger({ ...config, ...settings })).resolves.toBeInstanceOf(
            CompositeLogger,
        );

        expect(pino.mock.calls).toStrictEqual([
            [{ ...options, hooks: { streamWrite: expect.any(Function) } }],
        ]);
        expect(destination).not.toHaveBeenCalled();
    });

    test('writes to the configured destination and preserves the minimum level', async () => {
        const logger = await createLogger({
            ...config,
            logging: { destination: './storyteller.log', minLevel: 'debug' },
        });

        logger.info('File message', { storyId: 1 });

        expect(destination.mock.calls).toStrictEqual([[{ dest: './storyteller.log', sync: true }]]);
        expect(pino.mock.calls).toStrictEqual([
            [{ level: 'debug', hooks: { streamWrite: expect.any(Function) } }, stream],
        ]);
        expect(delegate.info.mock.calls).toStrictEqual([[{ storyId: 1 }, 'File message']]);
    });

    test('uses stdout when the destination is empty', async () => {
        await createLogger({ ...config, logging: { destination: '' } });

        expect(pino.mock.calls).toStrictEqual([[{ hooks: { streamWrite: expect.any(Function) } }]]);
        expect(destination).not.toHaveBeenCalled();
    });

    test.each(['debug', 'info', 'warn'] as const)(
        'adapts %s messages and context to the Pino argument order',
        async (level) => {
            const logger = await createLogger(config);
            const context = { storyId: 1 };

            logger[level]('Pipeline message', context);

            expect(delegate[level].mock.calls).toStrictEqual([[context, 'Pipeline message']]);
        },
    );

    test('adapts errors and context to Pino structured logging', async () => {
        const logger = await createLogger(config);
        const error = new Error('Operation failed');

        logger.error('Pipeline failed', error, { storyId: 1 });

        expect(delegate.error.mock.calls).toStrictEqual([
            [{ storyId: 1, err: error }, 'Pipeline failed'],
        ]);
    });

    test('keeps the adapter when creating child loggers', async () => {
        const childDelegate = createDelegate();
        delegate.child.mockReturnValueOnce(childDelegate);
        const logger = await createLogger(config);

        logger.child({ source: 'PipelineEngine' }).info('Child message', { storyId: 1 });

        expect(delegate.child.mock.calls).toStrictEqual([[{ source: 'PipelineEngine' }]]);
        expect(childDelegate.info.mock.calls).toStrictEqual([[{ storyId: 1 }, 'Child message']]);
        expect(delegate.info).not.toHaveBeenCalled();
    });

    test('converts Pino initialization failures to promise rejections', async () => {
        const error = new Error('Pino initialization failed');
        pino.mockImplementationOnce(() => {
            throw error;
        });

        await expect(createLogger(config)).rejects.toBe(error);
    });

    test('converts destination initialization failures to promise rejections', async () => {
        const error = new Error('Cannot open log file');
        destination.mockImplementationOnce(() => {
            throw error;
        });

        await expect(
            createLogger({ ...config, logging: { destination: './storyteller.log' } }),
        ).rejects.toBe(error);
        expect(pino).not.toHaveBeenCalled();
    });
});
