import { describe, expect, jest, test } from '@jest/globals';
import { z } from 'zod';

import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import type { LLMResponse } from '../../../src/Contracts/LLM/LLMResponse.js';
import type { LLMResponseJson } from '../../../src/Contracts/LLM/LLMResponseJson.js';
import { LLMChatImplJson } from '../../../src/LLM/LLMChatImplJson.js';

const generateJson: LLMClient['generateJson'] = () =>
    Promise.reject(new Error('Unexpected JSON generation.'));

const user = (text: string): LLMMessage<'user'> => ({ role: 'user', text });
const assistant = (text: string): LLMMessage<'assistant'> => ({ role: 'assistant', text });

describe('LLMChatImplJson', () => {
    describe('newMessageJson', () => {
        test('uses the schema on every turn and stores only message text in history', async () => {
            const schema = z.object({ narration: z.string() });
            const firstJson = { narration: 'The forest grows darker.' };
            const secondJson = { narration: 'You find a clearing.' };
            const firstMessage = assistant(JSON.stringify(firstJson));
            const secondMessage = assistant(JSON.stringify(secondJson));
            const oldMessages = [
                user('Start.'),
                assistant('{"narration":"You enter the forest."}'),
            ];
            const messageProvider = jest
                .fn<() => Promise<LLMMessage[]>>()
                .mockResolvedValue(oldMessages);
            const generateText = jest.fn<LLMClient['generateText']>();
            const client: LLMClient = { generateText, generateJson };
            const jsonGeneration = jest
                .spyOn(client, 'generateJson')
                .mockResolvedValueOnce({ message: firstMessage, json: firstJson })
                .mockResolvedValueOnce({ message: secondMessage, json: secondJson });
            const chat = new LLMChatImplJson({
                client,
                schema,
                instructions: 'Tell a story.',
                messageProvider,
            });

            const firstReply = await chat.newMessageJson(user('First'));
            const secondReply = await chat.newMessageJson(user('Second'));
            const narration: string = firstReply.json.narration;

            expect(firstReply).toEqual({ ...firstMessage, json: firstJson });
            expect(secondReply).toEqual({ ...secondMessage, json: secondJson });
            expect(narration).toBe(firstJson.narration);
            expect(generateText).not.toHaveBeenCalled();
            expect(jsonGeneration.mock.calls).toEqual([
                [
                    {
                        instructions: 'Tell a story.',
                        messages: [...oldMessages, user('First')],
                        schema,
                    },
                ],
                [
                    {
                        instructions: 'Tell a story.',
                        messages: [...oldMessages, user('First'), firstMessage, user('Second')],
                        schema,
                    },
                ],
            ]);
            Object.assign(firstReply, { text: 'Changed by the caller' });
            await expect(chat.getAllMessages()).resolves.toEqual([
                ...oldMessages,
                user('First'),
                firstMessage,
                user('Second'),
                secondMessage,
            ]);
            const newMessages = await chat.getNewMessages();
            expect(newMessages).toEqual([
                user('First'),
                firstMessage,
                user('Second'),
                secondMessage,
            ]);
            // @ts-expect-error History retains the plain LLMMessage type for JSON chats.
            expect(newMessages[1]?.json).toBeUndefined();
        });

        test.each(['json', 'text'] as const)(
            'shares the queue between JSON and text messages when the first turn is %s',
            async (firstKind) => {
                const schema = z.object({ narration: z.string() });
                const json = { narration: 'A JSON reply' };
                const jsonMessage = assistant(JSON.stringify(json));
                const textMessage = assistant('A text reply');
                const textResponse = Promise.withResolvers<LLMResponse>();
                const jsonResponse =
                    Promise.withResolvers<LLMResponseJson<z.output<typeof schema>>>();
                const firstStarted = Promise.withResolvers<undefined>();
                const generateText = jest.fn<LLMClient['generateText']>().mockImplementation(() => {
                    if (firstKind === 'text') {
                        firstStarted.resolve(undefined);
                    }
                    return textResponse.promise;
                });
                const client: LLMClient = { generateText, generateJson };
                const jsonGeneration = jest.spyOn(client, 'generateJson').mockImplementation(() => {
                    if (firstKind === 'json') {
                        firstStarted.resolve(undefined);
                    }
                    return jsonResponse.promise;
                });
                const chat = new LLMChatImplJson({ client, schema });
                const secondInput = { role: 'user' as const, text: 'Second' };

                const first =
                    firstKind === 'json'
                        ? chat.newMessageJson(user('First'))
                        : chat.newMessage(user('First'));
                const second =
                    firstKind === 'json'
                        ? chat.newMessage(secondInput)
                        : chat.newMessageJson(secondInput);
                secondInput.text = 'Changed after enqueueing';
                await firstStarted.promise;

                expect(generateText.mock.calls.length + jsonGeneration.mock.calls.length).toBe(1);
                await expect(chat.getNewMessages()).resolves.toEqual([user('First')]);
                textResponse.resolve({ message: textMessage });
                jsonResponse.resolve({ message: jsonMessage, json });
                const firstMessage = firstKind === 'json' ? jsonMessage : textMessage;
                const secondMessage = firstKind === 'json' ? textMessage : jsonMessage;
                await expect(first).resolves.toEqual(
                    firstKind === 'json' ? { ...jsonMessage, json } : textMessage,
                );
                await expect(second).resolves.toEqual(
                    firstKind === 'json' ? textMessage : { ...jsonMessage, json },
                );

                const secondRequest = {
                    instructions: undefined,
                    messages: [user('First'), firstMessage, user('Second')],
                };
                if (firstKind === 'json') {
                    expect(generateText).toHaveBeenCalledWith(secondRequest);
                } else {
                    expect(jsonGeneration).toHaveBeenCalledWith({ ...secondRequest, schema });
                }
                await expect(chat.getAllMessages()).resolves.toEqual([
                    user('First'),
                    firstMessage,
                    user('Second'),
                    secondMessage,
                ]);
            },
        );

        test.each(['rejection', 'synchronous throw'] as const)(
            'continues mixed queued turns after a JSON generation %s',
            async (failure) => {
                const schema = z.object({ narration: z.string() });
                const error = new Error('JSON generation failed');
                const json = { narration: 'Recovered' };
                const jsonMessage = assistant(JSON.stringify(json));
                const textMessage = assistant('A text reply');
                const generateText = jest
                    .fn<LLMClient['generateText']>()
                    .mockResolvedValue({ message: textMessage });
                const client: LLMClient = { generateText, generateJson };
                const jsonGeneration = jest
                    .spyOn(client, 'generateJson')
                    .mockImplementationOnce(() => {
                        if (failure === 'synchronous throw') {
                            throw error;
                        }
                        return Promise.reject(error);
                    })
                    .mockResolvedValueOnce({ message: jsonMessage, json });
                const chat = new LLMChatImplJson({ client, schema });

                const failed = chat.newMessageJson(user('Failed'));
                const textReply = chat.newMessage(user('Text'));
                const jsonReply = chat.newMessageJson(user('JSON'));

                await expect(failed).rejects.toBe(error);
                await expect(textReply).resolves.toEqual(textMessage);
                await expect(jsonReply).resolves.toEqual({ ...jsonMessage, json });
                expect(jsonGeneration).toHaveBeenNthCalledWith(2, {
                    instructions: undefined,
                    messages: [user('Failed'), user('Text'), textMessage, user('JSON')],
                    schema,
                });
                await expect(chat.getAllMessages()).resolves.toEqual([
                    user('Failed'),
                    user('Text'),
                    textMessage,
                    user('JSON'),
                    jsonMessage,
                ]);
            },
        );
    });
});
