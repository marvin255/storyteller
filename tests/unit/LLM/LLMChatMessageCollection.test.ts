import { describe, expect, jest, test } from '@jest/globals';

import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import type { LLMResponse } from '../../../src/Contracts/LLM/LLMResponse.js';
import { LLMChatMessageCollection } from '../../../src/LLM/LLMChatMessageCollection.js';

const user = (text: string): LLMMessage<'user'> => ({ role: 'user', text });
const assistant = (text: string): LLMMessage<'assistant'> => ({ role: 'assistant', text });

describe('LLMChatMessageCollection', () => {
    describe('enqueueMessage', () => {
        test('waits for shared history before generating a reply', async () => {
            const history = Promise.withResolvers<readonly LLMMessage[]>();
            const loadStarted = Promise.withResolvers<undefined>();
            const messageProvider = jest.fn(() => {
                loadStarted.resolve(undefined);
                return history.promise;
            });
            const collection = new LLMChatMessageCollection(messageProvider);
            const generate = jest
                .fn<(messages: readonly LLMMessage[]) => Promise<LLMResponse>>()
                .mockResolvedValue({ message: assistant('New reply') });

            const read = collection.getAllMessages();
            const turn = collection.enqueueMessage(user('New'), generate);
            await loadStarted.promise;

            expect(messageProvider).toHaveBeenCalledTimes(1);
            expect(generate).not.toHaveBeenCalled();
            await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);
            history.resolve([user('Old'), assistant('Old reply')]);
            await Promise.all([read, turn]);

            expect(generate).toHaveBeenCalledWith([
                user('Old'),
                assistant('Old reply'),
                user('New'),
            ]);
            await expect(collection.getNewMessages()).resolves.toEqual([
                user('New'),
                assistant('New reply'),
            ]);
        });

        test.each(['rejection', 'synchronous throw'] as const)(
            'retries history on the next queued turn after a provider %s',
            async (failure) => {
                const error = new Error('History unavailable');
                const messageProvider = jest
                    .fn<() => Promise<readonly LLMMessage[]>>()
                    .mockImplementationOnce(() => {
                        if (failure === 'synchronous throw') {
                            throw error;
                        }
                        return Promise.reject(error);
                    })
                    .mockResolvedValueOnce([user('Old')]);
                const collection = new LLMChatMessageCollection(messageProvider);
                const generate = jest
                    .fn<(messages: readonly LLMMessage[]) => Promise<LLMResponse>>()
                    .mockResolvedValue({ message: assistant('Recovered') });

                const failed = collection.enqueueMessage(user('Failed'), generate);
                const recovered = collection.enqueueMessage(user('Continue'), generate);

                await expect(failed).rejects.toBe(error);
                await expect(recovered).resolves.toEqual({ message: assistant('Recovered') });
                expect(messageProvider).toHaveBeenCalledTimes(2);
                expect(generate).toHaveBeenCalledTimes(1);
                expect(generate).toHaveBeenCalledWith([
                    user('Old'),
                    user('Failed'),
                    user('Continue'),
                ]);
                await expect(collection.getNewMessages()).resolves.toEqual([
                    user('Failed'),
                    user('Continue'),
                    assistant('Recovered'),
                ]);
            },
        );

        test('serializes turns, snapshots queued input, and keeps structured results out of history', async () => {
            const collection = new LLMChatMessageCollection(() => Promise.resolve([user('Old')]));
            const firstResponse = Promise.withResolvers<LLMResponse>();
            const firstStarted = Promise.withResolvers<undefined>();
            const firstGenerate = jest
                .fn<(messages: readonly LLMMessage[]) => Promise<LLMResponse>>()
                .mockImplementation(() => {
                    firstStarted.resolve(undefined);
                    return firstResponse.promise;
                });
            const json = { narration: 'Second reply' };
            const secondResponse = { message: assistant('Second reply'), json };
            const secondGenerate = jest
                .fn<(messages: readonly LLMMessage[]) => Promise<typeof secondResponse>>()
                .mockResolvedValue(secondResponse);
            const secondInput = { role: 'user' as const, text: 'Second' };

            const first = collection.enqueueMessage(user('First'), firstGenerate);
            const second = collection.enqueueMessage(secondInput, secondGenerate);
            secondInput.text = 'Changed after enqueueing';
            await firstStarted.promise;

            expect(firstGenerate).toHaveBeenCalledWith([user('Old'), user('First')]);
            expect(secondGenerate).not.toHaveBeenCalled();
            await expect(collection.getNewMessages()).resolves.toEqual([user('First')]);
            firstResponse.resolve({ message: assistant('First reply') });
            await expect(first).resolves.toEqual({ message: assistant('First reply') });
            const reply = await second;
            const narration: string = reply.json.narration;
            expect(narration).toBe('Second reply');
            expect(secondGenerate).toHaveBeenCalledWith([
                user('Old'),
                user('First'),
                assistant('First reply'),
                user('Second'),
            ]);
            Object.assign(reply.message, { text: 'Changed by the caller' });
            await expect(collection.getNewMessages()).resolves.toEqual([
                user('First'),
                assistant('First reply'),
                user('Second'),
                assistant('Second reply'),
            ]);
        });

        test.each(['rejection', 'synchronous throw'] as const)(
            'continues queued turns after a generation %s',
            async (failure) => {
                const collection = new LLMChatMessageCollection();
                const error = new Error('Generation failed');
                const failed = collection.enqueueMessage(user('Failed'), () => {
                    if (failure === 'synchronous throw') {
                        throw error;
                    }
                    return Promise.reject(error);
                });
                const recovered = collection.enqueueMessage(user('Continue'), () =>
                    Promise.resolve({ message: assistant('Recovered') }),
                );

                await expect(failed).rejects.toBe(error);
                await expect(recovered).resolves.toEqual({ message: assistant('Recovered') });
                await expect(collection.getNewMessages()).resolves.toEqual([
                    user('Failed'),
                    user('Continue'),
                    assistant('Recovered'),
                ]);
            },
        );

        test('allows independent collections to process turns concurrently', async () => {
            const firstCollection = new LLMChatMessageCollection();
            const secondCollection = new LLMChatMessageCollection();
            const pendingResponse = Promise.withResolvers<LLMResponse>();
            const started = Promise.withResolvers<undefined>();
            const pending = firstCollection.enqueueMessage(user('First'), () => {
                started.resolve(undefined);
                return pendingResponse.promise;
            });
            await started.promise;

            await expect(
                secondCollection.enqueueMessage(user('Second'), () =>
                    Promise.resolve({ message: assistant('Second reply') }),
                ),
            ).resolves.toEqual({ message: assistant('Second reply') });
            await expect(firstCollection.getNewMessages()).resolves.toEqual([user('First')]);
            pendingResponse.resolve({ message: assistant('First reply') });
            await pending;
            await expect(firstCollection.getNewMessages()).resolves.toEqual([
                user('First'),
                assistant('First reply'),
            ]);
            await expect(secondCollection.getNewMessages()).resolves.toEqual([
                user('Second'),
                assistant('Second reply'),
            ]);
        });
    });

    describe('addMessage', () => {
        test('preserves insertion order and copies messages when they are added', async () => {
            const collection = new LLMChatMessageCollection();
            const input = { role: 'user' as const, text: 'First' };

            collection.addMessage(input);
            input.text = 'Changed by the caller';
            collection.addMessage(assistant('Reply'));
            collection.addMessage(user('Second'));

            await expect(collection.getNewMessages()).resolves.toEqual([
                user('First'),
                assistant('Reply'),
                user('Second'),
            ]);
        });
    });

    describe('getAllMessages', () => {
        test.each([undefined, null])('works without a history provider (%p)', async (provider) => {
            const collection = new LLMChatMessageCollection(provider);

            await expect(collection.getAllMessages()).resolves.toEqual([]);
            collection.addMessage(user('New'));
            await expect(collection.getAllMessages()).resolves.toEqual([user('New')]);
        });

        test('loads history lazily, shares overlapping reads, and caches the result', async () => {
            const history = Promise.withResolvers<readonly LLMMessage[]>();
            const loadStarted = Promise.withResolvers<undefined>();
            const messageProvider = jest.fn(() => {
                loadStarted.resolve(undefined);
                return history.promise;
            });
            const collection = new LLMChatMessageCollection(messageProvider);
            collection.addMessage(user('New'));

            await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);
            expect(messageProvider).not.toHaveBeenCalled();
            const firstRead = collection.getAllMessages();
            const secondRead = collection.getAllMessages();
            await loadStarted.promise;
            collection.addMessage(assistant('Added while loading'));
            expect(messageProvider).toHaveBeenCalledTimes(1);

            const oldMessages = [user('Old'), assistant('Old reply')];
            history.resolve(oldMessages);
            const expected = [...oldMessages, user('New'), assistant('Added while loading')];
            await expect(Promise.all([firstRead, secondRead])).resolves.toEqual([
                expected,
                expected,
            ]);
            await expect(collection.getAllMessages()).resolves.toEqual(expected);
            await expect(collection.getNewMessages()).resolves.toEqual([
                user('New'),
                assistant('Added while loading'),
            ]);
            expect(messageProvider).toHaveBeenCalledTimes(1);
        });

        test.each(['rejection', 'synchronous throw'] as const)(
            'retries a shared failed history load after a provider %s without losing new messages',
            async (failure) => {
                const error = new Error('History unavailable');
                const messageProvider = jest
                    .fn<() => Promise<readonly LLMMessage[]>>()
                    .mockImplementationOnce(() => {
                        if (failure === 'synchronous throw') {
                            throw error;
                        }
                        return Promise.reject(error);
                    })
                    .mockResolvedValueOnce([user('Old')]);
                const collection = new LLMChatMessageCollection(messageProvider);
                collection.addMessage(user('New'));

                await expect(
                    Promise.all([collection.getAllMessages(), collection.getAllMessages()]),
                ).rejects.toBe(error);
                expect(messageProvider).toHaveBeenCalledTimes(1);
                await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);

                await expect(collection.getAllMessages()).resolves.toEqual([
                    user('Old'),
                    user('New'),
                ]);
                expect(messageProvider).toHaveBeenCalledTimes(2);
            },
        );

        test('owns a snapshot of provider history and returns independent arrays and messages', async () => {
            const oldMessage = { role: 'user' as const, text: 'Old' };
            const history = [oldMessage];
            const collection = new LLMChatMessageCollection(() => Promise.resolve(history));
            collection.addMessage(assistant('New reply'));
            const messages = await collection.getAllMessages();

            oldMessage.text = 'Changed by the provider';
            history.length = 0;
            for (const message of messages) {
                Object.assign(message, { text: 'Changed by the reader' });
            }
            Object.assign(messages, { length: 0 });

            await expect(collection.getAllMessages()).resolves.toEqual([
                user('Old'),
                assistant('New reply'),
            ]);
        });
    });

    describe('getNewMessages', () => {
        test('returns only new messages without invoking the history provider', async () => {
            const messageProvider = jest
                .fn<() => Promise<readonly LLMMessage[]>>()
                .mockResolvedValue([user('Old')]);
            const collection = new LLMChatMessageCollection(messageProvider);

            await expect(collection.getNewMessages()).resolves.toEqual([]);
            collection.addMessage(user('New'));
            await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);
            expect(messageProvider).not.toHaveBeenCalled();

            await collection.getAllMessages();
            await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);
        });

        test('returns copies of message arrays and objects', async () => {
            const collection = new LLMChatMessageCollection();
            collection.addMessage(user('New'));
            const messages = await collection.getNewMessages();

            for (const message of messages) {
                Object.assign(message, { text: 'Changed' });
            }
            Object.assign(messages, { length: 0 });

            await expect(collection.getNewMessages()).resolves.toEqual([user('New')]);
        });
    });
});
