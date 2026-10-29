import type { Chapter } from '../../Contracts/Domain/Chapter/Chapter.js';
import type { Character } from '../../Contracts/Domain/Character/Character.js';
import type { LLMConversationMessage } from '../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import type { Place } from '../../Contracts/Domain/Place/Place.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';

/**
 * Represents the result of a pipeline operation, including any changes that should be added to the DB or sent to the user.
 */
export interface PipelineOperationResult {
    /** Indicates whether the pipeline should stop processing further operations. */
    readonly stopProcessing: boolean;
    /** Chapters to create (without an ID) or update (with an ID) for the current story. */
    readonly chapters?: readonly Readonly<
        Omit<Chapter, 'id' | 'storyId'> | Omit<Chapter, 'storyId'>
    >[];
    /** Characters to create (without an ID) or update (with an ID) for the current story. */
    readonly characters?: readonly Readonly<
        Omit<Character, 'id' | 'storyId'> | Omit<Character, 'storyId'>
    >[];
    /** Places to create (without an ID) or update (with an ID) for the current story. */
    readonly places?: readonly Readonly<Omit<Place, 'id' | 'storyId'> | Omit<Place, 'storyId'>>[];
    /** Optional changes to the story resulting from the operation. */
    readonly storyChanges?: Readonly<Omit<Partial<Story>, 'id' | 'contextId'>>;
    /** Outbound messages; local IDs are assigned after persistence. */
    readonly outboundMessages?: readonly Readonly<
        Omit<IOMessageOutbound, 'messageLocalId' | 'contextId'>
    >[];
    /** LLM conversation messages to persist for the current story. */
    readonly llmConversationMessages?: readonly Readonly<
        Omit<LLMConversationMessage, 'id' | 'storyId'>
    >[];
}
