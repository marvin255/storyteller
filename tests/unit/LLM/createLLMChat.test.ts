import { describe, expect, jest, test } from '@jest/globals';

import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import { createLLMChat } from '../../../src/LLM/createLLMChat.js';

const generateJson: LLMClient['generateJson'] = () =>
    Promise.reject(new Error('Unexpected JSON generation.'));

describe('createLLMChat', () => {
    test('creates a usable chat with the configured client, instructions, and history provider', async () => {
        const history: LLMMessage[] = [
            { role: 'user', text: 'Start a story.' },
            { role: 'assistant', text: 'Once upon a time...' },
        ];
        const message = { role: 'user', text: 'Continue.' } as const;
        const reply = { role: 'assistant', text: 'The story continues.' } as const;
        const messageProvider = jest.fn<() => Promise<LLMMessage[]>>().mockResolvedValue(history);
        const generateText = jest
            .fn<LLMClient['generateText']>()
            .mockResolvedValue({ message: reply });

        const chat = createLLMChat({
            client: { generateText, generateJson },
            instructions: 'Tell a story.',
            messageProvider,
        });

        expect(messageProvider).not.toHaveBeenCalled();
        expect(generateText).not.toHaveBeenCalled();
        await expect(chat.newMessage(message)).resolves.toEqual(reply);

        expect(generateText).toHaveBeenCalledWith({
            instructions: 'Tell a story.',
            messages: [...history, message],
        });
        expect(messageProvider).toHaveBeenCalledTimes(1);
        await expect(chat.getAllMessages()).resolves.toEqual([...history, message, reply]);
        await expect(chat.getNewMessages()).resolves.toEqual([message, reply]);
    });

    test('creates independent chats when reusing the same config', async () => {
        const message = { role: 'user', text: 'Hello!' } as const;
        const reply = { role: 'assistant', text: 'Hi!' } as const;
        const generateText = jest
            .fn<LLMClient['generateText']>()
            .mockResolvedValue({ message: reply });
        const config = { client: { generateText, generateJson } };

        const first = createLLMChat(config);
        const second = createLLMChat(config);
        await first.newMessage(message);

        await expect(first.getAllMessages()).resolves.toEqual([message, reply]);
        await expect(second.getAllMessages()).resolves.toEqual([]);
        await expect(second.getNewMessages()).resolves.toEqual([]);
    });
});
