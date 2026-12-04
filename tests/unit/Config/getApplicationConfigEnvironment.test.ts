import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

const baseConfig = {
    defaultLocale: 'en',
    promptDirectory: './prompts',
    database: { host: 'db', port: 5432 },
    llm: { provider: 'openai', model: 'test-model' },
};
const loadConfig = jest.fn(
    (_options: unknown): Promise<{ config: unknown }> => Promise.resolve({ config: baseConfig }),
);

jest.unstable_mockModule('c12', () => ({ loadConfig }));

describe('getApplicationConfig', () => {
    beforeEach(() => {
        jest.resetModules();
        loadConfig.mockReset();
        loadConfig.mockResolvedValue({ config: baseConfig });
        jest.replaceProperty(process, 'env', {
            ...process.env,
            DB_USER: 'test-user',
            DB_NAME: 'test-db',
            DB_PASSWORD: 'test-password',
            LLM_API_KEY: 'test-api-key',
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('loads database credentials and the API key after dotenv has been loaded', async () => {
        delete process.env['DB_USER'];
        delete process.env['LLM_API_KEY'];
        loadConfig.mockImplementationOnce(() => {
            process.env['DB_USER'] = 'dotenv-user';
            process.env['LLM_API_KEY'] = 'dotenv-api-key';

            return Promise.resolve({ config: baseConfig });
        });
        const { getApplicationConfig } =
            await import('../../../src/Config/getApplicationConfig.js');

        await expect(getApplicationConfig()).resolves.toStrictEqual({
            ...baseConfig,
            llm: { ...baseConfig.llm, apiKey: 'dotenv-api-key' },
            database: {
                host: 'db',
                port: 5432,
                user: 'dotenv-user',
                database: 'test-db',
                password: 'test-password',
            },
        });
        expect(loadConfig).toHaveBeenCalledWith({
            configFile: '.config/storyteller.json',
            configFileRequired: true,
            dotenv: true,
            packageJson: false,
            rcFile: false,
        });
    });

    test.each(['DB_USER', 'DB_NAME', 'DB_PASSWORD', 'LLM_API_KEY'])(
        'rejects a missing %s',
        async (name) => {
            const { getApplicationConfig } =
                await import('../../../src/Config/getApplicationConfig.js');
            jest.replaceProperty(process, 'env', { ...process.env, [name]: undefined });

            await expect(getApplicationConfig()).rejects.toThrow(
                `Missing required environment variable: ${name}`,
            );
        },
    );

    test('loads the API key when no database is configured', async () => {
        const config = {
            defaultLocale: 'en',
            promptDirectory: './prompts',
            llm: baseConfig.llm,
        };
        loadConfig.mockResolvedValueOnce({ config });
        const { getApplicationConfig } =
            await import('../../../src/Config/getApplicationConfig.js');

        await expect(getApplicationConfig()).resolves.toStrictEqual({
            ...config,
            llm: { ...config.llm, apiKey: 'test-api-key' },
        });
    });

    test.each(['openai', 'anthropic', 'google'])('loads LLM_API_KEY for %s', async (provider) => {
        const config = {
            defaultLocale: 'en',
            promptDirectory: './prompts',
            llm: { provider, model: 'test-model', apiKey: 'provider-api-key' },
        };
        loadConfig.mockResolvedValueOnce({ config });
        const { getApplicationConfig } =
            await import('../../../src/Config/getApplicationConfig.js');

        await expect(getApplicationConfig()).resolves.toStrictEqual({
            ...config,
            llm: { ...config.llm, apiKey: 'test-api-key' },
        });
    });

    test('does not require database credentials when no database is configured', async () => {
        const config = { defaultLocale: 'en', promptDirectory: './prompts' };
        loadConfig.mockResolvedValueOnce({ config });
        delete process.env['DB_USER'];
        delete process.env['DB_NAME'];
        delete process.env['DB_PASSWORD'];
        delete process.env['LLM_API_KEY'];
        const { getApplicationConfig } =
            await import('../../../src/Config/getApplicationConfig.js');

        await expect(getApplicationConfig()).resolves.toBe(config);
    });

    test('caches the resolved configuration', async () => {
        const { getApplicationConfig } =
            await import('../../../src/Config/getApplicationConfig.js');
        const firstConfig = await getApplicationConfig();
        process.env['DB_USER'] = 'changed-user';
        process.env['LLM_API_KEY'] = 'changed-api-key';

        await expect(getApplicationConfig()).resolves.toBe(firstConfig);
        expect(loadConfig).toHaveBeenCalledTimes(1);
    });
});
