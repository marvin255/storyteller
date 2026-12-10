import { z } from 'zod';

import { ChapterRepository } from '../../../Contracts/Domain/Chapter/ChapterRepository.js';
import { LLMConversationMessageRepository } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { InternalMessageCodes } from '../../../Contracts/Engine/InternalMessageCodes.js';
import type { LLMChatConfigJson, LLMChatJson } from '../../../Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../Contracts/LLM/LLMClient.js';
import type { EntityManager } from '../../../Contracts/Persistence/EntityManager.js';
import type { Prompt } from '../../../Contracts/Prompt/Prompt.js';
import { PromptCodes } from '../../../Contracts/Prompt/PromptCodes.js';
import type { PromptFactory } from '../../../Contracts/Prompt/PropmptFactory.js';
import type { Locale } from '../../../Contracts/Shared/Locale.js';
import type { PipelineOperation } from '../PipelineOperation.js';
import type { PipelineOperationContext } from '../PipelineOperationContext.js';
import type { PipelineOperationResult } from '../PipelineOperationResult.js';

const CONVERSATION_TYPE = 'SelectStoryChapterOperation';
const PROMPT_INITIAL = 'select_story_chapter_1_new_story_message';

const chapterMessageSchema = z.object({
    message: z
        .string()
        .trim()
        .min(1)
        .describe(
            "User-facing opening narration in the user's language. Introduce the story " +
                'and chapter for the first chapter, or only the chapter for later chapters. ' +
                'End with an opportunity for the user to act.',
        ),
});

type ChapterMessage = z.infer<typeof chapterMessageSchema>;

/** Selects the first incomplete chapter and generates its opening in a chapter-specific chat. */
export class SelectStoryChapterOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: (
            config: LLMChatConfigJson<ChapterMessage>,
        ) => LLMChatJson<ChapterMessage>,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    /** Opens a chapter when an in-progress story has none selected, then requests a pipeline rerun. */
    async run(context: PipelineOperationContext): Promise<PipelineOperationResult> {
        if (context.story.status !== 'in-progress' || context.story.currentChapterId !== null) {
            return { stopProcessing: false };
        }

        const repo = await this.entityManager.getRepository(ChapterRepository);
        const nextChapter = await repo.findFirstIncompleteChapter(context.story.id);

        if (nextChapter === null) {
            return { stopProcessing: false };
        }

        const previousChapter = await repo.findLastCompleteChapter(context.story.id);
        const conversationId = `${CONVERSATION_TYPE}_${String(nextChapter.number)}`;
        const chat = await this.createLLMChatForStory(context, conversationId);
        const prompt = await this.promptFactory.createPrompt(
            PROMPT_INITIAL,
            {
                story: context.story,
                chapter: nextChapter,
                isFirstChapter: nextChapter.number === 1,
                previousChapter,
            },
            context.locale,
        );
        const { json: message } = await chat.newMessageJson({
            role: 'user',
            text: prompt.text,
        });

        return {
            stopProcessing: true,
            storyChanges: {
                currentChapterId: nextChapter.id,
            },
            outboundMessages: [{ content: message.message }],
            llmConversationMessages: (await chat.getNewMessages()).map((message) => ({
                ...message,
                conversationType: conversationId,
                createdAt: new Date(),
            })),
            internalMessages: [InternalMessageCodes.rerunPipeline],
        };
    }

    private async createLLMChatForStory(
        context: PipelineOperationContext,
        conversationId: string,
    ): Promise<LLMChatJson<ChapterMessage>> {
        const conversationRepo = await this.entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        return this.llmChatProvider({
            client: this.client,
            schema: chapterMessageSchema,
            instructions: (await this.createInstructions(context.locale)).text,
            messageProvider: () =>
                conversationRepo.getMessagesByStoryAndType(context.story.id, conversationId),
        });
    }

    private async createInstructions(locale: Locale | undefined): Promise<Prompt> {
        return this.promptFactory.createPrompt(PromptCodes.defaultInstructions, {}, locale);
    }
}
