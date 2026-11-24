import type { Chapter } from '../../Contracts/Domain/Chapter/Chapter.js';
import type { Character } from '../../Contracts/Domain/Character/Character.js';
import type { LLMConversationMessage } from '../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import type { Place } from '../../Contracts/Domain/Place/Place.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';
import type { PipelineOperationResult } from './PipelineOperationResult.js';

/** Accumulated story changes, messages, and entities produced by the pipeline. */
export interface PipelineResult {
    readonly updatedStory: Readonly<Story>;
    readonly outboundMessages: readonly Readonly<Omit<IOMessageOutbound, 'messageLocalId'>>[];
    readonly llmConversationMessages: readonly Readonly<Omit<LLMConversationMessage, 'id'>>[];
    readonly characters: readonly Readonly<Omit<Character, 'id'> | Character>[];
    readonly places: readonly Readonly<Omit<Place, 'id'> | Place>[];
    readonly chapters: readonly Readonly<Omit<Chapter, 'id'> | Chapter>[];
}

/** Creates an empty pipeline result for the story without changing the original story. */
export function createPipelineResult(story: Readonly<Story>): Readonly<PipelineResult> {
    return {
        updatedStory: { ...story },
        outboundMessages: [],
        llmConversationMessages: [],
        characters: [],
        places: [],
        chapters: [],
    };
}

/** Returns a new readonly result with the operation's changes, leaving both inputs unchanged. */
export function addOperationResultToPipelineResult(
    pipelineResult: Readonly<PipelineResult>,
    operationResult: PipelineOperationResult,
): Readonly<PipelineResult> {
    const story = pipelineResult.updatedStory;
    return {
        updatedStory: { ...story, ...operationResult.storyChanges },
        outboundMessages: [
            ...pipelineResult.outboundMessages,
            ...(operationResult.outboundMessages ?? []).map((message) => ({
                ...message,
                contextId: story.contextId,
            })),
        ],
        llmConversationMessages: [
            ...pipelineResult.llmConversationMessages,
            ...(operationResult.llmConversationMessages ?? []).map((message) => ({
                ...message,
                storyId: story.id,
            })),
        ],
        characters: [
            ...pipelineResult.characters,
            ...(operationResult.characters ?? []).map((character) => ({
                ...character,
                storyId: story.id,
            })),
        ],
        places: [
            ...pipelineResult.places,
            ...(operationResult.places ?? []).map((place) => ({
                ...place,
                storyId: story.id,
            })),
        ],
        chapters: [
            ...pipelineResult.chapters,
            ...(operationResult.chapters ?? []).map((chapter) => ({
                ...chapter,
                storyId: story.id,
            })),
        ],
    };
}
