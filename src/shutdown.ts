export interface ShutdownState {
  isShuttingDown: boolean;
  activeInteractions: number;
  waiters: Array<() => void>;
}

export function createShutdownState(): ShutdownState {
  return {
    isShuttingDown: false,
    activeInteractions: 0,
    waiters: [],
  };
}

export function beginInteraction(state: ShutdownState): boolean {
  if (state.isShuttingDown) {
    return false;
  }

  state.activeInteractions += 1;
  return true;
}

export function endInteraction(state: ShutdownState): void {
  state.activeInteractions = Math.max(0, state.activeInteractions - 1);
  if (state.activeInteractions === 0) {
    const waiters = state.waiters.splice(0);
    for (const resolve of waiters) {
      resolve();
    }
  }
}

export async function stopAcceptingAndDrain(state: ShutdownState, timeoutMs = 5000): Promise<boolean> {
  state.isShuttingDown = true;
  if (state.activeInteractions === 0) {
    return true;
  }

  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve(false);
    }, timeoutMs);

    state.waiters.push(() => {
      clearTimeout(timeout);
      resolve(true);
    });
  });
}
