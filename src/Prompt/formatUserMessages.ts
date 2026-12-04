import { formatUserMessage } from './formatUserMessage.js';

/** Formats user messages as a Markdown list of untrusted_text blocks, omitting empty messages. */
export const formatUserMessages = (messages: readonly string[]): string => {
    return messages
        .map(formatUserMessage)
        .filter((message) => message.length > 0)
        .map((message) => '- ' + message.replace(/\n/g, '\n  '))
        .join('\n');
};
