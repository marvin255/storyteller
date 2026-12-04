import type { EntityManager } from '../../../src/Contracts/Persistence/EntityManager.js';
import type { RepositoryToken } from '../../../src/Contracts/Persistence/RepositoryToken.js';

export interface TestEntityManager extends EntityManager {
    getRepositoryRequests(): readonly RepositoryToken<unknown>[];
    getTransactions(): readonly TestEntityManager[];
    getTransactionCount(): number;
    getCloseCount(): number;
}

/** Creates an in-memory entity manager with getters for recorded interactions. */
export function createTestEntityManager(repositories?: Record<symbol, unknown>): TestEntityManager;
// eslint-disable-next-line no-redeclare -- TypeScript overload signature.
export function createTestEntityManager(key: symbol, repository: unknown): TestEntityManager;
// eslint-disable-next-line no-redeclare -- Shared implementation for all overloads.
export function createTestEntityManager(
    repositoriesOrKey: Record<symbol, unknown> | symbol = {},
    repository?: unknown,
): TestEntityManager {
    const repositories =
        typeof repositoriesOrKey === 'symbol'
            ? { [repositoriesOrKey]: repository }
            : repositoriesOrKey;
    const repositoryRequests: RepositoryToken<unknown>[] = [];
    const transactions: TestEntityManager[] = [];
    let closeCount = 0;

    const entityManager: TestEntityManager = {
        getRepository<T>(token: RepositoryToken<T>): Promise<T> {
            repositoryRequests.push(token);
            if (!Object.hasOwn(repositories, token)) {
                return Promise.reject(new Error(`Unexpected repository: ${String(token)}`));
            }
            return Promise.resolve(repositories[token] as T);
        },
        async runInTransaction<T>(action: (em: EntityManager) => Promise<T>): Promise<T> {
            const transaction = createTestEntityManager(repositories);
            transactions.push(transaction);
            return action(transaction);
        },
        close() {
            closeCount++;
            return Promise.resolve();
        },
        getRepositoryRequests() {
            return [...repositoryRequests];
        },
        getTransactions() {
            return [...transactions];
        },
        getTransactionCount() {
            return transactions.length;
        },
        getCloseCount() {
            return closeCount;
        },
    };

    return entityManager;
}
