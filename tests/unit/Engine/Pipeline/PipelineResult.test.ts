import { describe, expect, test } from '@jest/globals';

import type { Story } from '../../../../src/Contracts/Domain/Story/Story.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import type { PipelineOperationContext } from '../../../../src/Engine/Pipeline/PipelineOperationContext.js';
import type { PipelineOperationResult } from '../../../../src/Engine/Pipeline/PipelineOperationResult.js';
import {
    addOperationResultToPipelineResult,
    createPipelineResult,
    type PipelineResult,
} from '../../../../src/Engine/Pipeline/PipelineResult.js';
import { createTestLogger } from '../../../helper/Logger/createTestLogger.js';

const createStory = (): Readonly<Story> =>
    Object.freeze({
        id: 42,
        contextId: createId('context-one'),
        status: 'new',
        description: null,
        genre: null,
        narrativeStyle: null,
        plannedStart: null,
        plannedTarget: null,
        currentChapterId: null,
        storyBarrierAt: null,
    });

const createResult = (): PipelineResult => ({
    updatedStory: Object.freeze({ description: 'Earlier description' }),
    outboundMessages: Object.freeze([
        { content: 'Earlier reply', contextId: createId('context-one') },
    ]),
    internalMessages: Object.freeze([
        {
            type: 'internal',
            messageContextId: createId('internal-message-one'),
            contextId: createId('context-one'),
            userId: createId('user-one'),
            content: 'Earlier internal message',
            locale: createLocale('en'),
            createdAt: new Date('2026-01-01T00:00:00Z'),
        },
    ] as const),
    llmConversationMessages: Object.freeze([
        {
            role: 'user',
            text: 'Earlier input',
            conversationType: 'narration',
            createdAt: new Date('2026-01-01T00:00:00Z'),
            storyId: 42,
        },
    ]),
    characters: Object.freeze([
        { name: 'Ada', description: 'A traveler.', userId: null, storyId: 42 },
    ]),
    places: Object.freeze([{ name: 'Harbor', description: 'A busy port.', storyId: 42 }]),
    chapters: Object.freeze([
        {
            number: 1,
            name: 'Arrival',
            description: 'Arrive at the port.',
            plannedStart: 'At sea.',
            plannedTarget: 'Reach shore.',
            actionsLog: null,
            isComplete: false,
            storyId: 42,
        },
    ]),
});

const createOperationContext = (result: PipelineResult): PipelineOperationContext => ({
    story: { ...createStory(), ...result.updatedStory },
    messages: [],
    messagesInternal: [],
    messagesBehindBarrier: [],
    locale: createLocale('cs-CZ'),
    logger: createTestLogger(),
});

describe('createPipelineResult', () => {
    test('creates independent empty results', () => {
        const result = createPipelineResult();
        const other = createPipelineResult();

        expect(result).toEqual({
            updatedStory: {},
            outboundMessages: [],
            internalMessages: [],
            llmConversationMessages: [],
            characters: [],
            places: [],
            chapters: [],
        });
        expect(result).not.toBe(other);
        expect(result.updatedStory).not.toBe(other.updatedStory);
        expect(result.outboundMessages).not.toBe(other.outboundMessages);
        expect(result.internalMessages).not.toBe(other.internalMessages);
        expect(result.llmConversationMessages).not.toBe(other.llmConversationMessages);
        expect(result.characters).not.toBe(other.characters);
        expect(result.places).not.toBe(other.places);
        expect(result.chapters).not.toBe(other.chapters);
    });
});

