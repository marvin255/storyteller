import { describe, expect, test } from '@jest/globals';

import {
    convertToIOMessageInbound,
    convertToIOMessageOutbound,
    type LoggedIOMessage,
} from '../../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';

const createMessage = (type: LoggedIOMessage['type']): LoggedIOMessage => ({
    id: 42,
    messageContextId: createId('external-message'),
    contextId: createId('context'),
    userId: createId('user'),
    storyId: null,
    type,
    content: 'A message.\nPříběh.',
    locale: createLocale('cs-CZ'),
    status: 'pending',
    statusReason: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
});

describe('convertToIOMessageInbound', () => {
    test.each(['inbound', 'internal'] as const)('converts a %s log without changing it', (type) => {
        const message = createMessage(type);
        const original = { ...message };

        const converted = convertToIOMessageInbound(message);

        expect(converted).toEqual({
            type,
            messageContextId: message.messageContextId,
            contextId: message.contextId,
            userId: message.userId,
            content: message.content,
            locale: message.locale,
            createdAt: message.createdAt,
        });
        expect(converted).not.toBe(message);
        expect(message).toEqual(original);
    });

    test.each(['outbound', 'invalid', null, undefined])('rejects type %p', (type) => {
        const message = { ...createMessage('inbound'), type } as unknown as LoggedIOMessage;

        expect(() => convertToIOMessageInbound(message)).toThrow(
            `Cannot convert to IOMessageInbound: expected type "inbound" or "internal", received "${String(type)}"`,
        );
    });

    test('rejects empty messageContextId', () => {
        const message = { ...createMessage('inbound'), messageContextId: null };

        expect(() => convertToIOMessageInbound(message)).toThrow(
            `Cannot convert to IOMessageInbound: messageContextId is null`,
        );
    });

    test('rejects empty userId', () => {
        const message = { ...createMessage('inbound'), userId: null };

        expect(() => convertToIOMessageInbound(message)).toThrow(
            `Cannot convert to IOMessageInbound: userId is null`,
        );
    });

    test('preserves empty content', () => {
        expect(
            convertToIOMessageInbound({ ...createMessage('inbound'), content: '' }).content,
        ).toBe('');
    });

    test('rejects a missing locale', () => {
        const message = { ...createMessage('inbound'), locale: null };

        expect(() => convertToIOMessageInbound(message)).toThrow(
            'Cannot convert to IOMessageInbound: locale is null',
        );
    });
});

describe('convertToIOMessageOutbound', () => {
    test('uses the row ID as messageLocalId and returns only outbound fields', () => {
        const message = {
            ...createMessage('outbound'),
            messageContextId: null,
            userId: null,
            locale: null,
        };
        const original = { ...message };

        const converted = convertToIOMessageOutbound(message);

        expect(converted).toEqual({
            messageLocalId: createId(42),
            contextId: message.contextId,
            content: message.content,
        });
        expect(converted).not.toBe(message);
        expect(message).toEqual(original);
    });

    test.each(['inbound', 'internal', 'invalid', null, undefined])('rejects type %p', (type) => {
        const message = { ...createMessage('outbound'), type } as unknown as LoggedIOMessage;

        expect(() => convertToIOMessageOutbound(message)).toThrow(
            `Cannot convert to IOMessageOutbound: expected type "outbound", received "${String(type)}"`,
        );
    });

    test('checks direction before required fields', () => {
        const message = { type: 'inbound' } as LoggedIOMessage;

        expect(() => convertToIOMessageOutbound(message)).toThrow('expected type "outbound"');
    });

    test('preserves empty content and accepts a zero row ID', () => {
        expect(
            convertToIOMessageOutbound({ ...createMessage('outbound'), id: 0, content: '' }),
        ).toEqual({
            messageLocalId: createId(0),
            contextId: createId('context'),
            content: '',
        });
    });
});
