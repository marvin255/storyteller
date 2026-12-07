import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { Logger } from '../../Contracts/Logger/Logger.js';
import type { Locale } from '../../Contracts/Shared/Locale.js';

/**
 * Represents the context in which a pipeline operation is executed.
 */
export interface PipelineOperationContext {
    /** The current state of the story being processed. */
    readonly story: Readonly<Story>;
    /** The internal messages, which are not subject to the story barrier. */
    readonly messagesInternal: readonly Readonly<LoggedIOMessage>[];
    /** The inbound messages at or after the story barrier. */
    readonly messages: readonly Readonly<LoggedIOMessage>[];
    /** The inbound messages created before the story barrier. */
    readonly messagesBehindBarrier: readonly Readonly<LoggedIOMessage>[];
    /** The logger instance that might contain additional predefined logging information. */
    readonly logger: Logger;
    /** The locale for the current interaction, if it's not set, use default. */
    readonly locale?: Locale | undefined;
}
