import { z } from "zod";
import { OUTBOUND_CHANNELS } from "@/lib/outbound/policy";
import { LINK_KINDS, TASK_PRIORITIES } from "@/lib/tasks/requests";

export const taskDraftSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  deliverables: z.array(z.string()).optional(),
  due_date: z.string().nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).nullable().optional(),
  assignee_type: z.enum(["person", "bot"]),
  assignee_name: z.string().nullable().optional(),
  assignee_email: z.string().nullable().optional(),
  bot_id: z.string().nullable().optional(),
  clickup_list: z
    .object({ name: z.string().nullable().optional(), id: z.string().nullable().optional() })
    .nullable()
    .optional(),
  links: z.array(z.object({ label: z.string(), url: z.string().min(1), kind: z.enum(LINK_KINDS) })).optional(),
  attachments: z.array(z.object({ name: z.string().min(1), url: z.string().min(1) })).optional(),
  notes_for_am: z.string().nullable().optional(),
  sources: z.array(z.object({ title: z.string().optional(), url: z.string().optional() })).optional(),
  reply: z
    .object({
      channel: z.enum(OUTBOUND_CHANNELS),
      from_address: z.string().min(1),
      to: z.string().min(1),
      cc: z.array(z.string()).optional(),
      subject: z.string().optional(),
      body: z.string().min(1),
    })
    .nullable()
    .optional(),
});
