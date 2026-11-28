import { z } from "zod";

const recipientSchema = z
  .object({
    name: z.string().trim().max(200).optional(),
    address: z.string().trim().max(320).optional(),
    field: z.enum(["to", "cc", "bcc"]).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.name || value.address), {
    message: "Recipient needs a name or address",
  });

export const ingestSchema = z
  .object({
    platform: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "platform must be a short lowercase slug"),
    externalId: z.string().trim().min(1).max(200),
    direction: z.enum(["inbound", "outbound"]),
    sentAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), "sentAt must be a date"),
    subject: z.string().trim().max(500).optional(),
    bodyText: z.string().max(200_000).optional(),
    bodyHtml: z.string().max(500_000).optional(),
    sender: z
      .object({
        name: z.string().trim().max(200).optional(),
        address: z.string().trim().max(320).optional(),
      })
      .strict()
      .optional(),
    recipients: z.array(recipientSchema).max(100).optional(),
    sourceUrl: z.string().url().max(2000).optional(),
    clientId: z.string().trim().min(1).max(64).optional(),
    clientHint: z
      .object({
        name: z.string().trim().max(200).optional(),
        domain: z.string().trim().max(200).optional(),
        label: z.string().trim().max(200).optional(),
      })
      .strict()
      .optional(),
    thread: z
      .object({
        externalId: z.string().trim().min(1).max(200),
        subject: z.string().trim().max(500).optional(),
        status: z.enum(["open", "closed"]).optional(),
        sourceUrl: z.string().url().max(2000).optional(),
        assigneeEmail: z.string().trim().email().max(320).optional(),
      })
      .strict(),
    raw: z.record(z.unknown()).optional(),
  })
  .strict();

export type IngestPayload = z.infer<typeof ingestSchema>;

export const draftRequestSchema = z
  .object({
    clientId: z.string().trim().min(1).max(64),
    threadId: z.string().trim().min(1).max(64),
    body: z.string().trim().min(1).max(20_000),
    subject: z.string().trim().max(500).optional(),
    fromAddress: z.string().trim().email().max(320).optional(),
  })
  .strict();
