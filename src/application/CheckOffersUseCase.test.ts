import { test } from "node:test";
import assert from "node:assert/strict";
import { CheckOffersUseCase, type WatchedSource } from "./CheckOffersUseCase.js";
import type { Offer } from "../domain/entities/Offer.js";
import type { Notifier, OfferGroup } from "../domain/ports/Notifier.js";
import type { SeenOffersStore } from "../domain/ports/SeenOffersStore.js";

const offer = (id: string): Offer => ({ id, price: "500 €" });
const silent = { info: () => {} };

/** In-memory implementations of the ports: real behaviour, no network, no disk. */
function memoryStore(initial: string[] = []): SeenOffersStore & { saved?: Set<string> } {
  const store: SeenOffersStore & { saved?: Set<string> } = {
    load: async () => new Set(initial),
    save: async (ids) => {
      store.saved = ids;
    },
  };
  return store;
}
function fakeSource(name: string, result: Offer[] | Error) {
  return {
    name,
    fetchOffers: async () => {
      if (result instanceof Error) throw result;
      return result;
    },
  };
}
function recordingNotifier() {
  const calls: OfferGroup[][] = [];
  const notifier: Notifier = {
    notify: async (groups) => {
      calls.push(groups);
    },
    notifyFailure: async () => {},
  };
  return { notifier, calls };
}

test("sends ONE email with a group per source that has new offers", async () => {
  const { notifier, calls } = recordingNotifier();
  const alin = memoryStore(["a1"]);
  const loc = memoryStore();
  const watched: WatchedSource[] = [
    { source: fakeSource("AL'in", [offer("a1"), offer("a2")]), store: alin },
    { source: fakeSource("Loc'annonces", [offer("l1")]), store: loc },
  ];

  const result = await new CheckOffersUseCase(watched, notifier, silent).execute();

  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0].map((g) => [g.sourceName, g.offers.map((o) => o.id)]),
    [
      ["AL'in", ["a2"]],
      ["Loc'annonces", ["l1"]],
    ],
  );
  assert.deepEqual([...alin.saved!].sort(), ["a1", "a2"]);
  assert.deepEqual([...loc.saved!], ["l1"]);
  assert.deepEqual(
    { fetched: result.fetched, newOffers: result.newOffers.length, notified: result.notified },
    { fetched: 3, newOffers: 2, notified: true },
  );
});

test("leaves out a source with nothing new, and sends no email when nobody has anything", async () => {
  const { notifier, calls } = recordingNotifier();
  const alin = memoryStore(["a1", "gone"]);
  const watched: WatchedSource[] = [
    { source: fakeSource("AL'in", [offer("a1")]), store: alin },
    { source: fakeSource("Loc'annonces", [offer("l1")]), store: memoryStore(["l1"]) },
  ];

  const result = await new CheckOffersUseCase(watched, notifier, silent).execute();

  assert.equal(calls.length, 0);
  assert.equal(result.notified, false);
  // Stale IDs are still pruned from the saved state.
  assert.deepEqual([...alin.saved!], ["a1"]);
});

test("a failing source does not hide the other one, then the run still fails", async () => {
  const { notifier, calls } = recordingNotifier();
  const alin = memoryStore();
  const loc = memoryStore(["old"]);
  const watched: WatchedSource[] = [
    { source: fakeSource("AL'in", new Error("login refused")), store: alin },
    { source: fakeSource("Loc'annonces", [offer("l1")]), store: loc },
  ];

  await assert.rejects(
    new CheckOffersUseCase(watched, notifier, silent).execute(),
    (err: Error) => {
      const [firstLine] = err.message.split("\n");
      // The first line is what the failure throttle dedups on: it must name the source.
      assert.match(firstLine, /AL'in/);
      assert.doesNotMatch(firstLine, /Loc'annonces/);
      assert.match(err.message, /login refused/);
      return true;
    },
  );

  assert.deepEqual(calls[0].map((g) => g.sourceName), ["Loc'annonces"]);
  assert.deepEqual([...loc.saved!], ["l1"]);
  assert.equal(alin.saved, undefined, "a failed source must keep its previous state");
});

test("does not save any state when the email could not be sent", async () => {
  const store = memoryStore();
  const notifier: Notifier = {
    notify: async () => {
      throw new Error("SMTP down");
    },
    notifyFailure: async () => {},
  };
  const watched: WatchedSource[] = [{ source: fakeSource("AL'in", [offer("a1")]), store }];

  await assert.rejects(new CheckOffersUseCase(watched, notifier, silent).execute(), /SMTP down/);
  assert.equal(store.saved, undefined, "offers must be re-notified on the next run");
});
