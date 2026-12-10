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
    private readlineInstance: readline.Interface | undefined;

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
                this.prompt();
            },
        },
        {
            isApplicable: (line: string) => /^\/session-id\s+[A-Za-z0-9_-]+$/u.test(line),
            apply: (line: string) => {
                this.contextId = createId(line.split(/\s+/u)[1]);
                this.prompt();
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
        this.readlineInstance = readlineInstance;
        readlineInstance.on('close', () => {
            this.readlineInstance = undefined;
        });

        readlineInstance.on('line', (line) => {
            this.handleLine(line, readlineInstance, engine).catch((error: unknown) => {
                this.write(
                    `\nError handling line: ${error instanceof Error ? error.message : String(error)}\n\n`,
                );
            });
        });
        this.prompt();
    }

    send(message: IOMessageOutbound): Promise<Id> {
        this.write(this.formatOutboundMessage(message));
        return Promise.resolve(createRandomId());
    }

    private async handleLine(
        line: string,
        readlineInstance: readline.Interface,
        engine: Engine,
    ): Promise<void> {
        const trimmedLine = line.trim();
        if (trimmedLine.length === 0) {
            this.prompt();
            return;
        }
        for (const command of this.commands) {
            if (command.isApplicable(trimmedLine)) {
                command.apply(trimmedLine, readlineInstance);
                return;
            }
        }
        this.prompt();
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
        return `\n${sender} (${contextId}) > ${message}\n\n`;
    }

    private prompt(preserveCursor = false): void {
        this.readlineInstance?.setPrompt(`${this.userId} (${this.contextId}) > `);
        this.readlineInstance?.prompt(preserveCursor);
    }

    private write(message: string): void {
        const readlineInstance = this.readlineInstance;
        const rows = readlineInstance?.terminal ? readlineInstance.getCursorPos().rows : 0;
        if (readlineInstance?.terminal) {
            readline.cursorTo(this.output, 0);
            readline.moveCursor(this.output, 0, -rows);
            readline.clearScreenDown(this.output);
        }
        this.output.write(message);
        if (rows > 0) {
            this.output.write('\n'.repeat(rows));
        }
        this.prompt(true);
    }

    private createReadlineInstance(): readline.Interface {
        return readline.createInterface({
            input: this.input,
            output: this.output,
        });
    }
}
