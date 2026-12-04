import type { Chapter } from '../../Contracts/Domain/Chapter/Chapter.js';
import type { Character } from '../../Contracts/Domain/Character/Character.js';
import type { LLMConversationMessage } from '../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import type { Place } from '../../Contracts/Domain/Place/Place.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';

/** A new or existing entity whose story ID is supplied by the pipeline. */
type StoryEntityChange<T> = Readonly<Omit<T, 'id' | 'storyId'> | Omit<T, 'storyId'>>;

type StoryChanges = Readonly<Omit<Partial<Story>, 'id' | 'contextId'>>;
type OutboundMessage = Readonly<Omit<IOMessageOutbound, 'messageLocalId' | 'contextId'>>;
type ConversationMessage = Readonly<Omit<LLMConversationMessage, 'id' | 'storyId'>>;

/**
 * Represents the result of a pipeline operation, including any changes that should be added to the DB or sent to the user.
 */
export interface PipelineOperationResult {
    /** Indicates whether the pipeline should stop processing further operations. */
    readonly stopProcessing: boolean;
    /** Chapters to create (without an ID) or update (with an ID) for the current story. */
    readonly chapters?: readonly StoryEntityChange<Chapter>[];
    /** Characters to create (without an ID) or update (with an ID) for the current story. */
    readonly characters?: readonly StoryEntityChange<Character>[];
    /** Places to create (without an ID) or update (with an ID) for the current story. */
    readonly places?: readonly StoryEntityChange<Place>[];
    /** Optional changes to the story resulting from the operation. */
    readonly storyChanges?: StoryChanges;
    /** Outbound messages; local IDs are assigned after persistence. */
    readonly outboundMessages?: readonly OutboundMessage[];
    /** Internal message contents produced by the operation. */
    readonly internalMessages?: readonly IOMessageInbound['content'][];
    /** LLM conversation messages to persist for the current story. */
    readonly llmConversationMessages?: readonly ConversationMessage[];
}
