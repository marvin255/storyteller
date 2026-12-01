import { describe, expect, jest, test } from '@jest/globals';

import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import type { LLMResponse } from '../../../src/Contracts/LLM/LLMResponse.js';
import { LLMChatImpl } from '../../../src/LLM/LLMChatImpl.js';

const generateJson: LLMClient['generateJson'] = () =>
    Promise.reject(new Error('Unexpected JSON generation.'));

const user = (text: string): LLMMessage<'user'> => ({ role: 'user', text });
const assistant = (text: string): LLMMessage<'assistant'> => ({ role: 'assistant', text });

describe('LLMChatImpl', () => {
    describe('newMessage', () => {
        test('passes instructions and keeps completed turns in order without a history provider', async () => {
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValueOnce({ message: assistant('First reply') })
                .mockResolvedValueOnce({ message: assistant('Second reply') });
            const chat = new LLMChatImpl({
                client: { generateText, generateJson },
                instructions: 'Tell a story.',
            });

            await expect(chat.getAllMessages()).resolves.toEqual([]);
            await expect(chat.getNewMessages()).resolves.toEqual([]);
            await expect(chat.newMessage(user('First'))).resolves.toEqual(assistant('First reply'));
            await expect(chat.newMessage(user('Second'))).resolves.toEqual(
                assistant('Second reply'),
            );

            expect(generateText.mock.calls).toEqual([
                [{ instructions: 'Tell a story.', messages: [user('First')] }],
                [
                    {
                        instructions: 'Tell a story.',
                        messages: [user('First'), assistant('First reply'), user('Second')],
                    },
                ],
            ]);
            const messages = [
                user('First'),
                assistant('First reply'),
                user('Second'),
                assistant('Second reply'),
            ];
            await expect(chat.getAllMessages()).resolves.toEqual(messages);
            await expect(chat.getNewMessages()).resolves.toEqual(messages);
        });

        test('serializes overlapping turns and copies queued input at call time', async () => {
            const firstResponse = Promise.withResolvers<LLMResponse>();
            const firstStarted = Promise.withResolvers<undefined>();
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockImplementationOnce(() => {
                    firstStarted.resolve(undefined);
                    return firstResponse.promise;
                })
                .mockResolvedValueOnce({ message: assistant('Second reply') });
            const chat = new LLMChatImpl({ client: { generateText, generateJson } });
            const secondInput = { role: 'user' as const, text: 'Second' };

            const first = chat.newMessage(user('First'));
            const second = chat.newMessage(secondInput);
            secondInput.text = 'Changed after enqueueing';
            await firstStarted.promise;

            expect(generateText).toHaveBeenCalledTimes(1);
            expect(generateText).toHaveBeenNthCalledWith(1, {
                instructions: undefined,
                messages: [user('First')],
            });
            await expect(chat.getNewMessages()).resolves.toEqual([user('First')]);

            firstResponse.resolve({ message: assistant('First reply') });
            await expect(first).resolves.toEqual(assistant('First reply'));
            await expect(second).resolves.toEqual(assistant('Second reply'));

            expect(generateText).toHaveBeenNthCalledWith(2, {
                instructions: undefined,
                messages: [user('First'), assistant('First reply'), user('Second')],
            });
            await expect(chat.getAllMessages()).resolves.toEqual([
                user('First'),
                assistant('First reply'),
                user('Second'),
                assistant('Second reply'),
            ]);
        });

        test.each(['rejection', 'synchronous throw'] as const)(
            'continues queued turns after a client %s',
            async (failure) => {
                const error = new Error('Generation failed');
                const generateText = jest
                    .fn<LLMClient['generateText']>()
                    .mockImplementationOnce(() => {
                        if (failure === 'synchronous throw') {
                            throw error;
                        }
                        return Promise.reject(error);
                    })
                    .mockResolvedValueOnce({ message: assistant('Recovered') });
                const chat = new LLMChatImpl({ client: { generateText, generateJson } });

                const first = chat.newMessage(user('First'));
                const second = chat.newMessage(user('Second'));

                await expect(first).rejects.toBe(error);
                await expect(second).resolves.toEqual(assistant('Recovered'));
                expect(generateText).toHaveBeenCalledTimes(2);
            },
        );

        test('retries history after a synchronous provider failure', async () => {
            const error = new Error('History unavailable');
            const messageProvider = jest
                .fn<() => Promise<LLMMessage[]>>()
                .mockImplementationOnce(() => {
                    throw error;
                })
                .mockResolvedValueOnce([]);
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValue({ message: assistant('Recovered') });
            const chat = new LLMChatImpl({
                client: { generateText, generateJson },
                messageProvider,
            });

            const first = chat.newMessage(user('First'));
            const second = chat.newMessage(user('Second'));

            await expect(first).rejects.toBe(error);
            await expect(second).resolves.toEqual(assistant('Recovered'));
            expect(messageProvider).toHaveBeenCalledTimes(2);
            expect(generateText).toHaveBeenCalledTimes(1);
        });
    });

    describe('getAllMessages', () => {
        test('shares an in-flight history load between reads and a new turn, then caches it', async () => {
            const history = Promise.withResolvers<LLMMessage[]>();
            const loadStarted = Promise.withResolvers<undefined>();
            const messageProvider = jest.fn(() => {
                loadStarted.resolve(undefined);
                return history.promise;
            });
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValue({ message: assistant('New reply') });
            const chat = new LLMChatImpl({
                client: { generateText, generateJson },
                messageProvider,
            });

            const firstRead = chat.getAllMessages();
            const secondRead = chat.getAllMessages();
            const turn = chat.newMessage(user('New'));
            await loadStarted.promise;
            await expect(chat.getNewMessages()).resolves.toEqual([user('New')]);
            expect(messageProvider).toHaveBeenCalledTimes(1);
            expect(generateText).not.toHaveBeenCalled();

            const oldMessages = [user('Old'), assistant('Old reply')];
            history.resolve(oldMessages);
            await Promise.all([firstRead, secondRead, turn]);

            expect(generateText).toHaveBeenCalledWith({
                instructions: undefined,
                messages: [...oldMessages, user('New')],
            });
            await expect(chat.getAllMessages()).resolves.toEqual([
                ...oldMessages,
                user('New'),
                assistant('New reply'),
            ]);
            await expect(chat.getNewMessages()).resolves.toEqual([
                user('New'),
                assistant('New reply'),
            ]);
            expect(messageProvider).toHaveBeenCalledTimes(1);
        });

        test('retries a failed shared history load on the next turn', async () => {
            const error = new Error('History unavailable');
            const history = Promise.withResolvers<LLMMessage[]>();
            const messageProvider = jest
                .fn<() => Promise<LLMMessage[]>>()
                .mockReturnValueOnce(history.promise)
                .mockResolvedValueOnce([user('Old')]);
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValue({ message: assistant('Recovered') });
            const chat = new LLMChatImpl({
                client: { generateText, generateJson },
                messageProvider,
            });

            const reads = Promise.all([chat.getAllMessages(), chat.getAllMessages()]);
            const rejection = expect(reads).rejects.toBe(error);
            history.reject(error);
            await rejection;
            expect(messageProvider).toHaveBeenCalledTimes(1);

            await expect(chat.newMessage(user('New'))).resolves.toEqual(assistant('Recovered'));
            expect(generateText).toHaveBeenCalledWith({
                instructions: undefined,
                messages: [user('Old'), user('New')],
            });
            expect(messageProvider).toHaveBeenCalledTimes(2);
        });

        test('returns copies of message arrays and objects', async () => {
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValue({ message: assistant('Reply') });
            const chat = new LLMChatImpl({ client: { generateText, generateJson } });
            await chat.newMessage(user('New'));

            const messages = await chat.getAllMessages();
            for (const message of messages) {
                Object.assign(message, { text: 'Changed' });
            }
            Object.assign(messages, { length: 0 });

            await expect(chat.getAllMessages()).resolves.toEqual([user('New'), assistant('Reply')]);
        });
    });

    describe('getNewMessages', () => {
        test('returns copies of message arrays and objects', async () => {
            const generateText = jest
                .fn<LLMClient['generateText']>()
                .mockResolvedValue({ message: assistant('Reply') });
            const chat = new LLMChatImpl({ client: { generateText, generateJson } });
            await chat.newMessage(user('New'));

            const messages = await chat.getNewMessages();
            for (const message of messages) {
                Object.assign(message, { text: 'Changed' });
            }
            Object.assign(messages, { length: 0 });

            await expect(chat.getNewMessages()).resolves.toEqual([user('New'), assistant('Reply')]);
        });
    });
});
