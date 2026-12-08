/**
 * The behaviour the in-memory `EntityStoreDriver` must honour, as a reusable
 * vitest suite. Call `runDriverContract` from a test with a factory that
 * returns a fresh driver; the in-memory driver runs it.
 *
 * This is internal test support: it is not a `*.test.ts` (so it is not
 * collected on its own) and it is not on the package exports map. A test file
 * imports it and calls it.
 */
import { describe, expect, it } from 'vitest';
import {
  buildUpdateExpression,
  ConditionalPutFailedError,
  createEntityStore,
  ParentMissingError,
  type EntityStoreDriver,
} from '../src/store.ts';

export function runDriverContract(makeDriver: () => EntityStoreDriver): void {
  describe('EntityStoreDriver contract', () => {
    // DynamoDB rejects a transaction that touches one item more than once, for
    // every pairing of action kinds. Dropping conditionChecks or updates from
    // the dedup must make one of these fail.
    it('rejects a put and a put on one item', async () => {
      const driver = makeDriver();
      const item = { pk: 'X', sk: 'Y', v: 1 };
      await expect(
        driver.transactWrite({ puts: [{ item }, { item: { ...item, v: 2 } }] }),
      ).rejects.toThrow(/one item/);
    });

    it('rejects a put and a conditionCheck on one item', async () => {
      const driver = makeDriver();
      await expect(
        driver.transactWrite({
          puts: [{ item: { pk: 'X', sk: 'Y' } }],
          conditionChecks: [{ pk: 'X', sk: 'Y' }],
        }),
      ).rejects.toThrow(/one item/);
    });

    it('rejects a put and an update on one item', async () => {
      const driver = makeDriver();
      await expect(
        driver.transactWrite({
          puts: [{ item: { pk: 'X', sk: 'Y' } }],
          updates: [{ key: { pk: 'X', sk: 'Y' }, set: { v: 1 } }],
        }),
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

    it('rolls back the whole transaction when one condition fails', async () => {
      const driver = makeDriver();
      await driver.put({ pk: 'A', sk: 'S', v: 1 });
      await expect(
        driver.transactWrite({
          puts: [
            { item: { pk: 'B', sk: 'S', v: 1 } },
            { item: { pk: 'A', sk: 'S', v: 2 }, conditionExpression: 'attribute_not_exists(pk)' },
          ],
        }),
      ).rejects.toBeInstanceOf(ConditionalPutFailedError);
      // All-or-nothing: the sibling put did not land and the existing row is untouched.
      expect(await driver.get({ pk: 'B', sk: 'S' })).toBeNull();
      expect((await driver.get({ pk: 'A', sk: 'S' }))?.v).toBe(1);
    });

    it('applies an update: seeds once, then adds', async () => {
      const driver = makeDriver();
      const key = { pk: 'C', sk: 'S' };
      await driver.transactWrite({
        puts: [],
        updates: [{ key, setIfNotExists: { type: 'T' }, add: { n: 2 } }],
      });
      await driver.transactWrite({ puts: [], updates: [{ key, add: { n: 3 } }] });
      expect(await driver.get(key)).toMatchObject({ type: 'T', n: 5 });
    });

    it('honours a conditionCheck: missing parent rolls back, present parent passes', async () => {
      const driver = makeDriver();
      const child = { item: { pk: 'D', sk: 'S' } };
      const parent = { pk: 'PARENT', sk: 'S' };
      await expect(
        driver.transactWrite({ puts: [child], conditionChecks: [parent] }),
      ).rejects.toBeInstanceOf(ParentMissingError);
      expect(await driver.get(child.item)).toBeNull();

      await driver.put({ ...parent, v: 1 });
      await driver.transactWrite({ puts: [child], conditionChecks: [parent] });
      expect(await driver.get(child.item)).not.toBeNull();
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
