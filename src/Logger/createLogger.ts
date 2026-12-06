import pino from 'pino';

import type { ApplicationConfig } from '../Contracts/Config/ApplicationConfig.js';
import type { Logger } from '../Contracts/Logger/Logger.js';
import { CompositeLogger } from './CompositeLogger.js';
import { PinoLogger } from './PinoLogger.js';

/** Factory function to create a Pino logger based on the provided configuration. */
const createPinoLogger = (config: ApplicationConfig): Logger => {
    let pinoConfig: pino.LoggerOptions = {};
    if (config.logging?.minLevel) {
        pinoConfig.level = config.logging.minLevel;
    }
    const destination = config.logging?.destination;
    const logger = destination
        ? pino(pinoConfig, pino.destination({ dest: destination, sync: true }))
        : pino(pinoConfig);
    return new PinoLogger(logger);
};

/** Factory function to create an array of loggers based on the provided configuration. */
const createLoggers = async (config: ApplicationConfig): Promise<Logger[]> => {
    const loggers: Logger[] = [];
    loggers.push(createPinoLogger(config));
    return Promise.resolve(loggers);
};

/** Factory function to create a composite logger that aggregates multiple loggers. */
export const createLogger = async (config: ApplicationConfig): Promise<Logger> => {
    const loggers: Logger[] = await createLoggers(config);
    const compositeLogger: Logger = new CompositeLogger(loggers);
    return Promise.resolve(compositeLogger);
};
