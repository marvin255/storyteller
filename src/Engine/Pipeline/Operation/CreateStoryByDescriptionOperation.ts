import { z } from 'zod';

import type { Chapter } from '../../../Contracts/Domain/Chapter/Chapter.js';
import type { Character } from '../../../Contracts/Domain/Character/Character.js';
import { LLMConversationMessageRepository } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { Place } from '../../../Contracts/Domain/Place/Place.js';
import { InternalMessageCodes } from '../../../Contracts/Engine/InternalMessageCodes.js';
import type { LLMChatConfigJson, LLMChatJson } from '../../../Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../Contracts/LLM/LLMClient.js';
import type { EntityManager } from '../../../Contracts/Persistence/EntityManager.js';
import { PromptCodes } from '../../../Contracts/Prompt/PromptCodes.js';
import type { PromptFactory } from '../../../Contracts/Prompt/PropmptFactory.js';
import { createId } from '../../../Contracts/Shared/Id.js';
import type { PipelineOperation } from '../PipelineOperation.js';
import type { PipelineOperationContext } from '../PipelineOperationContext.js';
import type { PipelineOperationResult } from '../PipelineOperationResult.js';

const CONVERSATION_TYPE = 'CreateStoryByDescriptionOperation';
const PROMPT_OUTLINE = 'create_story_by_description_1_outline';
const PROMPT_CHAPTERS = 'create_story_by_description_2_chapters';
const PROMPT_CHAPTER_DETAILS = 'create_story_by_description_3_chapter_details';

const namedDescriptionSchema = z.object({
    name: z.string().trim().min(1),
    description: z.string().trim().min(1),
});

const storyOutlineSchema = z.object({
    plannedStart: z
        .string()
        .trim()
        .min(1)
        .describe('Full description of the story starting point.'),
    plannedTarget: z
        .string()
        .trim()
        .min(1)
        .describe('Full description of the intended story result.'),
    playerCharacter: namedDescriptionSchema.describe('The character controlled by the user.'),
});

const chapterListSchema = z.object({
    chapters: z
        .array(
            namedDescriptionSchema.describe(
                'A planned chapter with a name and a description of its main events, ' +
                    'conflict, and narrative purpose.',
            ),
        )
        .min(1)
        .describe(
            'An ordered list of chapters that takes the story from its planned ' +
                'starting point to its intended result.',
        ),
});

/** Chapter boundaries and new entities, continuing the plan already in the conversation. */
const chapterDetailsSchema = z
    .object({
        plannedStart: z
            .string()
            .trim()
            .min(1)
            .describe(
                'Full description of the chapter starting situation, continuing from the ' +
                    'previous chapter ending or the story starting point for the first chapter.',
            ),
        plannedTarget: z
            .string()
            .trim()
            .min(1)
            .describe(
                'Full description of the intended chapter ending, reaching the story ' +
                    'result in the final chapter while leaving room for user choices.',
            ),
        characters: z
            .array(
                namedDescriptionSchema.describe(
                    'A new character with a name and full description of their background, ' +
                        'appearance, personality, motivations, and role in the story.',
                ),
            )
            .describe(
                'Characters first described in this chapter. Exclude the player character ' +
                    'and characters already described earlier; return an empty list if none.',
            ),
        places: z
            .array(
                namedDescriptionSchema.describe(
                    'A new place with a name and full description of its setting, ' +
                        'atmosphere, notable features, and role in the story.',
                ),
            )
            .describe(
                'Places first described in this chapter. Exclude places already described ' +
                    'earlier; return an empty list if none.',
            ),
    })
    .describe('The planned boundaries and newly introduced entities for the requested chapter.');

type StoryOutline = z.infer<typeof storyOutlineSchema>;

