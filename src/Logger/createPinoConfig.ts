import type { LoggerOptions } from 'pino';

import type { ApplicationConfig } from '../Contracts/Config/ApplicationConfig.js';

/** Creates Pino options with the configured level and readable JSON output. */
export const createPinoConfig = (config: ApplicationConfig): LoggerOptions => {
    const pinoConfig: LoggerOptions = {
        hooks: {
            streamWrite(line) {
                const { msg, ...fields } = JSON.parse(line) as Record<string, unknown>;
                return JSON.stringify({ msg, ...fields }, null, 2) + '\n';
            },
        },
    };
    if (config.logging?.minLevel) {
        pinoConfig.level = config.logging.minLevel;
    }
    return pinoConfig;
};
