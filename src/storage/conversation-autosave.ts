import type { ChatConversation } from '../domain/conversations';

export type ConversationSave = (conversation: ChatConversation) => Promise<unknown>;
export type ConversationSaveErrorHandler = (error: unknown, conversationId: string) => void;

type PendingSave = { conversation: ChatConversation; timer?: ReturnType<typeof setTimeout> };

export class ConversationAutosaver {
  private readonly pending = new Map<string, PendingSave>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly save: ConversationSave,
    private readonly delayMs = 450,
    private readonly onError: ConversationSaveErrorHandler = () => undefined,
  ) {}

  schedule(conversation: ChatConversation) {
    const existing = this.pending.get(conversation.id);
    if (existing?.timer) clearTimeout(existing.timer);
    const pending: PendingSave = { conversation };
    pending.timer = setTimeout(() => {
      void this.flush(conversation.id).catch((error) => this.onError(error, conversation.id));
    }, this.delayMs);
    this.pending.set(conversation.id, pending);
  }

  async flush(conversationId?: string): Promise<void> {
    const ids = conversationId ? [conversationId] : [...this.pending.keys()];
    await Promise.all(ids.map((id) => this.flushOne(id)));
  }

  cancel(conversationId: string) {
    const pending = this.pending.get(conversationId);
    if (pending?.timer) clearTimeout(pending.timer);
    this.pending.delete(conversationId);
  }

  private async flushOne(conversationId: string): Promise<void> {
    const pendingBeforeWait = this.pending.get(conversationId);
    if (pendingBeforeWait?.timer) clearTimeout(pendingBeforeWait.timer);
    const running = this.inFlight.get(conversationId);
    if (running) await running;

    const pending = this.pending.get(conversationId);
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    this.pending.delete(conversationId);

    const write = Promise.resolve().then(() => this.save(pending.conversation));
    this.inFlight.set(conversationId, write);
    try {
      await write;
    } catch (error) {
      if (!this.pending.has(conversationId)) this.pending.set(conversationId, { conversation: pending.conversation });
      throw error;
    } finally {
      if (this.inFlight.get(conversationId) === write) this.inFlight.delete(conversationId);
    }

    if (this.pending.has(conversationId)) await this.flushOne(conversationId);
  }
}
