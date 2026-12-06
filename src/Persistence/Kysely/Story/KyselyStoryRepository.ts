import { createHash } from 'node:crypto';

import { type Kysely, sql } from 'kysely';

import type { Story } from '../../../Contracts/Domain/Story/Story.js';
import type { StoryRepository } from '../../../Contracts/Domain/Story/StoryRepository.js';
import { createId, type Id } from '../../../Contracts/Shared/Id.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import { type KyselyStory, STORY_TABLE } from './KyselyStory.js';

/**
 * Converts a KyselyStory entity to a domain Story entity.
 */
const convertKyselyToDomain = (kyselyStory: KyselyStory): Story => {
    return {
        id: kyselyStory.id,
        contextId: createId(kyselyStory.contextId),
        status: kyselyStory.status,
        description: kyselyStory.description,
        plannedStart: kyselyStory.plannedStart,
        plannedTarget: kyselyStory.plannedTarget,
        genre: kyselyStory.genre,
        narrativeStyle: kyselyStory.narrativeStyle,
        currentChapterId: kyselyStory.currentChapterId,
        storyBarrierAt: kyselyStory.storyBarrierAt,
    };
};

/**
 * A Kysely-based implementation of the StoryRepository interface.
 */
export class KyselyStoryRepository implements StoryRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async update(
        story: Pick<
            Story,
            | 'id'
            | 'status'
            | 'currentChapterId'
            | 'description'
            | 'genre'
            | 'narrativeStyle'
            | 'plannedStart'
            | 'plannedTarget'
        >,
    ): Promise<void> {
        const result = await this.db
            .updateTable(STORY_TABLE)
            .set((eb) => ({
                status: story.status,
                description: story.description,
                plannedStart: story.plannedStart,
                plannedTarget: story.plannedTarget,
                genre: story.genre,
                narrativeStyle: story.narrativeStyle,
                currentChapterId: story.currentChapterId,
                storyBarrierAt: eb
                    .case()
                    .when(
                        eb.or([
                            eb('status', 'is distinct from', story.status),
                            eb('currentChapterId', 'is distinct from', story.currentChapterId),
                        ]),
                    )
                    .then(sql<Date>`clock_timestamp()`)
                    .else(eb.ref('storyBarrierAt'))
                    .end(),
            }))
            .where('id', '=', story.id)
            .executeTakeFirst();

        if (result.numUpdatedRows === 0n) {
            throw new Error(`Story with ID ${story.id.toString()} not found`);
        }
    }

    async findOrCreateActiveStoryForContextId(contextId: Id): Promise<Story> {
        // Namespace and hash the context ID into a stable signed 64-bit advisory lock key.
        const lockKey = createHash('sha256')
            .update(`story:${contextId}`)
            .digest()
            .readBigInt64BE(0)
            .toString();

        return this.db
            .transaction()
            .setIsolationLevel('read committed')
            .execute(async (trx) => {
                await sql`SET LOCAL lock_timeout = '5s'`.execute(trx);
                await sql`SELECT pg_advisory_xact_lock(${lockKey}::bigint)`.execute(trx);

                const existing = await trx
                    .selectFrom(STORY_TABLE)
                    .selectAll()
                    .where('contextId', '=', contextId)
                    .where('status', '!=', 'closed')
                    .executeTakeFirst();

                if (existing) {
                    return convertKyselyToDomain(existing);
                }

                const created = await trx
                    .insertInto(STORY_TABLE)
                    .values({ contextId, status: 'new', storyBarrierAt: null })
                    .returningAll()
                    .executeTakeFirstOrThrow();

                return convertKyselyToDomain(created);
            });
    }
}
