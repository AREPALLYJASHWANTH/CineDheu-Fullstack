import { z } from "zod";

export const MembershipTypeSchema = z.enum(["FREE", "VIP"]);
export type MembershipType = z.infer<typeof MembershipTypeSchema>;

export const PlanPresetSchema = z.enum([
  "7_days",
  "30_days",
  "90_days",
  "180_days",
  "365_days",
  "custom_duration"
]);
export type PlanPreset = z.infer<typeof PlanPresetSchema>;

export const MembershipStatusSchema = z.enum(["active", "expired", "suspended", "revoked"]);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

export const MembershipSourceSchema = z.enum(["payment", "admin_grant", "redeem_code"]);
export type MembershipSource = z.infer<typeof MembershipSourceSchema>;

export const PaymentStatusSchema = z.enum([
  "created",
  "pending",
  "verified",
  "failed",
  "cancelled",
  "refunded"
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const PaymentProviderSchema = z.enum(["zapupi", "stripe", "sslcommerz", "bkash", "manual_pending"]);
export type PaymentProvider = z.infer<typeof PaymentProviderSchema>;

export const ContentAccessLevelSchema = z.enum(["free", "vip_only"]);
export type ContentAccessLevel = z.infer<typeof ContentAccessLevelSchema>;

export const ContentTypeSchema = z.enum(["movie", "series", "season", "episode", "category"]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const VipBenefitsSchema = z.object({
  vipOnlyMovies: z.boolean().default(true),
  vipOnlySeriesAndEpisodes: z.boolean().default(true),
  vipOnlyCategories: z.boolean().default(true),
  adFreeExperience: z.boolean().default(true),
  premiumPlayerFeatures: z.boolean().default(true),
  exclusiveProfileThemes: z.boolean().default(true),
  vipBadge: z.boolean().default(true),
  priorityFeatureAccess: z.boolean().default(true),
  customBenefits: z.array(z.string().trim().min(1).max(160)).default([])
});

export const VipPlanInputSchema = z.object({
  planId: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/i).optional(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().min(4).max(500),
  price: z.number().nonnegative().max(1000000),
  currency: z.string().trim().min(3).max(6).default("INR").transform((s) => s.toUpperCase()),
  durationDays: z.number().int().min(1).max(3650),
  preset: PlanPresetSchema.default("custom_duration"),
  benefits: VipBenefitsSchema.default({}),
  isActive: z.boolean().default(true)
});
export type VipPlanInput = z.infer<typeof VipPlanInputSchema>;

export interface VipPlan {
  planId: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  durationDays: number;
  preset: PlanPreset;
  benefits: z.infer<typeof VipBenefitsSchema>;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface VipMembership {
  membershipId: string;
  uid: string;
  planId: string;
  planName?: string;
  status: MembershipStatus;
  source: MembershipSource;
  startsAt: string;
  expiresAt: string;
  createdAt: string | null;
  updatedAt: string | null;
  paymentReference: string | null;
  grantedBy: string | null;
  lastModifiedBy: string | null;
  notes?: string;
}

export interface VipPayment {
  paymentId: string;
  orderId: string;
  uid: string;
  planId: string;
  planName?: string;
  amount: number;
  currency: string;
  provider: PaymentProvider;
  providerSessionId?: string;
  providerTransactionId?: string;
  status: PaymentStatus;
  idempotencyKey?: string;
  webhookEventId?: string;
  createdAt: string | null;
  updatedAt: string | null;
  verifiedAt?: string | null;
  refundedAt?: string | null;
  failureReason?: string;
}

export const VipNotificationEventSchema = z.enum([
  "vip_activated",
  "vip_renewed",
  "vip_expiring_soon",
  "vip_expired",
  "vip_suspended",
  "vip_restored",
  "vip_revoked",
  "vip_benefits_announced"
]);
export type VipNotificationEvent = z.infer<typeof VipNotificationEventSchema>;

export const AdminVipActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("grant"),
    planId: z.string().trim().min(1).max(64),
    durationDays: z.number().int().min(1).max(3650).optional(),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("revoke"),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("suspend"),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("restore"),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("extend"),
    extendDays: z.number().int().min(1).max(3650).optional(),
    expiresAt: z.string().datetime().optional(),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("change_plan"),
    planId: z.string().trim().min(1).max(64),
    recalculateExpiry: z.boolean().optional().default(false),
    notes: z.string().trim().max(500).optional().default("")
  }),
  z.object({
    action: z.literal("update_notes"),
    notes: z.string().trim().max(500)
  })
]);

export const CheckoutRequestSchema = z.object({
  planId: z.string().trim().min(1).max(64),
  provider: PaymentProviderSchema.default("zapupi"),
  renewalMode: z.enum(["extend_from_current", "start_from_now"]).default("extend_from_current")
});

export const VerifyPaymentRequestSchema = z.object({
  orderId: z.string().trim().min(3).max(128),
  provider: PaymentProviderSchema,
  providerSessionId: z.string().trim().max(256).optional(),
  providerTransactionId: z.string().trim().max(256).optional()
});

export const CreateRedeemCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{4,32}$/, "Code must be 4-32 uppercase letters, numbers, '-' or '_'.")
    .optional(),
  durationDays: z.number().int().min(1).max(3650),
  maxUses: z.number().int().min(1).max(10000).default(1),
  expiresAt: z.string().datetime().nullable().optional().default(null),
  planName: z.string().trim().max(80).optional().default("VIP Redeem Pass"),
  notes: z.string().trim().max(300).optional().default(""),
  isActive: z.boolean().optional().default(true)
});

export const RedeemCodeRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(4)
    .max(32)
});

export const AdminGatewayConfigSchema = z.object({
  provider: z.enum(["zapupi", "stripe"]),
  enabled: z.boolean().optional().default(true),
  clear: z.boolean().optional().default(false),
  zapKey: z.string().trim().max(256).optional(),
  zapWebhookSecret: z.string().trim().max(256).optional(),
  stripeSecretKey: z.string().trim().max(256).optional(),
  stripeWebhookSecret: z.string().trim().max(256).optional()
});
