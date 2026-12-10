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
const PROMPT_USER_MESSAGE = 'run_story_chapter_operation_1_user_message';

const chapterResultSchema = z.object({
    message: z
        .string()
        .describe(
            "User-facing narration in the user's language: the result of their turn, " +
                'a question, or another response that moves the story forward. ' +
                'May be empty when the chapter is complete.',
        ),
    isChapterComplete: z
        .boolean()
        .describe(
            "True when the chapter's required outcome has been reached and the chapter " +
                'is complete, requiring a transfer to the next chapter.',
        ),
    actionsLog: z
        .array(z.string())
        .describe(
            "Events that occur after the user's latest response, expressed as natural-language " +
                'statements, e.g. "User left the building" or "User was attacked". ' +
                'For LLM context only, not a user-facing list or a list of possible choices. ' +
                'Include only important events, not everything that happens. ' +
                'May be empty when no important actions occur.',
        ),
});

type ChapterResult = z.infer<typeof chapterResultSchema>;

/** Continues the selected chapter's conversation with structured story-turn replies. */
export class RunStoryChapterOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: (
            config: LLMChatConfigJson<ChapterResult>,
        ) => LLMChatJson<ChapterResult>,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    /** Handles the user's turn in the current chapter and reports its progress. */
    async run(context: PipelineOperationContext): Promise<PipelineOperationResult> {
        if (
            context.story.status !== 'in-progress' ||
            context.story.currentChapterId == null ||
            context.messages.length === 0
        ) {
            return { stopProcessing: false };
        }

        const repo = await this.entityManager.getRepository(ChapterRepository);
        const chapter = await repo.findChapterById(
            context.story.id,
            context.story.currentChapterId,
        );

        if (chapter == null) {
            return { stopProcessing: false };
        }

        const conversationId = `${CONVERSATION_TYPE}_${String(chapter.number)}`;
        const chat = await this.createLLMChatForStory(context, conversationId);
        const prompt = await this.promptFactory.createPrompt(
            PROMPT_USER_MESSAGE,
            {
                messages: context.messages,
            },
            context.locale,
        );
        const { json: message } = await chat.newMessageJson({
            role: 'user',
            text: prompt.text,
        });
        const actionsLog = this.appendActionsLog(chapter.actionsLog, message.actionsLog);

        if (message.isChapterComplete) {
            return {
                stopProcessing: true,
                storyChanges: {
                    currentChapterId: null,
                },
                chapters: [{ ...chapter, actionsLog, isComplete: true }],
                outboundMessages: this.createOutboundMessages(message.message),
                llmConversationMessages: await this.createConversationMessages(
                    chat,
                    conversationId,
                ),
                internalMessages: [InternalMessageCodes.rerunPipeline],
            };
        }

        return {
            stopProcessing: true,
            chapters: actionsLog === chapter.actionsLog ? [] : [{ ...chapter, actionsLog }],
            outboundMessages: this.createOutboundMessages(message.message),
            llmConversationMessages: await this.createConversationMessages(chat, conversationId),
        };
    }

    private appendActionsLog(
        existingLog: string | null,
        actionsLog: readonly string[],
    ): string | null {
        const newLog = actionsLog
            .map((action) => action.trim())
            .filter((action) => action.length > 0)
            .join('\n');

        if (newLog.length === 0) {
            return existingLog;
        }

        return existingLog ? `${existingLog}\n${newLog}` : newLog;
    }

    private async createConversationMessages(
        chat: LLMChatJson<ChapterResult>,
        conversationId: string,
    ): Promise<NonNullable<PipelineOperationResult['llmConversationMessages']>> {
        return (await chat.getNewMessages()).map((message) => ({
            ...message,
            conversationType: conversationId,
            createdAt: new Date(),
        }));
    }

    private createOutboundMessages(
        message: string,
    ): NonNullable<PipelineOperationResult['outboundMessages']> {
        return message.length > 0 ? [{ content: message }] : [];
    }

    private async createLLMChatForStory(
        context: PipelineOperationContext,
        conversationId: string,
    ): Promise<LLMChatJson<ChapterResult>> {
        const conversationRepo = await this.entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        return this.llmChatProvider({
            client: this.client,
            schema: chapterResultSchema,
            instructions: (await this.createInstructions(context.locale)).text,
            messageProvider: () =>
                conversationRepo.getMessagesByStoryAndType(context.story.id, conversationId),
        });
    }

    private async createInstructions(locale: Locale | undefined): Promise<Prompt> {
        return this.promptFactory.createPrompt(PromptCodes.defaultInstructions, {}, locale);
    }
}
