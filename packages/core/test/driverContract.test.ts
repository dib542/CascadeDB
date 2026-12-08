import { runDriverContract } from './driverContract.ts';
import { createInMemoryStoreDriver } from '../src/inMemoryStore.ts';

// The in-memory driver must satisfy the shared driver contract.
runDriverContract(() => createInMemoryStoreDriver());
