import { z } from 'zod';

import { LLMConversationMessageRepository } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { LLMChatConfigJson, LLMChatJson } from '../../../Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../Contracts/LLM/LLMClient.js';
import type { EntityManager } from '../../../Contracts/Persistence/EntityManager.js';
import { PromptCodes } from '../../../Contracts/Prompt/PromptCodes.js';
import type { PromptFactory } from '../../../Contracts/Prompt/PropmptFactory.js';
import type { PipelineOperation } from '../PipelineOperation.js';
import type { PipelineOperationContext } from '../PipelineOperationContext.js';
import type { PipelineOperationResult } from '../PipelineOperationResult.js';

const CONVERSATION_TYPE = 'GatherStoryDescriptionOperation';

const storyDescriptionSchema = z.object({
    isCompleted: z
        .boolean()
        .describe('True when all requirements are collected and story generation can begin.'),
    description: z
        .string()
        .describe('Summarize the story requirements collected so far. Do not invent details.'),
    genre: z
        .string()
        .regex(/^\S*$/)
        .describe('One genre label, e.g. sci-fi or horror. Empty if unknown.'),
    narrativeStyle: z
        .string()
        .describe(
            'Voice, viewpoint, and narrator role (e.g. pirate speech, first person). ' +
                'Empty if unknown.',
        ),
    message: z
        .string()
        .describe(
            "Reply in the user's language. Ask for missing details if incomplete; " +
                'otherwise confirm readiness.',
        ),
});

type StoryDescription = z.infer<typeof storyDescriptionSchema>;

/** Collects story requirements through a conversation with structured assistant replies. */
export class GatherStoryDescriptionOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: (
            config: LLMChatConfigJson<StoryDescription>,
        ) => LLMChatJson<StoryDescription>,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    /** Continues gathering details until the assistant reports that generation can begin. */
    async run(context: PipelineOperationContext): Promise<PipelineOperationResult> {
        if (context.story.status !== 'new') {
            return { stopProcessing: false };
        }
        if (context.messages.length === 0) {
            return { stopProcessing: true };
        }

        const chat = await this.createLLMChatForStory(context);
        const response = await chat.newMessageJson({
            role: 'user',
            text: context.messages.map(({ content }) => content).join('\n\n'),
        });
        const newMessages = await chat.getNewMessages();

        return {
            stopProcessing: !response.json.isCompleted,
            outboundMessages: [{ content: response.json.message }],
            llmConversationMessages: newMessages.map(({ role, text }) => ({
                role,
                text,
                conversationType: CONVERSATION_TYPE,
                createdAt: new Date(),
            })),
        };
    }

    /** Restores the story's conversation and configures the schema for each new JSON reply. */
    private async createLLMChatForStory(
        context: PipelineOperationContext,
    ): Promise<LLMChatJson<StoryDescription>> {
        const conversationRepo = await this.entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        const instructionsPrompt = await this.promptFactory.createPrompt(
            PromptCodes.defaultInstructions,
            {},
            context.locale,
        );
        return this.llmChatProvider({
            client: this.client,
            schema: storyDescriptionSchema,
            instructions: instructionsPrompt.text,
            messageProvider: () =>
                conversationRepo.getMessagesByStoryAndType(context.story.id, CONVERSATION_TYPE),
        });
    }
}
