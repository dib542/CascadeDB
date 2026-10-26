/**
 * The behaviour every `EntityStoreDriver` must honour, as a reusable vitest
 * suite. Call `runDriverContract` from a test with a factory that returns a
 * fresh driver; the in-memory driver runs it today, and a DynamoDB-backed
 * driver can run the same suite to prove it matches.
 *
 * It is not collected on its own (it is not a `*.test.ts`); a test file imports
 * it and calls it.
 */
import { describe, expect, it } from 'vitest';
import {
  buildUpdateExpression,
  ConditionalPutFailedError,
  createEntityStore,
  type EntityStoreDriver,
} from './store.js';

export function runDriverContract(makeDriver: () => EntityStoreDriver): void {
  describe('EntityStoreDriver contract', () => {
    it('rejects two actions on one item in a transaction', async () => {
      const driver = makeDriver();
      const item = { pk: 'X', sk: 'Y', v: 1 };
      await expect(
        driver.transactWrite({ puts: [{ item }, { item: { ...item, v: 2 } }] }),
      ).rejects.toThrow(/one item/);
    });

    it('translates an update as SET before ADD', () => {
      const { UpdateExpression } = buildUpdateExpression({
        key: { pk: 'X', sk: 'Y' },
        setIfNotExists: { date_created: '2026-01-01T00:00:00.000Z' },
        set: { date_updated: '2026-01-02T00:00:00.000Z' },
        add: { count: 1 },
      });
      expect(UpdateExpression).toMatch(/^SET .* ADD /);
    });

    it('fails a conditional put when its guard is false', async () => {
      const driver = makeDriver();
      await driver.put({ pk: 'X', sk: 'Y', v: 1 });
      await expect(
        driver.transactWrite({
          puts: [
            { item: { pk: 'X', sk: 'Y', v: 2 }, conditionExpression: 'attribute_not_exists(pk)' },
          ],
        }),
      ).rejects.toBeInstanceOf(ConditionalPutFailedError);
    });

    it('applies the sparse-flag boundary through createEntityStore', async () => {
      const driver = makeDriver();
      const store = createEntityStore(driver);
      const key = { pk: 'X', sk: 'Y' };
      await store.put({ ...key, is_latest: true });
      // The driver stores the encoded form; the wrapped store reads it back decoded.
      expect((await driver.get(key))?.is_latest).toBe(1);
      expect((await store.get(key))?.is_latest).toBe(true);
    });
  });
}
