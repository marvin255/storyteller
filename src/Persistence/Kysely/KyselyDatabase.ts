import type { CHAPTER_TABLE, ChapterTable } from './Chapter/KyselyChapter.js';
import type { CHARACTER_TABLE, CharacterTable } from './Character/KyselyCharacter.js';
import type {
    LLM_CONVERSATION_MESSAGE_TABLE,
    LLMConversationMessageTable,
} from './LLMConversationMessage/KyselyLLMConversationMessage.js';
import type {
    LOGGED_IO_MESSAGE_TABLE,
    LoggedIOMessageTable,
} from './LoggedIOMessage/KyselyLoggedIOMessage.js';
import type { PLACE_TABLE, PlaceTable } from './Place/KyselyPlace.js';
import type { STORY_TABLE, StoryTable } from './Story/KyselyStory.js';

export interface KyselyDatabase {
    [CHAPTER_TABLE]: ChapterTable;
    [CHARACTER_TABLE]: CharacterTable;
    [PLACE_TABLE]: PlaceTable;
    [STORY_TABLE]: StoryTable;
    [LOGGED_IO_MESSAGE_TABLE]: LoggedIOMessageTable;
    [LLM_CONVERSATION_MESSAGE_TABLE]: LLMConversationMessageTable;
}
