import type { LLMMessage } from '../../LLM/LLMMessage.js';
import type { Story } from '../Story/Story.js';

/** A persisted LLM message belonging to a story's conversation. */
export interface LLMConversationMessage extends LLMMessage {
    /** Unique identifier for this message. */
    id: number;
    /** Identifier of the story this message belongs to. */
    storyId: Story['id'];
    /** Conversation label within the story. */
    conversationType: string;
    /** When the message was created. */
    createdAt: Date;
}
