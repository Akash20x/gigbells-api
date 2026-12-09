import sanitizeHtml from "sanitize-html";
import { z } from "zod";

const reservedUserNames = new Set(["dashboard", "signup", "sign-in", "api"]);

export const normalizeUserName = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const userNameSchema = z
  .string()
  .transform(normalizeUserName)
  .pipe(
    z
      .string()
      .min(3)
      .max(30)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .refine(
        (value) => !reservedUserNames.has(value),
        "This username is reserved",
      ),
  );

export const urlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }, "Use a valid http or https URL");

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const verificationCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit verification code.");

export const contactInquirySchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  description: z.string().trim().min(1).max(5_000),
  service: z.string().trim().max(160).optional().default(""),
});

export const htmlSchema = z
  .string()
  .max(50_000)
  .transform((value) =>
    sanitizeHtml(value, {
      allowedTags: [
        "p",
        "br",
        "strong",
        "em",
        "u",
        "s",
        "ol",
        "ul",
        "li",
        "blockquote",
        "a",
        "h1",
        "h2",
        "h3",
      ],
      allowedAttributes: { a: ["href", "target", "rel"] },
      allowedSchemes: ["http", "https"],
    }),
  );

export const parseOrRespond = <T>(schema: z.ZodType<T>, value: unknown) =>
  schema.safeParse(value);
