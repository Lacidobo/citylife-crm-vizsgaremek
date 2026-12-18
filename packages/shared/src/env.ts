import { z } from "zod";

/**
 * A Worker nem titkos változói (wrangler vars). A JSON-t tartalmazó értékeket
 * indításkor egyszer parse-oljuk, hibás konfiguráció esetén fail-closed.
 */
const jsonString = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((value, ctx) => {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Érvénytelen JSON" });
        return z.NEVER;
      }
    })
    .pipe(schema);

export const auditConfigSchema = z.object({
  enabled: z.boolean(),
  usage: z.boolean(),
  logins: z.boolean(),
  actions: z.boolean(),
  idleSeconds: z.number().int().positive(),
});

export const featureFlagsSchema = z.record(
  z.string(),
  z.object({
    enabled: z.boolean(),
    userIds: z.array(z.string()).optional(),
    notifications: z.string().optional(),
  }),
);

export const varsSchema = z.object({
  ACCESS_TEAM_DOMAIN: z.string().min(1),
  ACCESS_AUDIENCE: z.string().min(1),
  CRM_AUDIT_CONFIG: jsonString(auditConfigSchema),
  CRM_FEATURE_FLAGS: jsonString(featureFlagsSchema),
  CRM_PUSH_ENABLED: z.enum(["true", "false"]).transform((v) => v === "true"),
});
export type Vars = z.infer<typeof varsSchema>;
