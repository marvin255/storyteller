import readline from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import type { Engine } from '../../Contracts/Engine/Engine.js';
import type { IOChannelListener } from '../../Contracts/IOChannel/IOChannelListener.js';
import type { IOChannelSender } from '../../Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';
import { createId, createRandomId, type Id } from '../../Contracts/Shared/Id.js';
import { createLocale, type Locale } from '../../Contracts/Shared/Locale.js';

type IOChannelConsoleCommand = Readonly<{
    isApplicable: (line: string) => boolean;
    apply: (line: string, readlineInstance: readline.Interface) => void;
}>;

export class IOChannelConsole implements IOChannelListener, IOChannelSender {
    private readonly commands: readonly IOChannelConsoleCommand[] = [
        {
            isApplicable: (line: string) => line === '/exit',
            apply: (_line: string, readlineInstance: readline.Interface) => {
                readlineInstance.close();
            },
        },
        {
            isApplicable: (line: string) => /^\/user-id\s+[A-Za-z0-9_-]+$/u.test(line),
            apply: (line: string) => {
                this.userId = createId(line.split(/\s+/u)[1]);
                this.writetMessagePlaceholder();
            },
        },
        {
            isApplicable: (line: string) => /^\/session-id\s+[A-Za-z0-9_-]+$/u.test(line),
            apply: (line: string) => {
                this.contextId = createId(line.split(/\s+/u)[1]);
                this.writetMessagePlaceholder();
            },
        },
    ];

    constructor(
        private readonly input: Readable = process.stdin,
        private readonly output: Writable = process.stdout,
        private readonly channelId: Id = createId('storyteller'),
        private userId: Id = createId('console-user'),
        private contextId: Id = createId('story'),
        private readonly locale: Locale = createLocale('en'),
    ) {}

    attachEngine(engine: Engine): void {
        const readlineInstance = this.createReadlineInstance();

        this.writetMessagePlaceholder();

        readlineInstance.on('line', (line) => {
            this.handleLine(line, readlineInstance, engine).catch((error: unknown) => {
                this.write(
                    `Error handling line: ${error instanceof Error ? error.message : String(error)}\n`,
                );
                this.writetMessagePlaceholder();
            });
        });
    }

    send(message: IOMessageOutbound): Promise<Id> {
        this.write(this.formatOutboundMessage(message));
        this.writetMessagePlaceholder();
        return Promise.resolve(createRandomId());
    }

    private async handleLine(
        line: string,
        readlineInstance: readline.Interface,
        engine: Engine,
    ): Promise<void> {
        const trimmedLine = line.trim();
        for (const command of this.commands) {
            if (command.isApplicable(trimmedLine)) {
                command.apply(trimmedLine, readlineInstance);
                return;
            }
        }
        await engine.handle(this.createInboundMessage(trimmedLine));
    }

    private createInboundMessage(message: string): IOMessageInbound {
        return {
            type: 'inbound',
            messageContextId: createRandomId(),
            contextId: this.contextId,
            userId: this.userId,
            content: message,
            locale: this.locale,
            createdAt: new Date(),
        };
    }

    private formatOutboundMessage(message: IOMessageOutbound): string {
        return this.formatMessage(this.channelId, message.contextId, message.content);
    }

    private formatMessage(sender: string, contextId: string, message: string): string {
        return `${sender} (${contextId}) > ${message}\n`;
    }

    private writetMessagePlaceholder(): void {
        this.write(`${this.userId} (${this.contextId}) > `);
    }

    private write(message: string): void {
        this.output.write(message);
    }

    private createReadlineInstance(): readline.Interface {
        return readline.createInterface({
            input: this.input,
            output: this.output,
        });
    }
}
