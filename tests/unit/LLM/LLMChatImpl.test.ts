import { describe, expect, jest, test } from '@jest/globals';

import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import { LLMChatImpl } from '../../../src/LLM/LLMChatImpl.js';
import { LLMChatMessageCollection } from '../../../src/LLM/LLMChatMessageCollection.js';

const user = (text: string): LLMMessage<'user'> => ({ role: 'user', text });
const assistant = (text: string): LLMMessage<'assistant'> => ({ role: 'assistant', text });

const createHarness = (instructions?: string | null) => {
    const history = [user('Earlier'), assistant('Earlier reply')];
    const messageProvider = jest
        .fn<() => Promise<readonly LLMMessage[]>>()
        .mockResolvedValue(history);
    const messages = new LLMChatMessageCollection(messageProvider);
    const reply = assistant('A text reply');
    const generateText = jest.fn<LLMClient['generateText']>().mockResolvedValue({ message: reply });
    const client: LLMClient = {
        generateText,
        generateJson: () => Promise.reject(new Error('Unexpected JSON generation.')),
    };
    const generateJson = jest.spyOn(client, 'generateJson');
    const chat = new LLMChatImpl({ client, instructions }, messages);

    return { chat, messages, history, messageProvider, reply, generateText, generateJson };
};

describe('LLMChatImpl', () => {
    describe('newMessage', () => {
        test.each(['Tell a story.', null, undefined])(
            'generates a text reply with collection history and instructions %p',
            async (instructions) => {
                const h = createHarness(instructions);
                const input = user('Continue');

                await expect(h.chat.newMessage(input)).resolves.toEqual(h.reply);

                expect(h.generateText).toHaveBeenCalledTimes(1);
                expect(h.generateText).toHaveBeenCalledWith({
                    instructions,
                    messages: [...h.history, input],
                });
                expect(h.generateJson).not.toHaveBeenCalled();
                await expect(h.messages.getNewMessages()).resolves.toEqual([input, h.reply]);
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
