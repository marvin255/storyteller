import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const LLM_CONVERSATION_MESSAGE_TABLE = 'llm_conversation_message';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .createTable(LLM_CONVERSATION_MESSAGE_TABLE)
        .addColumn('id', 'integer', (col) => col.generatedByDefaultAsIdentity().primaryKey())
        .addColumn('storyId', 'integer', (col) => col.notNull().references('story.id'))
        .addColumn('conversationType', 'varchar(50)', (col) => col.notNull())
        .addColumn('text', 'text', (col) => col.notNull())
        .addColumn('role', 'varchar(50)', (col) => col.notNull())
        .addColumn('createdAt', 'timestamptz', (col) => col.notNull())
        .execute();

    await db.schema
        .createIndex(`${LLM_CONVERSATION_MESSAGE_TABLE}_story_id_index`)
        .on(LLM_CONVERSATION_MESSAGE_TABLE)
        .column('storyId')
        .execute();

    await db.schema
        .createIndex(`${LLM_CONVERSATION_MESSAGE_TABLE}_conversation_type_index`)
        .on(LLM_CONVERSATION_MESSAGE_TABLE)
        .column('conversationType')
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .dropIndex(`${LLM_CONVERSATION_MESSAGE_TABLE}_conversation_type_index`)
        .ifExists()
        .execute();
    await db.schema
        .dropIndex(`${LLM_CONVERSATION_MESSAGE_TABLE}_story_id_index`)
        .ifExists()
        .execute();
    await db.schema.dropTable(LLM_CONVERSATION_MESSAGE_TABLE).ifExists().execute();
}
