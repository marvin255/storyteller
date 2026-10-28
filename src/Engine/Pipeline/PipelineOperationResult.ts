import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';

/** An outbound message before persistence assigns its local ID. */
type PipelineOperationMessage = Omit<IOMessageOutbound, 'messageLocalId' | 'contextId'>;

/**
 * Represents the result of a pipeline operation, including any changes that should be added to the DB or sent to the user.
 */
export interface PipelineOperationResult {
    /** Indicates whether the pipeline should stop processing further operations. */
    readonly stopProcessing: boolean;
    /** Optional changes to the story resulting from the operation. */
    readonly storyChanges?: Readonly<Omit<Partial<Story>, 'id'>>;
    /** Outbound messages; local IDs are assigned after persistence. */
    readonly newMessages?: readonly Readonly<PipelineOperationMessage>[];
}
