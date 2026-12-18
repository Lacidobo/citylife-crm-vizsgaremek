import { z } from "zod";

/** Felhasználói szerepkörök (crm_users.role). Az élő rendszerben: admin | sales. */
export const roleSchema = z.enum(["admin", "sales"]);
export type Role = z.infer<typeof roleSchema>;
