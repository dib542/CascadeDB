import { runDriverContract } from './driverContract.js';
import { createInMemoryStoreDriver } from './inMemoryStore.js';

// The in-memory driver must satisfy the shared driver contract.
runDriverContract(() => createInMemoryStoreDriver());
