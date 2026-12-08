import { runDriverContract } from './driverContract.ts';
import { createInMemoryStoreDriver } from './inMemoryStore.ts';

// The in-memory driver must satisfy the shared driver contract.
runDriverContract(() => createInMemoryStoreDriver());
