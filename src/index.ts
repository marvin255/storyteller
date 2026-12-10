import { getApplicationConfig } from './Config/getApplicationConfig.js';
import { DefaultInboundMessageHandler } from './Engine/InboundMessageHandler/DefaultInboundMessageHandler.js';
import { CreateStoryByDescriptionOperation } from './Engine/Pipeline/Operation/CreateStoryByDescriptionOperation.js';
import { GatherStoryDescriptionOperation } from './Engine/Pipeline/Operation/GatherStoryDescriptionOperation.js';
import { RunStoryChapterOperation } from './Engine/Pipeline/Operation/RunStoryChapterOperation.js';
import { SelectStoryChapterOperation } from './Engine/Pipeline/Operation/SelectStoryChapterOperation.js';
import { PipelineEngine } from './Engine/Pipeline/PipelineEngine.js';
import { ValidatorComposite } from './Engine/Validator/ValidatorComposite.js';
import { validatorChronological } from './Engine/Validator/Validators/validatorChronological.js';
import { validatorSameContext } from './Engine/Validator/Validators/validatorSameContext.js';
import { validatorUnique } from './Engine/Validator/Validators/validatorUnique.js';
import { IOChannelConsole } from './IOChannel/Console/IOChannelConsole.js';
import { createLLMChatJson } from './LLM/createLLMChatJson.js';
import { createLLMClient } from './LLM/createLLMClient.js';
import { createLogger } from './Logger/createLogger.js';
import { createEntityManager } from './Persistence/createEntityManager.js';
import { createPromptFactory } from './Prompt/createPromptFactory.js';

const config = await getApplicationConfig();
const logger = await createLogger(config);
const client = await createLLMClient(config);
const promptFactory = await createPromptFactory(config);
const entityManager = await createEntityManager(config);

const validator = new ValidatorComposite([
    validatorSameContext,
    validatorUnique,
    validatorChronological,
]);
const inboundMessageHandler = new DefaultInboundMessageHandler(validator, entityManager);
const gatherDescriptionOperation = new GatherStoryDescriptionOperation(
    client,
    createLLMChatJson,
    promptFactory,
    entityManager,
);
const createStoryOperation = new CreateStoryByDescriptionOperation(
    client,
    createLLMChatJson,
    promptFactory,
    entityManager,
);
const selectChapterOperation = new SelectStoryChapterOperation(
    client,
    createLLMChatJson,
    promptFactory,
    entityManager,
);
const runChapterOperation = new RunStoryChapterOperation(
    client,
    createLLMChatJson,
    promptFactory,
    entityManager,
);

const channel = new IOChannelConsole();
const engine = new PipelineEngine(
    [gatherDescriptionOperation, createStoryOperation, selectChapterOperation, runChapterOperation],
    entityManager,
    inboundMessageHandler,
    channel,
    logger,
);

channel.attachEngine(engine);
