export type MissiveParty = {
  name?: string | null;
  address?: string | null;
  id?: string | null;
  username?: string | null;
};

export type MissiveUser = {
  id?: string;
  name?: string | null;
  email?: string | null;
  assigned?: boolean;
  closed?: boolean;
};

export type MissiveLabel = {
  id?: string | null;
  name?: string | null;
};

export type MissiveMessage = {
  id: string;
  type?: string;
  preview?: string | null;
  delivered_at?: number;
  updated_at?: number;
  created_at?: number;
  from_field?: MissiveParty | null;
  to_fields?: MissiveParty[] | null;
  cc_fields?: MissiveParty[] | null;
  bcc_fields?: MissiveParty[] | null;
  subject?: string | null;
  body?: string | null;
  author?: { id?: string; name?: string | null; email?: string | null } | null;
  email_message_id?: string | null;
};

export type MissiveConversation = {
  id: string;
  subject?: string | null;
  latest_message_subject?: string | null;
  last_activity_at: number;
  created_at?: number;
  web_url?: string | null;
  app_url?: string | null;
  messages_count?: number;
  assignees?: MissiveUser[] | null;
  assignee_names?: string | null;
  assignee_emails?: string | null;
  users?: MissiveUser[] | null;
  authors?: MissiveParty[] | null;
  external_authors?: MissiveParty[] | null;
  shared_labels?: MissiveLabel[] | null;
  shared_label_names?: string | null;
  organization?: { id?: string; name?: string } | null;
};

export type MissiveHttp = {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  delete?<T>(path: string): Promise<T>;
};