describe('addOperationResultToPipelineResult', () => {
    test('keeps the story patch empty when operations return no story changes', () => {
        const context = createOperationContext(createPipelineResult());
        const first = addOperationResultToPipelineResult(
            createPipelineResult(),
            { stopProcessing: false, outboundMessages: [{ content: 'Reply' }] },
            context,
        );
        const result = addOperationResultToPipelineResult(
            first,
            { stopProcessing: false, storyChanges: {} },
            context,
        );

        expect(result.updatedStory).toEqual({});
        expect(result.outboundMessages).toEqual([
            { content: 'Reply', contextId: context.story.contextId },
        ]);
    });

    test('merges all changes in order into a new result without changing either input', () => {
        const previous = Object.freeze(createResult());
        const internalMessages = Object.freeze(['Next internal message', '']);
        const operation = Object.freeze<PipelineOperationResult>({
            stopProcessing: false,
            storyChanges: { status: 'closed', currentChapterId: 7 },
            outboundMessages: [{ content: 'Next reply' }],
            internalMessages,
            llmConversationMessages: [
                {
                    role: 'assistant',
                    text: 'Next response',
                    conversationType: 'narration',
                    createdAt: new Date('2026-01-01T00:00:01Z'),
                },
            ],
            characters: [{ id: 0, name: 'Bram', description: 'A guide.', userId: null }],
            places: [{ name: 'Forest', description: 'Old trees.' }],
            chapters: [
                {
                    id: 7,
                    number: 2,
                    name: 'Journey',
                    description: 'Travel through the forest.',
                    plannedStart: 'At shore.',
                    plannedTarget: 'Find a path.',
                    actionsLog: null,
                    isComplete: false,
                },
            ],
        });
        const previousSnapshot = globalThis.structuredClone(previous);
        const operationSnapshot = globalThis.structuredClone(operation);

        const context = createOperationContext(previous);
        const startedAt = Date.now();
        const result = addOperationResultToPipelineResult(previous, operation, context);

        expect(result).toEqual({
            updatedStory: { ...previous.updatedStory, status: 'closed', currentChapterId: 7 },
            internalMessages: [
                ...previous.internalMessages,
                ...internalMessages.map((content) => ({
                    type: 'internal',
                    messageContextId: expect.stringMatching(
                        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
                    ),
                    contextId: context.story.contextId,
                    userId: createId('internal'),
                    content,
                    locale: context.locale,
                    createdAt: expect.any(Date),
                })),
            ],
            outboundMessages: [
                ...previous.outboundMessages,
                { content: 'Next reply', contextId: createId('context-one') },
            ],
            llmConversationMessages: [
                ...previous.llmConversationMessages,
                {
                    role: 'assistant',
                    text: 'Next response',
                    conversationType: 'narration',
                    createdAt: new Date('2026-01-01T00:00:01Z'),
                    storyId: 42,
                },
            ],
            characters: [
                ...previous.characters,
                { id: 0, name: 'Bram', description: 'A guide.', userId: null, storyId: 42 },
            ],
            places: [
                ...previous.places,
                { name: 'Forest', description: 'Old trees.', storyId: 42 },
            ],
            chapters: [
                ...previous.chapters,
                {
                    id: 7,
                    number: 2,
                    name: 'Journey',
                    description: 'Travel through the forest.',
                    plannedStart: 'At shore.',
                    plannedTarget: 'Find a path.',
                    actionsLog: null,
                    isComplete: false,
                    storyId: 42,
                },
            ],
        });
        expect(result).not.toBe(previous);
        expect(result.internalMessages).not.toBe(previous.internalMessages);
        const newMessages = result.internalMessages.slice(previous.internalMessages.length);
        expect(new Set(newMessages.map((message) => message.messageContextId)).size).toBe(2);
        for (const message of newMessages) {
            expect(message.createdAt.getTime()).toBeGreaterThanOrEqual(startedAt);
            expect(message.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
        }
        expect(previous).toEqual(previousSnapshot);
        expect(operation).toEqual(operationSnapshot);
    });

    test.each([false, true])(
        'returns new containers when the operation has no changes (explicit empty collections: %p)',
        (explicitEmpty) => {
            const previous = Object.freeze(createResult());
            const operation: PipelineOperationResult = explicitEmpty
                ? {
                      stopProcessing: false,
                      storyChanges: {},
                      outboundMessages: [],
                      internalMessages: [],
                      llmConversationMessages: [],
                      characters: [],
                      places: [],
                      chapters: [],
                  }
                : { stopProcessing: false };

            const result = addOperationResultToPipelineResult(previous, operation, {
                ...createOperationContext(previous),
                locale: undefined,
            });

            expect(result).toEqual(previous);
            expect(result).not.toBe(previous);
            expect(result.updatedStory).not.toBe(previous.updatedStory);
            expect(result.outboundMessages).not.toBe(previous.outboundMessages);
            expect(result.internalMessages).not.toBe(previous.internalMessages);
            expect(result.llmConversationMessages).not.toBe(previous.llmConversationMessages);
            expect(result.characters).not.toBe(previous.characters);
            expect(result.places).not.toBe(previous.places);
            expect(result.chapters).not.toBe(previous.chapters);
        },
    );

    test('requires an operation locale when generating internal messages', () => {
        const previous = createResult();
        const context = { ...createOperationContext(previous), locale: undefined };

        expect(() =>
            addOperationResultToPipelineResult(
                previous,
                { stopProcessing: false, internalMessages: ['Internal message'] },
                context,
            ),
        ).toThrow('Cannot create internal messages without an operation locale');
    });
});
