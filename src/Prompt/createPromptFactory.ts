import { Liquid } from 'liquidjs';

import type { ApplicationConfig } from '../Contracts/Config/ApplicationConfig.js';
import type { PromptFactory } from '../Contracts/Prompt/PropmptFactory.js';
import { createLocale } from '../Contracts/Shared/Locale.js';
import { formatUserMessage } from './formatUserMessage.js';
import { formatUserMessages } from './formatUserMessages.js';
import { PromptFactoryAdapterLiquidJS } from './PromptFactoryAdapterLiquidJS.js';
import { PromptFactoryImpl } from './PromptFactoryImpl.js';

/** Creates a PromptFactory instance based on the provided application configuration. */
export const createPromptFactory = async (config: ApplicationConfig): Promise<PromptFactory> => {
    const liquid = new Liquid({
        root: config.promptDirectory,
        extname: '.liquid',
        cache: true,
    });

    liquid.registerFilter('user_message', formatUserMessage);
    liquid.registerFilter('user_messages', formatUserMessages);

    const adapter = new PromptFactoryAdapterLiquidJS(liquid, config.promptDirectory);
    const propmtFactory = new PromptFactoryImpl(adapter, createLocale(config.defaultLocale));

    return Promise.resolve(propmtFactory);
};
