import type { LLMMessage } from '../../LLM/LLMMessage.js';
import type { Story } from '../Story/Story.js';

/** A persisted LLM message belonging to a story's conversation. */
export interface LLMConversationMessage extends LLMMessage {
    /** Database row identifier. */
    id: number;
    storyId: Story['id'];
    /** Label identifying the conversation within the story. */
    conversationType: string;
    createdAt: Date;
}
