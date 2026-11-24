import { describe, expect, test } from '@jest/globals';

import { createId } from '../../../../src/Contracts/Shared/Id.js';
import type { PipelineOperationResult } from '../../../../src/Engine/Pipeline/PipelineOperationResult.js';
import {
    addOperationResultToPipelineResult,
    createPipelineResult,
    type PipelineResult,
} from '../../../../src/Engine/Pipeline/PipelineResult.js';

const createResult = (): PipelineResult => ({
    updatedStory: Object.freeze({
        id: 42,
        contextId: createId('context-one'),
        status: 'new',
        currentChapterId: null,
    }),
    outboundMessages: Object.freeze([
        { content: 'Earlier reply', contextId: createId('context-one') },
    ]),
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
        { name: 'Arrival', plannedStart: 'At sea.', plannedTarget: 'Reach shore.', storyId: 42 },
    ]),
});

describe('createPipelineResult', () => {
    test('creates independent empty results for the story', () => {
        const story = createResult().updatedStory;

        const result = createPipelineResult(story);
        const other = createPipelineResult(story);

        expect(result).toEqual({
            updatedStory: story,
            outboundMessages: [],
            llmConversationMessages: [],
            characters: [],
            places: [],
            chapters: [],
        });
        expect(result.updatedStory).not.toBe(story);
        expect(result).not.toBe(other);
        expect(result.updatedStory).not.toBe(other.updatedStory);
        expect(result.outboundMessages).not.toBe(other.outboundMessages);
        expect(result.llmConversationMessages).not.toBe(other.llmConversationMessages);
        expect(result.characters).not.toBe(other.characters);
        expect(result.places).not.toBe(other.places);
        expect(result.chapters).not.toBe(other.chapters);
    });
});

describe('addOperationResultToPipelineResult', () => {
    test('merges all changes in order into a new result without changing either input', () => {
        const previous = Object.freeze(createResult());
        const operation = Object.freeze<PipelineOperationResult>({
            stopProcessing: false,
            storyChanges: { status: 'closed', currentChapterId: 7 },
            outboundMessages: [{ content: 'Next reply' }],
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
                    name: 'Journey',
                    plannedStart: 'At shore.',
                    plannedTarget: 'Find a path.',
                },
            ],
        });
        const previousSnapshot = globalThis.structuredClone(previous);
        const operationSnapshot = globalThis.structuredClone(operation);

        const result = addOperationResultToPipelineResult(previous, operation);

        expect(result).toEqual({
            updatedStory: { ...previous.updatedStory, status: 'closed', currentChapterId: 7 },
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
                    name: 'Journey',
                    plannedStart: 'At shore.',
                    plannedTarget: 'Find a path.',
                    storyId: 42,
                },
            ],
        });
        expect(result).not.toBe(previous);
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
                      llmConversationMessages: [],
                      characters: [],
                      places: [],
                      chapters: [],
                  }
                : { stopProcessing: false };

            const result = addOperationResultToPipelineResult(previous, operation);

            expect(result).toEqual(previous);
            expect(result).not.toBe(previous);
            expect(result.updatedStory).not.toBe(previous.updatedStory);
            expect(result.outboundMessages).not.toBe(previous.outboundMessages);
            expect(result.llmConversationMessages).not.toBe(previous.llmConversationMessages);
            expect(result.characters).not.toBe(previous.characters);
            expect(result.places).not.toBe(previous.places);
            expect(result.chapters).not.toBe(previous.chapters);
        },
    );
});
