import type { TransactionApi } from "@roku-sdk/interfaces";

export interface BrowserTransactionApi extends TransactionApi {
  awaitTransaction: () => Promise<void>;
}

export function createBrowserTransactionApi(): BrowserTransactionApi {
  let pendingPromise: Promise<void> = Promise.resolve();
  let resolvePending: (() => void) | undefined;

  return {
    start: () => {
      pendingPromise = new Promise<void>((resolve) => {
        resolvePending = resolve;
      });
    },
    end: () => {
      if (resolvePending) {
        resolvePending();
        resolvePending = undefined;
      }
    },
    awaitTransaction: () => pendingPromise,
  };
}
