import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { generateText as generateSDKText, NoObjectGeneratedError, Output } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';

import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import type { LLMRequest } from '../../../src/Contracts/LLM/LLMRequest.js';

// Only the SDK input and the response fields consumed by the client are needed.
const generateText =
    jest.fn<
        (
            _options: Parameters<typeof generateSDKText>[0],
        ) => Promise<{ text: string; output?: unknown }>
    >();

// Native ESM modules must be mocked before dynamically importing the module under test.
jest.unstable_mockModule('ai', () => ({ generateText, Output }));

const { AISDKLLMClient } = await import('../../../src/LLM/AISDKLLMClient.js');

const model = 'test/model';

const messages: readonly LLMMessage[] = [{ role: 'user', text: 'Create a forest encounter.' }];

/** Supplies provider responses while exercising real SDK parsing and validation. */
const createModel = (...texts: string[]) =>
    new MockLanguageModelV4({
        doGenerate: texts.map((text) => ({
            content: [{ type: 'text', text }],
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
            warnings: [],
        })),
    });

describe('AISDKLLMClient', () => {
    beforeEach(() => {
        generateText.mockReset();
        generateText.mockResolvedValue({ text: 'The story continues.' });
    });

    describe('generateText', () => {
        test('passes the configured model, instructions, and ordered conversation to the SDK', async () => {
            const request: LLMRequest = Object.freeze({
                instructions: '  Continue the story.\n',
                messages: Object.freeze([
                    Object.freeze({ role: 'user', text: 'Start a story.' }),
                    Object.freeze({ role: 'assistant', text: 'Once upon a time...' }),
                    Object.freeze({ role: 'user', text: '  What happened next?\n' }),
                ] as const),
            });

            await new AISDKLLMClient(model).generateText(request);

            expect(generateText.mock.calls).toStrictEqual([
                [
                    {
                        model,
                        instructions: '  Continue the story.\n',
                        messages: [
                            { role: 'user', content: 'Start a story.' },
                            { role: 'assistant', content: 'Once upon a time...' },
                            { role: 'user', content: '  What happened next?\n' },
                        ],
                    },
                ],
            ]);
        });

        test.each([
            ['omitted', {}],
            ['empty', { instructions: '' }],
        ] as const)('omits %s instructions from the SDK options', async (_name, instructions) => {
            await new AISDKLLMClient(model).generateText({
                ...instructions,
                messages: [{ role: 'user', text: 'Hello!' }],
            });

            expect(generateText.mock.calls).toStrictEqual([
                [{ model, messages: [{ role: 'user', content: 'Hello!' }] }],
            ]);
        });

        test('passes an empty conversation to the SDK', async () => {
            await new AISDKLLMClient(model).generateText({ messages: [] });

            expect(generateText.mock.calls).toStrictEqual([[{ model, messages: [] }]]);
        });

        test.each(['The story continues.', '', '  A new chapter.\n'])(
            'returns SDK text %j unchanged as an assistant message',
            async (text) => {
                generateText.mockResolvedValue({ text });

                await expect(
                    new AISDKLLMClient(model).generateText({
                        messages: [{ role: 'user', text: 'Continue.' }],
                    }),
                ).resolves.toStrictEqual({ message: { role: 'assistant', text } });
            },
        );

        test('propagates SDK rejections', async () => {
            const error = new Error('Provider unavailable');
            generateText.mockRejectedValue(error);

            await expect(new AISDKLLMClient(model).generateText({ messages: [] })).rejects.toBe(
                error,
            );
            expect(generateText).toHaveBeenCalledTimes(1);
        });

        test('converts synchronous SDK failures to promise rejections', async () => {
            const error = new Error('Invalid model');
            generateText.mockImplementation(() => {
                throw error;
            });

            await expect(new AISDKLLMClient(model).generateText({ messages: [] })).rejects.toBe(
                error,
            );
            expect(generateText).toHaveBeenCalledTimes(1);
        });
    });

    describe('generateJson', () => {
        test('sends the schema to the provider and returns validated JSON alongside unchanged text', async () => {
            generateText.mockImplementation((options) => generateSDKText(options));
            const text = '  {"title":"The forest","choices":["Enter","Leave"]}\n';
            const provider = createModel(text);
            const schema = z.object({
                title: z.string().describe('The encounter title'),
                choices: z.array(z.string()),
            });
            const client: LLMClient = new AISDKLLMClient(provider);

            const response = await client.generateJson({
                instructions: 'Tell a story.',
                messages: [{ role: 'user', text: 'Create a forest encounter.' }],
                schema,
            });
            const title: string = response.json.title;
            const choices: string[] = response.json.choices;

            expect(response).toStrictEqual({
                message: { role: 'assistant', text },
                json: { title: 'The forest', choices: ['Enter', 'Leave'] },
            });
            expect(title).toBe('The forest');
            expect(choices).toEqual(['Enter', 'Leave']);
            expect(provider.doGenerateCalls).toHaveLength(1);
            expect(provider.doGenerateCalls[0]).toMatchObject({
                responseFormat: {
                    type: 'json',
                    schema: {
                        type: 'object',
                        properties: {
                            title: { type: 'string', description: 'The encounter title' },
                            choices: { type: 'array', items: { type: 'string' } },
                        },
                        required: ['title', 'choices'],
                    },
                },
                prompt: [
                    { role: 'system', content: 'Tell a story.' },
                    {
                        role: 'user',
                        content: [{ type: 'text', text: 'Create a forest encounter.' }],
                    },
                ],
            });
        });

        test('reuses one client for different schemas and subsequent plain text requests', async () => {
            generateText.mockImplementation((options) => generateSDKText(options));
            const client = new AISDKLLMClient(
                createModel('{"title":"Forest"}', '{"count":3}', 'Done.'),
            );

            const encounter = await client.generateJson({
                messages,
                schema: z.object({ title: z.string() }),
            });
            const summary = await client.generateJson({
                messages,
                schema: z.object({ count: z.number() }),
            });
            const plain = await client.generateText({ messages });
            const title: string = encounter.json.title;
            const count: number = summary.json.count;

            expect(title).toBe('Forest');
            expect(count).toBe(3);
            expect(plain).toEqual({ message: { role: 'assistant', text: 'Done.' } });
        });

        test.each(['not JSON', '{"title":42}', '{}', '{"title":""}'])(
            'rejects output %j that cannot be parsed or validated against the schema',
            async (text) => {
                generateText.mockImplementation((options) => generateSDKText(options));
                const client = new AISDKLLMClient(createModel(text));

                await expect(
                    client.generateJson({
                        messages,
                        schema: z.object({ title: z.string().min(1) }),
                    }),
                ).rejects.toBeInstanceOf(NoObjectGeneratedError);
                expect(generateText).toHaveBeenCalledTimes(1);
            },
        );

        test('propagates provider failures for structured requests', async () => {
            const error = new Error('Structured output unavailable');
            generateText.mockRejectedValue(error);

            await expect(
                new AISDKLLMClient(model).generateJson({
                    messages,
                    schema: z.object({ title: z.string() }),
                }),
            ).rejects.toBe(error);
            expect(generateText).toHaveBeenCalledTimes(1);
        });
    });
});
