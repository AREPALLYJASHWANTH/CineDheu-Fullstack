import { z } from "zod";
import { AI_KNOWLEDGE_CATEGORIES } from "../constants";

export const UserRoleSchema = z.enum(["user", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ReviewStatusSchema = z.enum(["pending", "approved", "rejected", "hidden"]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const ReviewSubmissionSchema = z.object({
  mediaId: z.string().trim().min(1).max(128),
  contentUrl: z.string().trim().url().max(1000),
  title: z.string().trim().min(1).max(200),
  rating: z.number().int().min(1).max(10),
  comment: z.string().trim().min(3).max(1200)
});

export const BroadcastTypeSchema = z.enum([
  "app_update",
  "maintenance",
  "announcement",
  "security_notice",
  "vip_benefits_announced"
]);
export type BroadcastType = z.infer<typeof BroadcastTypeSchema>;

export const BroadcastStatusSchema = z.enum([
  "draft",
  "scheduled",
  "publishing",
  "sent",
  "partial",
  "failed",
  "cancelled"
]);
export type BroadcastStatus = z.infer<typeof BroadcastStatusSchema>;

export const BroadcastCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(3).max(2000),
  type: BroadcastTypeSchema.default("announcement"),
  version: z.string().trim().max(40).optional().default(""),
  channel: z.enum(["", "stable", "beta"]).optional().default(""),
  downloadUrl: z.string().trim().max(2000).optional().default(""),
  releaseNotes: z.string().trim().max(2000).optional().default(""),
  link: z.string().trim().max(500).optional().default(""),
  audience: z.enum(["all_active_users", "vip_members", "free_members"]).optional().default("all_active_users"),
  scheduledFor: z.string().datetime().nullable().optional().default(null),
  publishImmediately: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().max(128).optional()
});

export const AiCategoryIdSchema = z.enum(
  AI_KNOWLEDGE_CATEGORIES.map((c) => c.id) as [string, ...string[]]
);

export const AiKnowledgeInputSchema = z.object({
  category: z.string().trim().min(2).max(80),
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(3).max(2000),
  keywordsEn: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  keywordsBn: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  active: z.boolean().default(true)
});

export const AppConfigPatchSchema = z.object({
  appName: z.string().trim().min(2).max(80).optional(),
  supportEmail: z.string().trim().max(160).optional(),
  banner: z.string().trim().max(300).optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceHeadline: z.string().trim().max(120).optional(),
  maintenanceMessage: z.string().trim().max(800).optional(),
  maintenanceStatusNote: z.string().trim().max(240).optional(),
  expectedReopenAt: z.string().datetime().nullable().optional(),
  defaultQuality: z.enum(["auto", "4K", "1080p", "720p", "480p"]).optional(),
  defaultAutoplayNext: z.boolean().optional(),
  allowedDownloadHosts: z.array(z.string().trim().min(3).max(160)).max(50).optional(),
  hiddenSections: z.array(z.string().trim()).optional(),
  sectionOrder: z.array(z.string().trim()).optional(),
  hiddenOtt: z.array(z.string().trim()).optional(),
  ottOrder: z.array(z.string().trim()).optional(),
  hiddenGenres: z.array(z.string().trim()).optional(),
  genreOrder: z.array(z.string().trim()).optional(),
  hiddenLanguages: z.array(z.string().trim()).optional(),
  languageOrder: z.array(z.string().trim()).optional(),
  vipCategories: z.array(z.string().trim()).optional(),
  featureFlags: z
    .object({
      guestBrowsing: z.boolean().optional(),
      reviewsEnabled: z.boolean().optional(),
      aiEnabled: z.boolean().optional(),
      downloadsEnabled: z.boolean().optional(),
      requireEmailVerification: z.boolean().optional(),
      vipSubscriptionsEnabled: z.boolean().optional(),
      googleSignInEnabled: z.boolean().optional()
    })
    .optional(),
  promoBanner: z
    .object({
      enabled: z.boolean().default(false),
      eyebrow: z.string().trim().max(40).default("Featured Spotlight"),
      title: z.string().trim().max(120).default(""),
      subtitle: z.string().trim().max(240).default(""),
      ctaLabel: z.string().trim().max(40).default("Explore Now"),
      ctaHref: z.string().trim().max(300).default("/vip"),
      imageUrl: z.string().trim().max(1000).default("")
    })
    .optional()
});

export const UserRequestInputSchema = z.object({
  kind: z.literal("request"),
  title: z.string().trim().min(2).max(160),
  mediaType: z.enum(["movie", "series", "natok", "anime"]).default("movie"),
  language: z.string().trim().max(60).optional().default(""),
  notes: z.string().trim().max(500).optional().default("")
});

export const StreamReportInputSchema = z.object({
  kind: z.literal("report"),
  contentUrl: z.string().trim().url().max(1000),
  title: z.string().trim().min(1).max(200),
  episodeId: z.string().trim().max(60).optional().default("0"),
  server: z.string().trim().max(120).optional().default(""),
  streamUrl: z.string().trim().max(1000).optional().default(""),
  reason: z.string().trim().min(2).max(300)
});

export const FeedbackModerationSchema = z.object({
  kind: z.enum(["request", "report"]),
  id: z.string().trim().min(1).max(120),
  status: z.enum(["pending", "in_progress", "resolved", "rejected"]),
  adminNote: z.string().trim().max(400).optional().default("")
});

export const CatalogueOverrideInputSchema = z.object({
  contentUrl: z.string().trim().url().max(1000),
  title: z.string().trim().max(200).optional(),
  subtitle: z.string().trim().max(200).optional(),
  type: z.string().trim().max(40).optional(),
  quality: z.string().trim().max(60).optional(),
  language: z.string().trim().max(80).optional(),
  rating: z.string().trim().max(20).optional(),
  releaseYear: z.string().trim().max(12).optional(),
  duration: z.string().trim().max(40).optional(),
  certification: z.string().trim().max(24).optional(),
  genres: z.array(z.string().trim().max(40)).max(20).optional(),
  poster: z.string().trim().max(1000).optional(),
  backdrop: z.string().trim().max(1000).optional(),
  synopsis: z.string().trim().max(3000).optional(),
  trailerYoutubeId: z.string().trim().max(40).optional(),
  seoTitle: z.string().trim().max(160).optional(),
  seoDescription: z.string().trim().max(320).optional(),
  featured: z.boolean().optional(),
  pinned: z.boolean().optional(),
  hidden: z.boolean().optional(),
  published: z.boolean().optional(),
  accessLevel: z.enum(["free", "vip_only"]).optional(),
  vipSeasonNumbers: z.array(z.string().trim()).optional(),
  vipEpisodeIds: z.array(z.string().trim()).optional()
});
