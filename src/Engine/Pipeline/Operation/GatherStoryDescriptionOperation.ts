/*import { LLMConversationMessageRepository } from "../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js";
import type { LLMChat, LLMChatConfig } from "../../../Contracts/LLM/LLMChat.js";
import type { LLMClient } from "../../../Contracts/LLM/LLMClient.js";
import type { EntityManager } from "../../../Contracts/Persistence/EntityManager.js";
import type { PromptFactory } from "../../../Contracts/Prompt/PropmptFactory.js";
import type { PipelineOperation } from "../PipelineOperation.js";
import type { PipelineOperationContext } from "../PipelineOperationContext.js";
import type { PipelineOperationResult } from "../PipelineOperationResult.js";

const CONVERSATION_TYPE = "GatherStoryDescriptionOperation";
const INSTRUCTIONS_PROMPT = "default_instructions";

export class GatherStoryDescriptionOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: (config: LLMChatConfig) => LLMChat,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    async run(context: PipelineOperationContext): Promise<PipelineOperationResult>
    {
        if (context.story.status !== 'new') {
            return Promise.resolve({stopProcessing: false});
        }
        const chat = this.createLLMChatForStory(context);
        return Promise.reject(new Error("reject"));
    }

    private async createLLMChatForStory(context: PipelineOperationContext): Promise<LLMChat>
    {
        const conversationRepo = await this.entityManager.getRepository(LLMConversationMessageRepository);
        const instructionsPrompt = await this.promptFactory.createPrompt(INSTRUCTIONS_PROMPT, {}, context.locale);
        return this.llmChatProvider({
            client: this.client,
            instructions: instructionsPrompt.text,
            messageProvider: () => conversationRepo.getMessagesByStoryAndType(
                context.story.id,
                CONVERSATION_TYPE
            )
        });
    }
}*/
