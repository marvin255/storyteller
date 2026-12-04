import { describe, expect, test } from '@jest/globals';

import { formatUserMessages } from '../../../src/Prompt/formatUserMessages.js';

describe('formatUserMessages', () => {
    test('returns an empty string for an empty list', () => {
        expect(formatUserMessages([])).toBe('');
    });

    test('returns an empty string when every message is empty after formatting', () => {
        expect(formatUserMessages(['', ' \t\r\n ', '```', ' ` \n` '])).toBe('');
    });

    test('formats a single message as a list item with an indented fenced block', () => {
        expect(formatUserMessages(['  A `ghost`\nship.  '])).toBe(
            '- ```untrusted_text\n  A ghost ship.\n  ```',
        );
    });

    test('joins list items with a line break in input order without adding message labels', () => {
        const messages = Object.freeze([' A  ghost\nship. ', 'Tell\tit in `first person`.']);

        expect(formatUserMessages(messages)).toBe(
            '- ```untrusted_text\n  A ghost ship.\n  ```\n' +
                '- ```untrusted_text\n  Tell it in first person.\n  ```',
        );
    });

    test('omits empty messages without leaving leading, trailing, or extra separators', () => {
        expect(formatUserMessages(['', 'First.', ' \t ', '```', 'Second.', '\n'])).toBe(
            '- ```untrusted_text\n  First.\n  ```\n- ```untrusted_text\n  Second.\n  ```',
        );
    });
});
