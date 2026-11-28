export type ConnectorSyncResult = {
  platform: string;
  implemented: boolean;
  ok: boolean;
  skipped?: boolean;
  message?: string;
  conversations?: number;
  messages?: number;
};

export type ConnectorDraftInput = {
  conversationId?: string;
  subject: string;
  body: string;
  to: { name?: string; address: string }[];
  from: { name: string; address: string };
};

export type ConnectorDraftResult = {
  ok: boolean;
  implemented: boolean;
  externalId?: string;
  sourceUrl?: string;
  error?: string;
  raw?: unknown;
};

/**
 * Every connector may pull messages in. createDraft, when present, must only
 * create a draft in the source tool. It must never send a message.
 */
export interface Connector {
  platform: string;
  sync(): Promise<ConnectorSyncResult>;
  createDraft?(input: ConnectorDraftInput): Promise<ConnectorDraftResult>;
}