/** Generates story details and entities through one conversation with sequential schema changes. */
export class CreateStoryByDescriptionOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: <T>(config: LLMChatConfigJson<T>) => LLMChatJson<T>,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    /** Returns the completed story outline, entities, and conversation history. */
    async run(context: PipelineOperationContext): Promise<PipelineOperationResult> {
        if (context.story.status !== 'description-gathered') {
            context.logger.debug('Skipping story creation');
            return { stopProcessing: false };
        }

        const { chat: outlineChat, outline } = await this.createOutline(context);
        const { chat: chapterListChat, chapterList } = await this.createChapterList(
            context,
            outlineChat,
        );
        const {
            chat: chapterChat,
            chapters,
            characters,
            places,
        } = await this.createChapterDetails(context, chapterListChat, chapterList);
        const newMessages = await chapterChat.getNewMessages();

        context.logger.info('Story plan completed');

        return {
            stopProcessing: true,
            storyChanges: {
                status: 'in-progress',
                plannedStart: outline.plannedStart,
                plannedTarget: outline.plannedTarget,
            },
            characters: [
                { ...outline.playerCharacter, userId: createId('current_user') },
                ...characters,
            ],
            places,
            chapters,
            llmConversationMessages: newMessages.map((message) => ({
                ...message,
                conversationType: CONVERSATION_TYPE,
                createdAt: new Date(),
            })),
            internalMessages: [InternalMessageCodes.rerunPipeline],
        };
    }

    /** Step 1: plans the story boundaries and the player's character. */
    private async createOutline(context: PipelineOperationContext) {
        context.logger.info('Story outline generation started');
        const chat = await this.createConversation(context);
        const prompt = await this.promptFactory.createPrompt(
            PROMPT_OUTLINE,
            context.story,
            context.locale,
        );
        const { json: outline } = await chat.newMessageJson({
            role: 'user',
            text: prompt.text,
        });
        context.logger.info('Story outline generation completed');
        return { chat, outline };
    }

    /** Step 2: splits the story into an ordered list of named chapters. */
    private async createChapterList(
        context: PipelineOperationContext,
        previousChat: LLMChatJson<unknown>,
    ) {
        context.logger.info('Chapter list generation started');
        const prompt = await this.promptFactory.createPrompt(PROMPT_CHAPTERS, {}, context.locale);
        const chat = previousChat.withSchema(chapterListSchema);
        const { json: chapterList } = await chat.newMessageJson({
            role: 'user',
            text: prompt.text,
        });
        context.logger.info('Chapter list generation completed');
        return { chat, chapterList };
    }

    /** Step 3: plans each chapter's boundaries and collects its new characters and places. */
    private async createChapterDetails(
        context: PipelineOperationContext,
        previousChat: LLMChatJson<unknown>,
        chapterList: z.infer<typeof chapterListSchema>,
    ) {
        const chat = previousChat.withSchema(chapterDetailsSchema);
        const chapters: Omit<Chapter, 'id' | 'storyId'>[] = [];
        const characters: Omit<Character, 'id' | 'storyId'>[] = [];
        const places: Omit<Place, 'id' | 'storyId'>[] = [];
        for (const chapter of chapterList.chapters) {
            context.logger.info('Chapter details generation started');
            const prompt = await this.promptFactory.createPrompt(
                PROMPT_CHAPTER_DETAILS,
                { chapterName: chapter.name },
                context.locale,
            );
            const { json: details } = await chat.newMessageJson({
                role: 'user',
                text: prompt.text,
            });
            chapters.push({
                number: chapters.length + 1,
                name: chapter.name,
                description: chapter.description,
                plannedStart: details.plannedStart,
                plannedTarget: details.plannedTarget,
                actionsLog: null,
                isComplete: false,
            });
            for (const character of details.characters) {
                characters.push({ ...character, userId: null });
            }
            places.push(...details.places);
            context.logger.info('Chapter details generation completed');
        }
        return { chat, chapters, characters, places };
    }

    /** Creates the story conversation; schema changes keep its message collection. */
    private async createConversation(
        context: PipelineOperationContext,
    ): Promise<LLMChatJson<StoryOutline>> {
        const conversationRepo = await this.entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        const instructions = await this.promptFactory.createPrompt(
            PromptCodes.defaultInstructions,
            {},
            context.locale,
        );
        return this.llmChatProvider({
            client: this.client,
            schema: storyOutlineSchema,
            instructions: instructions.text,
            messageProvider: () =>
                conversationRepo.getMessagesByStoryAndType(context.story.id, CONVERSATION_TYPE),
        });
    }
}
