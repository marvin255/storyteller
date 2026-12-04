import { loadConfig } from 'c12';

import type { ApplicationConfig } from '../Contracts/Config/ApplicationConfig.js';

let configCache: Promise<ApplicationConfig> | undefined = undefined;

const getRequiredEnvironmentVariable = (name: string): string => {
    const value = process.env[name];

    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }

    return value;
};

/**
 * Loads and caches the required Storyteller application config.
 */
export const getApplicationConfig = async (): Promise<ApplicationConfig> => {
    if (configCache !== undefined) {
        return configCache;
    }

    configCache = loadConfig<ApplicationConfig>({
        configFile: '.config/storyteller.json',
        configFileRequired: true,
        dotenv: true,
        packageJson: false,
        rcFile: false,
    }).then(({ config }) => {
        if (config.llm) {
            config = {
                ...config,
                llm: {
                    ...config.llm,
                    apiKey: getRequiredEnvironmentVariable('LLM_API_KEY'),
                },
            };
        }

        if (!config.database) {
            return config;
        }

        return {
            ...config,
            database: {
                ...config.database,
                user: getRequiredEnvironmentVariable('DB_USER'),
                database: getRequiredEnvironmentVariable('DB_NAME'),
                password: getRequiredEnvironmentVariable('DB_PASSWORD'),
            },
        };
    });

    return configCache;
};
