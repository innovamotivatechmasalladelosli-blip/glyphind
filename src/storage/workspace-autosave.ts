export type WorkspaceSaveStatus = 'loading' | 'pending' | 'saving' | 'saved' | 'error';
export type WorkspaceSave = (snapshot: unknown) => Promise<unknown>;
export type WorkspaceSaveErrorHandler = (error: unknown) => void;
export type WorkspaceSaveStatusHandler = (status: WorkspaceSaveStatus) => void;

export class WorkspaceAutosaver<T> {
  private latest: T | undefined;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<unknown> | undefined;
  private status: WorkspaceSaveStatus = 'loading';

  constructor(
    private readonly save: (snapshot: T) => Promise<unknown>,
    private readonly delayMs = 650,
    private readonly maxWaitMs = 3000,
    private readonly onError: WorkspaceSaveErrorHandler = () => undefined,
    private readonly onStatusChange: WorkspaceSaveStatusHandler = () => undefined,
  ) {}

  schedule(snapshot: T) {
    this.latest = snapshot;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.flush().catch(() => undefined);
    }, this.delayMs);
    if (!this.maxWaitTimer) {
      this.maxWaitTimer = setTimeout(() => {
        this.maxWaitTimer = undefined;
        void this.flush().catch(() => undefined);
      }, this.maxWaitMs);
    }
    this.setStatus('pending');
  }

  async flush(): Promise<void> {
    this.clearTimers();
    while (true) {
      if (this.inFlight) {
        try {
          await this.inFlight;
        } catch (error) {
          if (this.latest === undefined) throw error;
        }
      }
      const snapshot = this.latest;
      if (snapshot === undefined) return;
      this.latest = undefined;
      this.setStatus('saving');
      const write = Promise.resolve().then(() => this.save(snapshot));
      this.inFlight = write;
      try {
        await write;
      } catch (error) {
        if (this.latest === undefined) {
          this.latest = snapshot;
          this.setStatus('error');
          this.onError(error);
          throw error;
        }
        this.setStatus('pending');
        continue;
      } finally {
        if (this.inFlight === write) this.inFlight = undefined;
      }
      if (this.latest !== undefined) {
        this.setStatus('pending');
        continue;
      }
      this.setStatus('saved');
      return;
    }
  }

  private clearTimers() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.maxWaitTimer) clearTimeout(this.maxWaitTimer);
    this.debounceTimer = undefined;
    this.maxWaitTimer = undefined;
  }

  private setStatus(status: WorkspaceSaveStatus) {
    if (this.status === status) return;
    this.status = status;
    this.onStatusChange(status);
  }
}
