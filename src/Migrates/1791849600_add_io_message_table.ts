import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const LOGGED_IO_MESSAGE_TABLE = 'io_message';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .createTable(LOGGED_IO_MESSAGE_TABLE)
        .addColumn('id', 'integer', (col) => col.generatedByDefaultAsIdentity().primaryKey())
        .addColumn('messageContextId', 'varchar(50)')
        .addColumn('contextId', 'varchar(50)', (col) => col.notNull())
        .addColumn('userId', 'varchar(50)')
        .addColumn('content', 'text', (col) => col.notNull())
        .addColumn('locale', 'varchar(50)')
        .addColumn('createdAt', 'timestamptz', (col) => col.notNull())
        .addColumn('storyId', 'integer', (col) => col.references('story.id'))
        .addColumn('status', 'varchar(50)', (col) => col.notNull())
        .addColumn('statusReason', 'text')
        .addColumn('type', 'varchar(50)', (col) => col.notNull())
        .execute();

    await db.schema
        .createIndex(`${LOGGED_IO_MESSAGE_TABLE}_context_id_message_context_id_index`)
        .unique()
        .on(LOGGED_IO_MESSAGE_TABLE)
        .columns(['contextId', 'messageContextId'])
        .execute();

    await db.schema
        .createIndex(`${LOGGED_IO_MESSAGE_TABLE}_story_id_index`)
        .on(LOGGED_IO_MESSAGE_TABLE)
        .column('storyId')
        .execute();

    await db.schema
        .createIndex(`${LOGGED_IO_MESSAGE_TABLE}_status_index`)
        .on(LOGGED_IO_MESSAGE_TABLE)
        .column('status')
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .dropIndex(`${LOGGED_IO_MESSAGE_TABLE}_context_id_message_context_id_index`)
        .ifExists()
        .execute();
    await db.schema.dropIndex(`${LOGGED_IO_MESSAGE_TABLE}_story_id_index`).ifExists().execute();
    await db.schema.dropIndex(`${LOGGED_IO_MESSAGE_TABLE}_status_index`).ifExists().execute();
    await db.schema.dropTable(LOGGED_IO_MESSAGE_TABLE).ifExists().execute();
}
