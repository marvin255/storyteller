import { describe, expect, test } from '@jest/globals';
import pino from 'pino';

import type { ApplicationConfig } from '../../../src/Contracts/Config/ApplicationConfig.js';
import { createPinoConfig } from '../../../src/Logger/createPinoConfig.js';

const config: ApplicationConfig = { defaultLocale: 'en', promptDirectory: './prompts' };

describe('createPinoConfig', () => {
    test('puts the message first and indents nested JSON while preserving all values', () => {
        const format = createPinoConfig(config).hooks?.streamWrite;
        const line = JSON.stringify({
            level: 30,
            story: { id: 1, characters: ['Romeo', 'Juliet'], description: null },
            msg: 'Operation completed\nReady for "chapter one" 🐹',
        });

        const output = format?.(line + '\n');

        expect(output).toBe(
            '{\n' +
                '  "msg": "Operation completed\\nReady for \\"chapter one\\" 🐹",\n' +
                '  "level": 30,\n' +
                '  "story": {\n' +
                '    "id": 1,\n' +
                '    "characters": [\n' +
                '      "Romeo",\n' +
                '      "Juliet"\n' +
                '    ],\n' +
                '    "description": null\n' +
                '  }\n' +
                '}\n',
        );
        expect(JSON.parse(output ?? '')).toEqual(JSON.parse(line));
    });

    test('preserves entries without a message without adding a msg field', () => {
        const format = createPinoConfig(config).hooks?.streamWrite;

        expect(format?.('{"level":30,"storyId":1}\n')).toBe(
            '{\n  "level": 30,\n  "storyId": 1\n}\n',
        );
    });

    test('formats actual Pino child output and respects the configured minimum level', () => {
        const output: string[] = [];
        const logger = pino(createPinoConfig({ ...config, logging: { minLevel: 'warn' } }), {
            write: (line) => output.push(line),
        }).child({ source: 'PipelineEngine', storyId: 1 });

        logger.info('Filtered message');
        logger.error({ err: new Error('Generation failed') }, 'Operation failed');

        expect(output).toHaveLength(1);
        expect(output[0]).toMatch(/^\{\n {2}"msg": "Operation failed",\n/);
        expect(JSON.parse(output[0] ?? '')).toEqual({
            msg: 'Operation failed',
            level: 50,
            time: expect.any(Number),
            pid: process.pid,
            hostname: expect.any(String),
            source: 'PipelineEngine',
            storyId: 1,
            err: {
                type: 'Error',
                message: 'Generation failed',
                stack: expect.any(String),
            },
        });
    });
});
