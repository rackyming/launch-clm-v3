import { AsyncLocalStorage } from "node:async_hooks";

export const NO_CENTER = "__no_center__";

export type AccessMode = "MEMBER" | "READ" | "SWITCH";

export type CenterScopeState = {
  centerId: string | null;
  enforce: boolean;
  accessMode: AccessMode;
  userId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

export const OPEN_SCOPE: CenterScopeState = { centerId: null, enforce: false, accessMode: "MEMBER" };
export const CLOSED_SCOPE: CenterScopeState = { centerId: NO_CENTER, enforce: true, accessMode: "MEMBER" };

const als = new AsyncLocalStorage<CenterScopeState>();

export function peekCenter() {
  return als.getStore();
}

export function runWithCenter<T>(state: CenterScopeState, fn: () => Promise<T>) {
  return als.run(state, fn);
}
