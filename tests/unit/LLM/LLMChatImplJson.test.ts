import { describe, expect, jest, test } from '@jest/globals';
import { z } from 'zod';

import type { LLMChatJson } from '../../../src/Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import { LLMChatImpl } from '../../../src/LLM/LLMChatImpl.js';
import { LLMChatImplJson } from '../../../src/LLM/LLMChatImplJson.js';
import { LLMChatMessageCollection } from '../../../src/LLM/LLMChatMessageCollection.js';

const user = (text: string): LLMMessage<'user'> => ({ role: 'user', text });
const assistant = (text: string): LLMMessage<'assistant'> => ({ role: 'assistant', text });

const createHarness = (instructions?: string | null) => {
    const history = [user('Earlier'), assistant('Earlier reply')];
    const messageProvider = jest
        .fn<() => Promise<readonly LLMMessage[]>>()
        .mockResolvedValue(history);
    const messages = new LLMChatMessageCollection(messageProvider);
    const schema = z.object({ narration: z.string() });
    const json = { narration: 'You find a clearing.' };
    const jsonReply = assistant(JSON.stringify(json));
    const textReply = assistant('A text reply');
    const generateText = jest
        .fn<LLMClient['generateText']>()
        .mockResolvedValue({ message: textReply });
    const client: LLMClient = {
        generateText,
        generateJson: () => Promise.reject(new Error('Unexpected JSON generation.')),
    };
    const generateJson = jest
        .spyOn(client, 'generateJson')
        .mockResolvedValue({ message: jsonReply, json });
    const chat = new LLMChatImplJson({ client, schema, instructions }, messages);

    return {
        chat,
        client,
        messages,
        history,
        messageProvider,
        schema,
        json,
        jsonReply,
        textReply,
        generateText,
        generateJson,
    };
};

