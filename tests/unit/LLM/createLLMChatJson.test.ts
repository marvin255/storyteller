import { describe, expect, jest, test } from '@jest/globals';
import { z } from 'zod';

import type { LLMChat } from '../../../src/Contracts/LLM/LLMChat.js';
import type { LLMClient } from '../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../src/Contracts/LLM/LLMMessage.js';
import { createLLMChatJson } from '../../../src/LLM/createLLMChatJson.js';

const generateJson: LLMClient['generateJson'] = () =>
    Promise.reject(new Error('Unexpected JSON generation.'));

describe('createLLMChatJson', () => {
    test('infers the JSON type from the schema and supports the existing text chat interface', async () => {
        const schema = z.object({ narration: z.string(), choices: z.array(z.string()) });
        const json = { narration: 'You enter the forest.', choices: ['Explore', 'Leave'] };
        const jsonMessage = { role: 'assistant', text: JSON.stringify(json) } as const;
        const textMessage = { role: 'assistant', text: 'A text reply' } as const;
        const history: LLMMessage[] = [{ role: 'user', text: 'Start a story.' }];
        const messageProvider = jest.fn<() => Promise<LLMMessage[]>>().mockResolvedValue(history);
        const generateText = jest
            .fn<LLMClient['generateText']>()
            .mockResolvedValue({ message: textMessage });
        const client: LLMClient = { generateText, generateJson };
        const jsonGeneration = jest
            .spyOn(client, 'generateJson')
            .mockResolvedValue({ message: jsonMessage, json });

        const chat = createLLMChatJson({
            client,
            schema,
            instructions: 'Tell a story.',
            messageProvider,
        });

        expect(messageProvider).not.toHaveBeenCalled();
        expect(jsonGeneration).not.toHaveBeenCalled();
        const jsonInput = { role: 'user', text: 'Enter the forest.' } as const;
        const reply = await chat.newMessageJson(jsonInput);
        const narration: string = reply.json.narration;
        const choices: string[] = reply.json.choices;

        expect(reply).toEqual({ ...jsonMessage, json });
        expect(narration).toBe(json.narration);
        expect(choices).toEqual(json.choices);
        expect(jsonGeneration).toHaveBeenCalledWith({
            instructions: 'Tell a story.',
            messages: [...history, jsonInput],
            schema,
        });
        expect(generateText).not.toHaveBeenCalled();

        const textChat: LLMChat = chat;
        const textInput = { role: 'user', text: 'Summarize.' } as const;
        const textReply = await textChat.newMessage(textInput);
        expect(textReply).toEqual(textMessage);
        // @ts-expect-error The inherited text method still returns a plain assistant message.
        expect(textReply.json).toBeUndefined();
        expect(generateText).toHaveBeenCalledWith({
            instructions: 'Tell a story.',
            messages: [...history, jsonInput, jsonMessage, textInput],
        });
        await expect(chat.getAllMessages()).resolves.toEqual([
            ...history,
            jsonInput,
            jsonMessage,
            textInput,
            textMessage,
        ]);
        await expect(chat.getNewMessages()).resolves.toEqual([
            jsonInput,
            jsonMessage,
            textInput,
            textMessage,
        ]);
        expect(messageProvider).toHaveBeenCalledTimes(1);
    });

    test('creates independent chats when reusing the same JSON config', async () => {
        const schema = z.object({ narration: z.string() });
        const json = { narration: 'The forest grows darker.' };
        const message = { role: 'assistant', text: JSON.stringify(json) } as const;
        const client: LLMClient = {
            generateText: jest.fn<LLMClient['generateText']>(),
            generateJson,
        };
        jest.spyOn(client, 'generateJson').mockResolvedValue({ message, json });
        const config = { client, schema };

        const first = createLLMChatJson(config);
        const second = createLLMChatJson(config);
        const input = { role: 'user', text: 'Continue.' } as const;
        await first.newMessageJson(input);

        await expect(first.getAllMessages()).resolves.toEqual([input, message]);
        await expect(second.getAllMessages()).resolves.toEqual([]);
        await expect(second.getNewMessages()).resolves.toEqual([]);
    });
});
