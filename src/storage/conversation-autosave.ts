import type { ChatConversation } from '../domain/conversations';

export type ConversationSave = (conversation: ChatConversation) => Promise<unknown>;
export type ConversationSaveStatus = 'pending' | 'saving' | 'saved' | 'error';
export type ConversationSaveErrorHandler = (error: unknown, conversationId: string) => void;
export type ConversationSaveStatusHandler = (conversationId: string, status: ConversationSaveStatus) => void;

type PendingSave = { conversation: ChatConversation; timer?: ReturnType<typeof setTimeout>; maxWaitTimer?: ReturnType<typeof setTimeout> };

export class ConversationAutosaver {
  private readonly pending = new Map<string, PendingSave>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly statuses = new Map<string, ConversationSaveStatus>();

  constructor(
    private readonly save: ConversationSave,
    private readonly delayMs = 450,
    private readonly onError: ConversationSaveErrorHandler = () => undefined,
    private readonly onStatusChange: ConversationSaveStatusHandler = () => undefined,
    private readonly maxWaitMs = 3000,
  ) {}

  schedule(conversation: ChatConversation) {
    const existing = this.pending.get(conversation.id);
    if (existing?.timer) clearTimeout(existing.timer);
    const pending: PendingSave = { conversation, maxWaitTimer: existing?.maxWaitTimer };
    pending.timer = setTimeout(() => {
      if (this.pending.get(conversation.id) === pending) pending.timer = undefined;
      void this.flush(conversation.id).catch(() => undefined);
    }, this.delayMs);
    if (!pending.maxWaitTimer) {
      pending.maxWaitTimer = setTimeout(() => {
        const latest = this.pending.get(conversation.id);
        if (latest) latest.maxWaitTimer = undefined;
        void this.flush(conversation.id).catch(() => undefined);
      }, this.maxWaitMs);
    }
    this.pending.set(conversation.id, pending);
    this.setStatus(conversation.id, 'pending');
  }

  async flush(conversationId?: string): Promise<void> {
    const ids = conversationId
      ? [conversationId]
      : [...new Set([...this.pending.keys(), ...this.inFlight.keys()])];
    await Promise.all(ids.map((id) => this.flushOne(id)));
  }

  cancel(conversationId: string) {
    const pending = this.pending.get(conversationId);
    if (pending?.timer) clearTimeout(pending.timer);
    if (pending?.maxWaitTimer) clearTimeout(pending.maxWaitTimer);
    this.pending.delete(conversationId);
  }

  async cancelAndWait(conversationId: string): Promise<void> {
    do {
      this.cancel(conversationId);
      const running = this.inFlight.get(conversationId);
      if (!running) return;
      try { await running; } catch { /* Un error de guardado no debe impedir una eliminación solicitada. */ }
    } while (this.inFlight.has(conversationId) || this.pending.has(conversationId));
  }

  private setStatus(conversationId: string, status: ConversationSaveStatus) {
    if (this.statuses.get(conversationId) === status) return;
    this.statuses.set(conversationId, status);
    this.onStatusChange(conversationId, status);
  }

  private async flushOne(conversationId: string): Promise<void> {
    const pendingBeforeWait = this.pending.get(conversationId);
    const running = this.inFlight.get(conversationId);
    if (running) {
      // Keep a newer pending timer alive if the current write fails.
      await running;
    } else if (pendingBeforeWait?.timer) {
      clearTimeout(pendingBeforeWait.timer);
      pendingBeforeWait.timer = undefined;
    }

    const pending = this.pending.get(conversationId);
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    if (pending.maxWaitTimer) clearTimeout(pending.maxWaitTimer);
    pending.timer = undefined;
    pending.maxWaitTimer = undefined;
    this.pending.delete(conversationId);

    const write = Promise.resolve().then(() => this.save(pending.conversation));
    this.inFlight.set(conversationId, write);
    this.setStatus(conversationId, 'saving');
    try {
      await write;
    } catch (error) {
      const newerVersionIsPending = this.pending.has(conversationId);
      if (!newerVersionIsPending) this.pending.set(conversationId, { conversation: pending.conversation });
      if (newerVersionIsPending) {
        this.setStatus(conversationId, 'pending');
      } else {
        this.setStatus(conversationId, 'error');
        this.onError(error, conversationId);
      }
      throw error;
    } finally {
      if (this.inFlight.get(conversationId) === write) this.inFlight.delete(conversationId);
    }

    if (this.pending.has(conversationId)) {
      await this.flushOne(conversationId);
      return;
    }
    this.setStatus(conversationId, 'saved');
  }
}