describe('LLMChatImplJson', () => {
    describe('newMessage', () => {
        test.each(['Tell a story.', null, undefined])(
            'generates a text reply with collection history and instructions %p',
            async (instructions) => {
                const h = createHarness(instructions);
                const input = user('Continue');

                await expect(h.chat.newMessage(input)).resolves.toEqual(h.textReply);

                expect(h.generateText).toHaveBeenCalledTimes(1);
                expect(h.generateText).toHaveBeenCalledWith({
                    instructions,
                    messages: [...h.history, input],
                });
                expect(h.generateJson).not.toHaveBeenCalled();
                await expect(h.messages.getNewMessages()).resolves.toEqual([input, h.textReply]);
            },
        );

        test.each(['rejection', 'synchronous throw'] as const)(
            'propagates a text generation %s without recording an assistant reply',
            async (failure) => {
                const h = createHarness();
                const error = new Error('Generation failed');
                h.generateText.mockImplementation(() => {
                    if (failure === 'synchronous throw') {
                        throw error;
                    }
                    return Promise.reject(error);
                });

                await expect(h.chat.newMessage(user('Continue'))).rejects.toBe(error);

                expect(h.generateJson).not.toHaveBeenCalled();
                await expect(h.messages.getNewMessages()).resolves.toEqual([user('Continue')]);
            },
        );

        test('does not generate a reply when collection history cannot be loaded', async () => {
            const h = createHarness();
            const error = new Error('History unavailable');
            h.messageProvider.mockRejectedValue(error);

            await expect(h.chat.newMessage(user('Continue'))).rejects.toBe(error);

            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.generateJson).not.toHaveBeenCalled();
        });
    });

    describe('newMessageJson', () => {
        test.each(['Tell a story.', null, undefined])(
            'generates a typed JSON reply with the schema, collection history, and instructions %p',
            async (instructions) => {
                const h = createHarness(instructions);
                const input = user('Continue');

                const reply = await h.chat.newMessageJson(input);
                const narration: string = reply.json.narration;

                expect(reply).toEqual({ ...h.jsonReply, json: h.json });
                expect(narration).toBe(h.json.narration);
                expect(h.generateJson).toHaveBeenCalledTimes(1);
                expect(h.generateJson).toHaveBeenCalledWith({
                    instructions,
                    messages: [...h.history, input],
                    schema: h.schema,
                });
                expect(h.generateText).not.toHaveBeenCalled();
                const newMessages = await h.messages.getNewMessages();
                expect(newMessages).toEqual([input, h.jsonReply]);
                // @ts-expect-error History contains plain messages rather than structured replies.
                expect(newMessages[1]?.json).toBeUndefined();
            },
        );

        test.each(['rejection', 'synchronous throw'] as const)(
            'propagates a JSON generation %s without recording an assistant reply',
            async (failure) => {
                const h = createHarness();
                const error = new Error('Generation failed');
                h.generateJson.mockImplementation(() => {
                    if (failure === 'synchronous throw') {
                        throw error;
                    }
                    return Promise.reject(error);
                });

                await expect(h.chat.newMessageJson(user('Continue'))).rejects.toBe(error);

                expect(h.generateText).not.toHaveBeenCalled();
                await expect(h.messages.getNewMessages()).resolves.toEqual([user('Continue')]);
            },
        );

        test('does not generate a reply when collection history cannot be loaded', async () => {
            const h = createHarness();
            const error = new Error('History unavailable');
            h.messageProvider.mockRejectedValue(error);

            await expect(h.chat.newMessageJson(user('Continue'))).rejects.toBe(error);

            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.generateJson).not.toHaveBeenCalled();
        });

        test('shares the supplied collection between text and JSON turns on the same chat', async () => {
            const h = createHarness();
            const text = h.chat.newMessage(user('Start'));
            const json = h.chat.newMessageJson(user('Continue'));

            await expect(text).resolves.toEqual(h.textReply);
            await expect(json).resolves.toEqual({ ...h.jsonReply, json: h.json });

            expect(h.generateJson).toHaveBeenCalledWith({
                instructions: undefined,
                schema: h.schema,
                messages: [...h.history, user('Start'), h.textReply, user('Continue')],
            });
            await expect(h.messages.getNewMessages()).resolves.toEqual([
                user('Start'),
                h.textReply,
                user('Continue'),
                h.jsonReply,
            ]);
        });

        test.each(['json', 'text'] as const)(
            'uses the same collection across separate chat types when %s starts first',
            async (firstKind) => {
                const h = createHarness('JSON instructions');
                const textChat = new LLMChatImpl(
                    { client: h.client, instructions: 'Text instructions' },
                    h.messages,
                );
                const first =
                    firstKind === 'json'
                        ? h.chat.newMessageJson(user('First'))
                        : textChat.newMessage(user('First'));
                const second =
                    firstKind === 'json'
                        ? textChat.newMessage(user('Second'))
                        : h.chat.newMessageJson(user('Second'));

                await expect(first).resolves.toEqual(
                    firstKind === 'json' ? { ...h.jsonReply, json: h.json } : h.textReply,
                );
                await expect(second).resolves.toEqual(
                    firstKind === 'json' ? h.textReply : { ...h.jsonReply, json: h.json },
                );

                expect(h.generateJson).toHaveBeenCalledWith({
                    instructions: 'JSON instructions',
                    schema: h.schema,
                    messages:
                        firstKind === 'json'
                            ? [...h.history, user('First')]
                            : [...h.history, user('First'), h.textReply, user('Second')],
                });
                expect(h.generateText).toHaveBeenCalledWith({
                    instructions: 'Text instructions',
                    messages:
                        firstKind === 'text'
                            ? [...h.history, user('First')]
                            : [...h.history, user('First'), h.jsonReply, user('Second')],
                });
                const newMessages =
                    firstKind === 'json'
                        ? [user('First'), h.jsonReply, user('Second'), h.textReply]
                        : [user('First'), h.textReply, user('Second'), h.jsonReply];
                await expect(textChat.getAllMessages()).resolves.toEqual([
                    ...h.history,
                    ...newMessages,
                ]);
                await expect(h.chat.getAllMessages()).resolves.toEqual([
                    ...h.history,
                    ...newMessages,
                ]);
            },
        );

        test('shares one conversation between JSON chats with different response schemas', async () => {
            const h = createHarness();
            const chaptersSchema = z.object({ chapters: z.array(z.string()) });
            const chapters = { chapters: ['The storm'] };
            const chaptersReply = assistant(JSON.stringify(chapters));
            h.generateJson
                .mockResolvedValueOnce({ message: h.jsonReply, json: h.json })
                .mockResolvedValueOnce({ message: chaptersReply, json: chapters });
            const chaptersChat = new LLMChatImplJson(
                { client: h.client, schema: chaptersSchema },
                h.messages,
            );

            const outline = h.chat.newMessageJson(user('Create an outline'));
            const chapterList = chaptersChat.newMessageJson(user('Split into chapters'));

            await expect(outline).resolves.toEqual({ ...h.jsonReply, json: h.json });
            await expect(chapterList).resolves.toEqual({ ...chaptersReply, json: chapters });
            expect(h.generateJson).toHaveBeenNthCalledWith(1, {
                instructions: undefined,
                schema: h.schema,
                messages: [...h.history, user('Create an outline')],
            });
            expect(h.generateJson).toHaveBeenNthCalledWith(2, {
                instructions: undefined,
                schema: chaptersSchema,
                messages: [
                    ...h.history,
                    user('Create an outline'),
                    h.jsonReply,
                    user('Split into chapters'),
                ],
            });
        });
    });

    describe('withSchema', () => {
        test('creates a new JSON chat without loading history or generating a reply', () => {
            const h = createHarness();

            const updated = h.chat.withSchema(z.object({ chapters: z.array(z.string()) }));

            expect(updated).toBeInstanceOf(LLMChatImplJson);
            expect(updated).not.toBe(h.chat);
            expect(h.messageProvider).not.toHaveBeenCalled();
            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.generateJson).not.toHaveBeenCalled();
        });

        test('infers the new reply type, preserves config, and shares in-flight turns and future messages', async () => {
            const h = createHarness('Tell a story.');
            const schema = z.object({ chapters: z.array(z.string()) });
            const json = { chapters: ['The storm'] };
            const message = assistant(JSON.stringify(json));
            const firstResponse = Promise.withResolvers<{
                message: typeof h.jsonReply;
                json: typeof h.json;
            }>();
            const firstStarted = Promise.withResolvers<undefined>();
            h.generateJson
                .mockImplementationOnce(() => {
                    firstStarted.resolve(undefined);
                    return firstResponse.promise;
                })
                .mockResolvedValueOnce({ message, json });

            const first = h.chat.newMessageJson(user('Create an outline'));
            await firstStarted.promise;
            const original: LLMChatJson<typeof h.json> = h.chat;
            const updated = original.withSchema(schema);
            const second = updated.newMessageJson(user('Split into chapters'));

            await expect(updated.getNewMessages()).resolves.toEqual([user('Create an outline')]);
            expect(h.generateJson).toHaveBeenCalledTimes(1);
            firstResponse.resolve({ message: h.jsonReply, json: h.json });
            await expect(first).resolves.toEqual({ ...h.jsonReply, json: h.json });
            const reply = await second;
            const chapters: string[] = reply.json.chapters;
            expect(chapters).toEqual(json.chapters);
            expect(reply).toEqual({ ...message, json });
            // @ts-expect-error The schema change replaces the original JSON reply type.
            expect(reply.json.narration).toBeUndefined();
            expect(h.generateJson).toHaveBeenNthCalledWith(2, {
                instructions: 'Tell a story.',
                schema,
                messages: [
                    ...h.history,
                    user('Create an outline'),
                    h.jsonReply,
                    user('Split into chapters'),
                ],
            });
            const plannedMessages = [
                user('Create an outline'),
                h.jsonReply,
                user('Split into chapters'),
                message,
            ];
            await expect(original.getNewMessages()).resolves.toEqual(plannedMessages);
            await expect(updated.getNewMessages()).resolves.toEqual(plannedMessages);

            await expect(
                original.newMessageJson(user('Continue with the original schema')),
            ).resolves.toEqual({ ...h.jsonReply, json: h.json });

            expect(h.generateJson).toHaveBeenNthCalledWith(3, {
                instructions: 'Tell a story.',
                schema: h.schema,
                messages: [
                    ...h.history,
                    ...plannedMessages,
                    user('Continue with the original schema'),
                ],
            });
            await expect(updated.getAllMessages()).resolves.toEqual([
                ...h.history,
                ...plannedMessages,
                user('Continue with the original schema'),
                h.jsonReply,
            ]);
            expect(h.messageProvider).toHaveBeenCalledTimes(1);
            expect(h.generateText).not.toHaveBeenCalled();
        });
    });

    describe('getAllMessages', () => {
        test('reads history and new messages from the supplied collection without generation', async () => {
            const h = createHarness();
            h.messages.addMessage(user('New'));

            await expect(h.chat.getAllMessages()).resolves.toEqual([...h.history, user('New')]);

            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.generateJson).not.toHaveBeenCalled();
        });
    });

    describe('getNewMessages', () => {
        test('reads new messages from the supplied collection without loading history or generating', async () => {
            const h = createHarness();
            h.messages.addMessage(user('New'));

            await expect(h.chat.getNewMessages()).resolves.toEqual([user('New')]);

            expect(h.messageProvider).not.toHaveBeenCalled();
            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.generateJson).not.toHaveBeenCalled();
        });
    });
});
