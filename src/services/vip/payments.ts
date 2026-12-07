import crypto from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";
import type { Messaging } from "firebase-admin/messaging";
import type { PaymentProvider, PaymentStatus, VipPlan } from "@/lib/schemas/vip";
import {
  computeMembershipWindow,
  getUserVipEvaluation,
  normalizeMembershipDoc,
  syncUserVipMirrorAndClaim,
  vipNotificationCopy
} from "@/services/vip/entitlements";
import { dispatchIdempotentUserNotification } from "@/services/notifications";
import { writeVipAudit } from "@/services/audit";
import { normalizeUrl } from "@/lib/utils";

export interface CheckoutOrderContext {
  orderId: string;
  uid: string;
  email: string;
  plan: VipPlan;
  appBaseUrl: string;
  renewalMode: "extend_from_current" | "start_from_now";
}

export interface CreateCheckoutResult {
  configured: boolean;
  provider: PaymentProvider;
  orderId: string;
  status: PaymentStatus;
  checkoutUrl?: string;
  providerSessionId?: string;
  message: string;
}

export interface VerifiedWebhookOutcome {
  valid: boolean;
  eventId: string;
  orderId: string;
  outcome: "verified" | "failed" | "cancelled" | "refunded" | "ignored";
  providerTransactionId?: string;
  providerSessionId?: string;
  verifiedAmount?: number;
  failureReason?: string;
  rawSummary?: Record<string, unknown>;
}

export interface ServerGatewaySecrets {
  zapupi: {
    apiKey: string;
    webhookSecret: string;
    enabled: boolean;
    source: "env" | "admin_panel" | "none";
  };
  stripe: {
    secretKey: string;
    webhookSecret: string;
    enabled: boolean;
    source: "env" | "admin_panel" | "none";
  };
}

export function maskSecret(value?: string | null): string {
  const s = (value || "").trim();
  if (!s) return "";
  if (s.length <= 4) return "••••";
  return `••••${s.slice(-4)}`;
}

export async function loadServerGatewaySecrets(db?: Firestore | null): Promise<ServerGatewaySecrets> {
  let docData: Record<string, any> = {};
  if (db) {
    try {
      const snap = await db.collection("privateServerConfig").doc("paymentGateways").get();
      if (snap.exists) docData = snap.data() || {};
    } catch {
      // ignore read failures cleanly
    }
  }

  const adminZap = (docData.zapupi || {}) as Record<string, any>;
  const envZapKey = process.env.ZAPUPI_API_KEY?.trim() || "";
  const adminZapKey = typeof adminZap.zapKey === "string" ? adminZap.zapKey.trim() : "";
  const zapKey = adminZapKey || envZapKey;
  const zapWebhookSecret =
    (typeof adminZap.webhookSecret === "string" ? adminZap.webhookSecret.trim() : "") ||
    process.env.ZAPUPI_WEBHOOK_SECRET?.trim() ||
    "";
  const zapEnabled = adminZap.enabled !== false && Boolean(zapKey);

  const adminStripe = (docData.stripe || {}) as Record<string, any>;
  const envStripeKey = process.env.STRIPE_SECRET_KEY?.trim() || "";
  const envStripeHook = process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
  const adminStripeKey = typeof adminStripe.secretKey === "string" ? adminStripe.secretKey.trim() : "";
  const adminStripeHook =
    typeof adminStripe.webhookSecret === "string" ? adminStripe.webhookSecret.trim() : "";
  const stripeKey = adminStripeKey || envStripeKey;
  const stripeHook = adminStripeHook || envStripeHook;
  const stripeEnabled = adminStripe.enabled !== false && Boolean(stripeKey && stripeHook);

  return {
    zapupi: {
      apiKey: zapEnabled ? zapKey : "",
      webhookSecret: zapWebhookSecret,
      enabled: zapEnabled,
      source: adminZapKey ? "admin_panel" : envZapKey ? "env" : "none"
    },
    stripe: {
      secretKey: stripeEnabled ? stripeKey : "",
      webhookSecret: stripeEnabled ? stripeHook : "",
      enabled: stripeEnabled,
      source: adminStripeKey ? "admin_panel" : envStripeKey ? "env" : "none"
    }
  };
}

export interface PaymentAdapter {
  provider: PaymentProvider;
  isConfigured(): boolean;
  configurationInstructions(): string;
  createCheckout(ctx: CheckoutOrderContext): Promise<CreateCheckoutResult>;
  verifyWebhook(headers: Headers, rawBody: string): Promise<VerifiedWebhookOutcome>;
  verifyServerOrder(params: {
    orderId: string;
    providerSessionId?: string;
    providerTransactionId?: string;
    expectedAmount: number;
    expectedCurrency: string;
  }): Promise<{
    verified: boolean;
    status: PaymentStatus;
    providerTransactionId?: string;
    verifiedAmount?: number;
    reason?: string;
  }>;
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  webhookSecret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = signatureHeader.split(",").map((p) => p.trim());
  const timestampStr = parts.find((p) => p.startsWith("t="))?.slice(2);
  const v1Sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp) || !v1Sigs.length) return false;
  if (Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const expectedHex = crypto
    .createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  return v1Sigs.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, "hex");
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

export class StripePaymentAdapter implements PaymentAdapter {
  provider: PaymentProvider = "stripe";
  private readonly overrideSecretKey?: string;
  private readonly overrideWebhookSecret?: string;

  constructor(opts?: { secretKey?: string; webhookSecret?: string }) {
    this.overrideSecretKey = opts?.secretKey?.trim() || undefined;
    this.overrideWebhookSecret = opts?.webhookSecret?.trim() || undefined;
  }

  private getSecretKey(): string {
    return this.overrideSecretKey || process.env.STRIPE_SECRET_KEY?.trim() || "";
  }

  private getWebhookSecret(): string {
    return this.overrideWebhookSecret || process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
  }

  isConfigured(): boolean {
    return Boolean(this.getSecretKey() && this.getWebhookSecret());
  }

  configurationInstructions(): string {
    return "Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in server env or configure Stripe in Admin -> VIP -> Gateways.";
  }

  async createCheckout(ctx: CheckoutOrderContext): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        provider: "stripe",
        orderId: ctx.orderId,
        status: "created",
        message: "Stripe payment credentials are not configured on this server."
      };
    }

    const secretKey = this.getSecretKey();
    const zeroDecimal = ["JPY", "KRW", "VND"].includes(ctx.plan.currency.toUpperCase());
    const unitAmount = zeroDecimal ? Math.round(ctx.plan.price) : Math.round(ctx.plan.price * 100);

    const form = new URLSearchParams();
    form.set("mode", "payment");
    form.set("success_url", `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&provider=stripe&session_id={CHECKOUT_SESSION_ID}`);
    form.set("cancel_url", `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&cancelled=1`);
    form.set("client_reference_id", ctx.orderId);
    if (ctx.email) form.set("customer_email", ctx.email);
    form.set("line_items[0][price_data][currency]", ctx.plan.currency.toLowerCase());
    form.set("line_items[0][price_data][unit_amount]", String(unitAmount));
    form.set("line_items[0][price_data][product_data][name]", `NovaFilm ${ctx.plan.name}`);
    form.set("line_items[0][price_data][product_data][description]", ctx.plan.description);
    form.set("line_items[0][quantity]", "1");
    form.set("metadata[orderId]", ctx.orderId);
    form.set("metadata[uid]", ctx.uid);
    form.set("metadata[planId]", ctx.plan.planId);
    form.set("metadata[renewalMode]", ctx.renewalMode);

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15000)
    });

    const data = (await res.json()) as Record<string, any>;
    if (!res.ok || !data.url) {
      throw new Error(data.error?.message || `Stripe checkout creation failed (HTTP ${res.status}).`);
    }

    return {
      configured: true,
      provider: "stripe",
      orderId: ctx.orderId,
      status: "pending",
      checkoutUrl: String(data.url),
      providerSessionId: String(data.id || ""),
      message: "Stripe checkout session created."
    };
  }

  async verifyWebhook(headers: Headers, rawBody: string): Promise<VerifiedWebhookOutcome> {
    const secret = this.getWebhookSecret();
    const sig = headers.get("stripe-signature") || "";
    if (!verifyStripeWebhookSignature(rawBody, sig, secret)) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Invalid Stripe signature." };
    }
    const event = JSON.parse(rawBody) as Record<string, any>;
    const eventId = String(event.id || "");
    const type = String(event.type || "");
    const obj = (event.data?.object || {}) as Record<string, any>;
    const orderId = String(obj.metadata?.orderId || obj.client_reference_id || "");

    if (type === "checkout.session.completed" && obj.payment_status === "paid") {
      return {
        valid: true,
        eventId,
        orderId,
        outcome: "verified",
        providerSessionId: String(obj.id || ""),
        providerTransactionId: String(obj.payment_intent || obj.id || "")
      };
    }
    if (type === "checkout.session.expired") {
      return { valid: true, eventId, orderId, outcome: "cancelled", failureReason: "Checkout session expired." };
    }
    if (type === "charge.refunded" || type === "refund.created") {
      return {
        valid: true,
        eventId,
        orderId: String(obj.metadata?.orderId || ""),
        outcome: "refunded",
        providerTransactionId: String(obj.payment_intent || obj.id || "")
      };
    }
    return { valid: true, eventId, orderId, outcome: "ignored" };
  }

  async verifyServerOrder(params: {
    orderId: string;
    providerSessionId?: string;
    expectedAmount: number;
    expectedCurrency: string;
  }) {
    if (!this.isConfigured() || !params.providerSessionId) {
      return { verified: false, status: "pending" as PaymentStatus, reason: "Stripe session ID or credentials missing." };
    }
    const res = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(params.providerSessionId)}`,
      {
        headers: { Authorization: `Bearer ${this.getSecretKey()}` },
        signal: AbortSignal.timeout(12000)
      }
    );
    if (!res.ok) {
      return { verified: false, status: "pending" as PaymentStatus, reason: `Stripe API returned ${res.status}.` };
    }
    const session = (await res.json()) as Record<string, any>;
    if (session.metadata?.orderId && session.metadata.orderId !== params.orderId) {
      return { verified: false, status: "failed" as PaymentStatus, reason: "Order ID mismatch." };
    }
    if (session.payment_status === "paid") {
      return {
        verified: true,
        status: "verified" as PaymentStatus,
        providerTransactionId: String(session.payment_intent || session.id)
      };
    }
    return {
      verified: false,
      status: (session.status === "expired" ? "cancelled" : "pending") as PaymentStatus,
      reason: `Stripe session status is ${session.payment_status || session.status}.`
    };
  }
}

export function verifySslCommerzIpnSignature(
  params: Record<string, string>,
  storePassword: string
): boolean {
  const verifySign = params.verify_sign;
  const verifyKey = params.verify_key;
  if (!verifySign || !verifyKey || !storePassword) return false;

  const keys = verifyKey.split(",").map((k) => k.trim()).filter(Boolean);
  const hashMap: Record<string, string> = {};
  for (const k of keys) {
    hashMap[k] = params[k] ?? "";
  }
  hashMap.store_passwd = crypto.createHash("md5").update(storePassword).digest("hex");

  const sortedString = Object.keys(hashMap)
    .sort()
    .map((k) => `${k}=${hashMap[k]}`)
    .join("&");

  const computed = crypto.createHash("md5").update(sortedString).digest("hex");
  const a = Buffer.from(computed.toLowerCase());
  const b = Buffer.from(verifySign.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class SslCommerzPaymentAdapter implements PaymentAdapter {
  provider: PaymentProvider = "sslcommerz";

  private baseUrl(): string {
    return process.env.SSLCOMMERZ_SANDBOX === "false"
      ? "https://securepay.sslcommerz.com"
      : "https://sandbox.sslcommerz.com";
  }

  isConfigured(): boolean {
    return Boolean(process.env.SSLCOMMERZ_STORE_ID?.trim() && process.env.SSLCOMMERZ_STORE_PASSWORD?.trim());
  }

  configurationInstructions(): string {
    return "Set SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD (and optional SSLCOMMERZ_SANDBOX=true/false) in server environment variables.";
  }

  async createCheckout(ctx: CheckoutOrderContext): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        provider: "sslcommerz",
        orderId: ctx.orderId,
        status: "created",
        message: "SSLCommerz merchant credentials are not configured on this server."
      };
    }

    const body = new URLSearchParams({
      store_id: process.env.SSLCOMMERZ_STORE_ID!.trim(),
      store_passwd: process.env.SSLCOMMERZ_STORE_PASSWORD!.trim(),
      total_amount: String(ctx.plan.price),
      currency: ctx.plan.currency.toUpperCase(),
      tran_id: ctx.orderId,
      success_url: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&provider=sslcommerz`,
      fail_url: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&failed=1`,
      cancel_url: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&cancelled=1`,
      ipn_url: `${ctx.appBaseUrl}/api/webhooks/payments/sslcommerz`,
      product_name: `NovaFilm ${ctx.plan.name}`,
      product_category: "VIP Membership",
      product_profile: "non-physical-goods",
      cus_name: ctx.email || ctx.uid,
      cus_email: ctx.email || "member@novafilm.app",
      cus_add1: "Dhaka",
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      cus_phone: "01700000000",
      shipping_method: "NO",
      value_a: ctx.uid,
      value_b: ctx.plan.planId,
      value_c: ctx.renewalMode
    });

    const res = await fetch(`${this.baseUrl()}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(15000)
    });
    const json = (await res.json()) as Record<string, any>;
    if (json.status !== "SUCCESS" || !json.GatewayPageURL) {
      throw new Error(json.failedreason || "SSLCommerz session initiation failed.");
    }

    return {
      configured: true,
      provider: "sslcommerz",
      orderId: ctx.orderId,
      status: "pending",
      checkoutUrl: String(json.GatewayPageURL),
      providerSessionId: String(json.sessionkey || ""),
      message: "SSLCommerz gateway session created."
    };
  }

  async verifyWebhook(_headers: Headers, rawBody: string): Promise<VerifiedWebhookOutcome> {
    const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD?.trim() || "";
    if (!this.isConfigured()) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "SSLCommerz not configured." };
    }
    const form = new URLSearchParams(rawBody);
    const params: Record<string, string> = {};
    form.forEach((v, k) => {
      params[k] = v;
    });

    if (!verifySslCommerzIpnSignature(params, storePassword)) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Invalid SSLCommerz verify_sign." };
    }

    const orderId = params.tran_id || "";
    const valId = params.val_id || "";
    const status = (params.status || "").toUpperCase();
    const eventId = `ssl_${valId || orderId}_${status}`;

    if (status === "CANCELLED") {
      return { valid: true, eventId, orderId, outcome: "cancelled", failureReason: "Cancelled by user." };
    }
    if (status === "FAILED") {
      return { valid: true, eventId, orderId, outcome: "failed", failureReason: params.error || "Payment failed." };
    }
    if ((status === "VALID" || status === "VALIDATED") && valId) {
      const check = await this.verifyServerOrder({
        orderId,
        providerTransactionId: valId,
        expectedAmount: Number(params.amount || 0),
        expectedCurrency: params.currency || "INR"
      });
      if (check.verified) {
        return {
          valid: true,
          eventId,
          orderId,
          outcome: "verified",
          providerTransactionId: check.providerTransactionId
        };
      }
      return { valid: true, eventId, orderId, outcome: "failed", failureReason: check.reason };
    }
    return { valid: true, eventId, orderId, outcome: "ignored" };
  }

  async verifyServerOrder(params: {
    orderId: string;
    providerTransactionId?: string;
    expectedAmount: number;
    expectedCurrency: string;
  }) {
    if (!this.isConfigured() || !params.providerTransactionId) {
      return { verified: false, status: "pending" as PaymentStatus, reason: "SSLCommerz val_id or credentials missing." };
    }
    const url = new URL("/validator/api/validationserverAPI.php", this.baseUrl());
    url.searchParams.set("val_id", params.providerTransactionId);
    url.searchParams.set("store_id", process.env.SSLCOMMERZ_STORE_ID!.trim());
    url.searchParams.set("store_passwd", process.env.SSLCOMMERZ_STORE_PASSWORD!.trim());
    url.searchParams.set("format", "json");

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      return { verified: false, status: "pending" as PaymentStatus, reason: `SSLCommerz validation HTTP ${res.status}.` };
    }
    const data = (await res.json()) as Record<string, any>;
    const okStatus = data.status === "VALID" || data.status === "VALIDATED";
    if (okStatus && data.tran_id === params.orderId) {
      return {
        verified: true,
        status: "verified" as PaymentStatus,
        providerTransactionId: String(data.bank_tran_id || params.providerTransactionId)
      };
    }
    return { verified: false, status: "failed" as PaymentStatus, reason: `Validation status: ${data.status}` };
  }
}

export class BkashPaymentAdapter implements PaymentAdapter {
  provider: PaymentProvider = "bkash";

  isConfigured(): boolean {
    return Boolean(
      process.env.BKASH_APP_KEY?.trim() &&
        process.env.BKASH_APP_SECRET?.trim() &&
        process.env.BKASH_USERNAME?.trim() &&
        process.env.BKASH_PASSWORD?.trim()
    );
  }

  configurationInstructions(): string {
    return "Set BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD, and BKASH_WEBHOOK_SECRET in server environment variables.";
  }

  private baseUrl(): string {
    return process.env.BKASH_SANDBOX === "false"
      ? "https://tokenized.pay.bka.sh/v1.2.0-beta"
      : "https://tokenized.sandbox.bka.sh/v1.2.0-beta";
  }

  private async grantToken(): Promise<string> {
    const res = await fetch(`${this.baseUrl()}/tokenized/checkout/token/grant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        username: process.env.BKASH_USERNAME!.trim(),
        password: process.env.BKASH_PASSWORD!.trim()
      },
      body: JSON.stringify({
        app_key: process.env.BKASH_APP_KEY!.trim(),
        app_secret: process.env.BKASH_APP_SECRET!.trim()
      }),
      signal: AbortSignal.timeout(12000)
    });
    const json = (await res.json()) as Record<string, any>;
    if (!json.id_token) throw new Error(json.statusMessage || "bKash token grant failed.");
    return String(json.id_token);
  }

  async createCheckout(ctx: CheckoutOrderContext): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        provider: "bkash",
        orderId: ctx.orderId,
        status: "created",
        message: "bKash merchant credentials are not configured on this server."
      };
    }

    const token = await this.grantToken();
    const res = await fetch(`${this.baseUrl()}/tokenized/checkout/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: token,
        "X-APP-Key": process.env.BKASH_APP_KEY!.trim()
      },
      body: JSON.stringify({
        mode: "0011",
        payerReference: ctx.uid,
        callbackURL: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&provider=bkash`,
        amount: String(ctx.plan.price),
        currency: "BDT",
        intent: "sale",
        merchantInvoiceNumber: ctx.orderId
      }),
      signal: AbortSignal.timeout(15000)
    });
    const json = (await res.json()) as Record<string, any>;
    if (!json.bkashURL) throw new Error(json.statusMessage || "bKash checkout creation failed.");

    return {
      configured: true,
      provider: "bkash",
      orderId: ctx.orderId,
      status: "pending",
      checkoutUrl: String(json.bkashURL),
      providerSessionId: String(json.paymentID || ""),
      message: "bKash checkout created."
    };
  }

  async verifyWebhook(headers: Headers, rawBody: string): Promise<VerifiedWebhookOutcome> {
    const secret = process.env.BKASH_WEBHOOK_SECRET?.trim() || "";
    const sig = headers.get("x-bkash-signature") || "";
    if (!secret || !sig) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Missing bKash webhook secret or signature." };
    }
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    const a = Buffer.from(expected.toLowerCase());
    const b = Buffer.from(sig.toLowerCase());
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Invalid bKash HMAC signature." };
    }

    const body = JSON.parse(rawBody) as Record<string, any>;
    const status = String(body.transactionStatus || body.status || "").toLowerCase();
    const orderId = String(body.merchantInvoiceNumber || body.orderId || "");
    const trxId = String(body.trxID || body.paymentID || "");
    const eventId = `bkash_${trxId || orderId}_${status}`;

    if (status === "completed") {
      return { valid: true, eventId, orderId, outcome: "verified", providerTransactionId: trxId };
    }
    if (status === "cancelled") {
      return { valid: true, eventId, orderId, outcome: "cancelled", failureReason: "Cancelled by payer." };
    }
    if (status === "failed") {
      return { valid: true, eventId, orderId, outcome: "failed", failureReason: "bKash payment failed." };
    }
    if (status === "refunded") {
      return { valid: true, eventId, orderId, outcome: "refunded", providerTransactionId: trxId };
    }
    return { valid: true, eventId, orderId, outcome: "ignored" };
  }

  async verifyServerOrder(params: {
    orderId: string;
    providerSessionId?: string;
    expectedAmount: number;
    expectedCurrency: string;
  }) {
    if (!this.isConfigured() || !params.providerSessionId) {
      return { verified: false, status: "pending" as PaymentStatus, reason: "bKash paymentID or credentials missing." };
    }
    const token = await this.grantToken();
    const res = await fetch(`${this.baseUrl()}/tokenized/checkout/payment/status`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: token,
        "X-APP-Key": process.env.BKASH_APP_KEY!.trim()
      },
      body: JSON.stringify({ paymentID: params.providerSessionId }),
      signal: AbortSignal.timeout(12000)
    });
    const json = (await res.json()) as Record<string, any>;
    if (json.transactionStatus === "Completed" && json.merchantInvoiceNumber === params.orderId) {
      return {
        verified: true,
        status: "verified" as PaymentStatus,
        providerTransactionId: String(json.trxID || params.providerSessionId)
      };
    }
    return {
      verified: false,
      status: "pending" as PaymentStatus,
      reason: `bKash status: ${json.transactionStatus || json.statusMessage}`
    };
  }
}

export class ZapUpiPaymentAdapter implements PaymentAdapter {
  provider: PaymentProvider = "zapupi";
  private readonly overrideApiKey?: string;
  private readonly overrideWebhookSecret?: string;

  constructor(opts?: { apiKey?: string; webhookSecret?: string }) {
    this.overrideApiKey = opts?.apiKey?.trim() || undefined;
    this.overrideWebhookSecret = opts?.webhookSecret?.trim() || undefined;
  }

  private getApiKey(): string {
    return this.overrideApiKey || process.env.ZAPUPI_API_KEY?.trim() || "";
  }

  private getWebhookSecret(): string {
    return this.overrideWebhookSecret || process.env.ZAPUPI_WEBHOOK_SECRET?.trim() || "";
  }

  private baseUrl(): string {
    return (process.env.ZAPUPI_API_BASE_URL?.trim() || "https://pay.zapupi.com/api").replace(/\/$/, "");
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  configurationInstructions(): string {
    return "Configure your ZapUPI Key (zap_key) in Admin -> VIP -> Gateways (or set ZAPUPI_API_KEY in server env). Supports INR UPI payments via pay.zapupi.com.";
  }

  async createCheckout(ctx: CheckoutOrderContext): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        provider: "zapupi",
        orderId: ctx.orderId,
        status: "created",
        message: "ZapUPI API key is not configured on this server."
      };
    }
    if (ctx.plan.currency.toUpperCase() !== "INR") {
      throw new Error("ZapUPI only accepts plans priced in INR.");
    }

    const res = await fetch(`${this.baseUrl()}/create-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        zap_key: this.getApiKey(),
        order_id: ctx.orderId,
        amount: ctx.plan.price.toFixed(2),
        remark: `NovaFilm ${ctx.plan.name} | ${ctx.uid}`.slice(0, 120),
        success_url: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&provider=zapupi`,
        failed_url: `${ctx.appBaseUrl}/vip?orderId=${encodeURIComponent(ctx.orderId)}&failed=1`,
        webhook_url: `${ctx.appBaseUrl}/api/webhooks/payments/zapupi`
      }),
      signal: AbortSignal.timeout(15000)
    });

    const data = (await res.json()) as Record<string, any>;
    const okStatus = String(data.status || "").toLowerCase() === "success";
    const paymentUrl = normalizeUrl(data.payment_url || data.url || "");
    if (!res.ok || !okStatus || !paymentUrl) {
      throw new Error(String(data.message || `ZapUPI checkout creation failed (HTTP ${res.status}).`));
    }

    return {
      configured: true,
      provider: "zapupi",
      orderId: ctx.orderId,
      status: "pending",
      checkoutUrl: paymentUrl,
      providerSessionId: String(data.pay_id || ctx.orderId),
      message: String(data.message || "ZapUPI payment order created.")
    };
  }

  async verifyServerOrder(params: {
    orderId: string;
    providerSessionId?: string;
    providerTransactionId?: string;
    expectedAmount: number;
    expectedCurrency: string;
  }) {
    if (!this.isConfigured()) {
      return { verified: false, status: "pending" as PaymentStatus, reason: "ZapUPI API key is not configured." };
    }
    if (params.expectedCurrency.toUpperCase() !== "INR") {
      return { verified: false, status: "failed" as PaymentStatus, reason: "ZapUPI expects INR currency." };
    }

    const res = await fetch(`${this.baseUrl()}/order-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        zap_key: this.getApiKey(),
        order_id: params.orderId
      }),
      signal: AbortSignal.timeout(12000)
    });

    if (!res.ok) {
      return {
        verified: false,
        status: "pending" as PaymentStatus,
        reason: `ZapUPI order-status returned HTTP ${res.status}.`
      };
    }

    const json = (await res.json()) as Record<string, any>;
    const payload = (json.data && typeof json.data === "object" ? json.data : json) as Record<string, any>;
    const remoteOrderId = String(payload.order_id || params.orderId);
    if (remoteOrderId !== params.orderId) {
      return { verified: false, status: "failed" as PaymentStatus, reason: "ZapUPI order ID mismatch." };
    }

    const rawStatus = String(payload.status || "").toLowerCase();
    const paidAmt = Number(payload.pay_amount ?? payload.amount ?? 0);
    const txnId = String(payload.utr || payload.txn_id || params.providerTransactionId || "");

    if (rawStatus === "success") {
      if (!Number.isFinite(paidAmt) || paidAmt < params.expectedAmount) {
        return {
          verified: false,
          status: "failed" as PaymentStatus,
          reason: `ZapUPI amount (${paidAmt}) is below required INR ${params.expectedAmount}.`
        };
      }
      return {
        verified: true,
        status: "verified" as PaymentStatus,
        providerTransactionId: txnId,
        verifiedAmount: paidAmt
      };
    }

    if (rawStatus === "failed" || rawStatus === "cancelled" || rawStatus === "expired") {
      return {
        verified: false,
        status: "failed" as PaymentStatus,
        reason: `ZapUPI status is ${payload.status}.`
      };
    }

    return {
      verified: false,
      status: "pending" as PaymentStatus,
      reason: `ZapUPI status is ${payload.status || "Pending"}.`
    };
  }

  async verifyWebhook(headers: Headers, rawBody: string): Promise<VerifiedWebhookOutcome> {
    if (!this.isConfigured()) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "ZapUPI not configured." };
    }
    const configuredSecret = this.getWebhookSecret();
    if (configuredSecret) {
      const provided = headers.get("x-zapupi-secret") || headers.get("x-webhook-secret") || "";
      const a = Buffer.from(configuredSecret);
      const b = Buffer.from(provided);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Invalid ZapUPI webhook secret." };
      }
    }

    let body: Record<string, any>;
    try {
      body = JSON.parse(rawBody) as Record<string, any>;
    } catch {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Invalid ZapUPI webhook JSON." };
    }

    const orderId = String(body.order_id || "").trim();
    if (!orderId) {
      return { valid: false, eventId: "", orderId: "", outcome: "ignored", failureReason: "Missing order_id in webhook." };
    }

    // Security invariant: never trust unauthenticated webhook POST blindly; confirm via pay.zapupi.com/api/order-status.
    const serverCheck = await this.verifyServerOrder({
      orderId,
      providerTransactionId: String(body.utr || body.txn_id || ""),
      expectedAmount: 0,
      expectedCurrency: "INR"
    });

    const txnRef = serverCheck.providerTransactionId || String(body.utr || body.txn_id || "");
    const eventId = `zapupi_${orderId}_${serverCheck.status}_${txnRef || "none"}`;

    if (serverCheck.verified) {
      return {
        valid: true,
        eventId,
        orderId,
        outcome: "verified",
        verifiedAmount: serverCheck.verifiedAmount,
        providerTransactionId: txnRef
      };
    }

    if (serverCheck.status === "failed") {
      return {
        valid: true,
        eventId,
        orderId,
        outcome: "failed",
        failureReason: serverCheck.reason
      };
    }

    return {
      valid: true,
      eventId,
      orderId,
      outcome: "ignored",
      failureReason: serverCheck.reason
    };
  }
}

export function getPaymentAdapter(
  provider: PaymentProvider,
  secrets?: ServerGatewaySecrets
): PaymentAdapter | null {
  if (provider === "zapupi") {
    return secrets
      ? new ZapUpiPaymentAdapter({
          apiKey: secrets.zapupi.enabled ? secrets.zapupi.apiKey : "",
          webhookSecret: secrets.zapupi.webhookSecret
        })
      : new ZapUpiPaymentAdapter();
  }
  if (provider === "stripe") {
    return secrets
      ? new StripePaymentAdapter({
          secretKey: secrets.stripe.enabled ? secrets.stripe.secretKey : "",
          webhookSecret: secrets.stripe.webhookSecret
        })
      : new StripePaymentAdapter();
  }
  if (provider === "sslcommerz") return new SslCommerzPaymentAdapter();
  if (provider === "bkash") return new BkashPaymentAdapter();
  return null;
}

export async function resolvePaymentAdapter(
  provider: PaymentProvider,
  db?: Firestore | null
): Promise<PaymentAdapter | null> {
  const secrets = await loadServerGatewaySecrets(db);
  return getPaymentAdapter(provider, secrets);
}

export interface ConfiguredPaymentProviderInfo {
  provider: PaymentProvider;
  label: string;
  configured: boolean;
  enabled: boolean;
  source?: "env" | "admin_panel" | "none";
  instructions: string;
}

export interface PublicPaymentProviderInfo {
  provider: PaymentProvider;
  label: string;
  configured: boolean;
}

/**
 * Strips internal admin setup instructions and unconfigured gateways for public user-facing responses.
 */
export function toPublicPaymentProviders(
  providers: ConfiguredPaymentProviderInfo[]
): PublicPaymentProviderInfo[] {
  return providers
    .filter((p) => p.configured && p.enabled)
    .map((p) => ({
      provider: p.provider,
      label: p.label,
      configured: true
    }));
}

export async function getConfiguredPaymentProviders(
  db?: Firestore | null
): Promise<ConfiguredPaymentProviderInfo[]> {
  const secrets = await loadServerGatewaySecrets(db);
  const zap = new ZapUpiPaymentAdapter({
    apiKey: secrets.zapupi.apiKey,
    webhookSecret: secrets.zapupi.webhookSecret
  });
  const stripe = new StripePaymentAdapter({
    secretKey: secrets.stripe.secretKey,
    webhookSecret: secrets.stripe.webhookSecret
  });
  const ssl = new SslCommerzPaymentAdapter();
  const bkash = new BkashPaymentAdapter();

  const items: ConfiguredPaymentProviderInfo[] = [
    {
      provider: zap.provider,
      label: "ZapUPI (INR / UPI)",
      configured: zap.isConfigured() && secrets.zapupi.enabled,
      enabled: secrets.zapupi.enabled,
      source: secrets.zapupi.source,
      instructions: zap.configurationInstructions()
    },
    {
      provider: stripe.provider,
      label: "Stripe (Cards / International & INR)",
      configured: stripe.isConfigured() && secrets.stripe.enabled,
      enabled: secrets.stripe.enabled,
      source: secrets.stripe.source,
      instructions: stripe.configurationInstructions()
    }
  ];

  // Include optional secondary gateways only if configured in server environment
  if (ssl.isConfigured()) {
    items.push({
      provider: ssl.provider,
      label: "SSLCommerz",
      configured: true,
      enabled: true,
      source: "env",
      instructions: ssl.configurationInstructions()
    });
  }
  if (bkash.isConfigured()) {
    items.push({
      provider: bkash.provider,
      label: "bKash",
      configured: true,
      enabled: true,
      source: "env",
      instructions: bkash.configurationInstructions()
    });
  }
  return items;
}

/**
 * Atomic, idempotent payment verification + VIP activation/renewal/refund handler.
 * Duplicate webhook events with the same `eventId` are suppressed with zero side effects.
 */
export async function applyVerifiedPaymentOutcome(opts: {
  db: Firestore;
  auth: Auth | null;
  messaging: Messaging | null;
  eventId: string;
  orderId: string;
  outcome: "verified" | "failed" | "cancelled" | "refunded";
  provider: PaymentProvider;
  providerTransactionId?: string;
  providerSessionId?: string;
  verifiedAmount?: number;
  failureReason?: string;
  nowMs?: number;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  status: PaymentStatus;
  membershipId?: string;
}> {
  const { db, auth, messaging, eventId, orderId, outcome, provider } = opts;
  const nowMs = opts.nowMs ?? Date.now();
  const eventRef = db.collection("vipWebhookEvents").doc(eventId);
  const paymentRef = db.collection("vipPayments").doc(orderId);

  const txResult = await db.runTransaction(async (tx) => {
    const existingEvent = await tx.get(eventRef);
    if (existingEvent.exists) {
      const data = existingEvent.data() || {};
      return {
        duplicate: true,
        status: (data.resultingStatus || "verified") as PaymentStatus,
        uid: String(data.uid || ""),
        membershipId: String(data.membershipId || ""),
        planName: "",
        expiresAtIso: "",
        notifEvent: null as "vip_activated" | "vip_renewed" | "vip_revoked" | null
      };
    }

    const paySnap = await tx.get(paymentRef);
    if (!paySnap.exists) {
      throw new Error("PAYMENT_ORDER_NOT_FOUND");
    }
    const pay = paySnap.data() || {};
    const uid = String(pay.uid || "");
    const planId = String(pay.planId || "");
    const planName = String(pay.planName || planId);
    const durationDays = Number(pay.durationDays || 30);
    const renewalMode = (pay.renewalMode === "start_from_now" ? "start_from_now" : "extend_from_current") as
      | "extend_from_current"
      | "start_from_now";

    if (outcome === "verified") {
      if (
        typeof opts.verifiedAmount === "number" &&
        Number.isFinite(opts.verifiedAmount) &&
        opts.verifiedAmount < Number(pay.amount || 0)
      ) {
        throw new Error("PAYMENT_AMOUNT_MISMATCH");
      }
      if (pay.status === "verified") {
        // Order was already verified earlier by webhook or server check; record event idempotently
        tx.set(eventRef, {
          eventId,
          orderId,
          uid,
          provider,
          outcome,
          resultingStatus: "verified",
          membershipId: pay.membershipId || "",
          processedAt: FieldValue.serverTimestamp()
        });
        return {
          duplicate: true,
          status: "verified" as PaymentStatus,
          uid,
          membershipId: String(pay.membershipId || ""),
          planName,
          expiresAtIso: "",
          notifEvent: null
        };
      }

      const existingMembershipsSnap = await tx.get(
        db.collection("vipMemberships").where("uid", "==", uid).limit(10)
      );
      const existingList = existingMembershipsSnap.docs.map((d) =>
        normalizeMembershipDoc(d.id, d.data())
      );
      const activeExisting =
        existingList.find(
          (m) => m.status === "active" && Date.parse(m.expiresAt) > nowMs
        ) || null;

      const window = computeMembershipWindow({
        existing: activeExisting,
        durationDays,
        renewalMode,
        nowMs
      });

      const membershipRef = activeExisting
        ? db.collection("vipMemberships").doc(activeExisting.membershipId)
        : db.collection("vipMemberships").doc();
      const membershipId = membershipRef.id;
      const startsAtIso = new Date(window.startsAtMs).toISOString();
      const expiresAtIso = new Date(window.expiresAtMs).toISOString();

      tx.set(
        membershipRef,
        {
          membershipId,
          uid,
          planId,
          planName,
          status: "active",
          source: "payment",
          startsAt: startsAtIso,
          expiresAt: expiresAtIso,
          paymentReference: orderId,
          grantedBy: null,
          lastModifiedBy: `payment:${provider}`,
          updatedAt: FieldValue.serverTimestamp(),
          ...(activeExisting ? {} : { createdAt: FieldValue.serverTimestamp() })
        },
        { merge: true }
      );

      tx.set(
        paymentRef,
        {
          status: "verified",
          providerTransactionId: opts.providerTransactionId || pay.providerTransactionId || "",
          providerSessionId: opts.providerSessionId || pay.providerSessionId || "",
          webhookEventId: eventId,
          membershipId,
          verifiedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );

      tx.set(eventRef, {
        eventId,
        orderId,
        uid,
        provider,
        outcome,
        resultingStatus: "verified",
        membershipId,
        processedAt: FieldValue.serverTimestamp()
      });

      return {
        duplicate: false,
        status: "verified" as PaymentStatus,
        uid,
        membershipId,
        planName,
        expiresAtIso,
        notifEvent: (window.isRenewal ? "vip_renewed" : "vip_activated") as "vip_activated" | "vip_renewed"
      };
    }

    if (outcome === "refunded") {
      tx.set(
        paymentRef,
        {
          status: "refunded",
          refundedAt: FieldValue.serverTimestamp(),
          webhookEventId: eventId,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      const mId = String(pay.membershipId || "");
      if (mId) {
        tx.set(
          db.collection("vipMemberships").doc(mId),
          {
            status: "revoked",
            lastModifiedBy: `refund:${provider}`,
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }
      tx.set(eventRef, {
        eventId,
        orderId,
        uid,
        provider,
        outcome,
        resultingStatus: "refunded",
        membershipId: mId,
        processedAt: FieldValue.serverTimestamp()
      });
      return {
        duplicate: false,
        status: "refunded" as PaymentStatus,
        uid,
        membershipId: mId,
        planName,
        expiresAtIso: "",
        notifEvent: "vip_revoked" as const
      };
    }

    // failed or cancelled
    const nextStatus: PaymentStatus = outcome === "cancelled" ? "cancelled" : "failed";
    tx.set(
      paymentRef,
      {
        status: nextStatus,
        failureReason: opts.failureReason || "",
        webhookEventId: eventId,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    tx.set(eventRef, {
      eventId,
      orderId,
      uid,
      provider,
      outcome,
      resultingStatus: nextStatus,
      processedAt: FieldValue.serverTimestamp()
    });
    return {
      duplicate: false,
      status: nextStatus,
      uid,
      membershipId: "",
      planName,
      expiresAtIso: "",
      notifEvent: null
    };
  });

  if (!txResult.duplicate && txResult.uid) {
    if (txResult.status === "verified" || txResult.status === "refunded") {
      const { evaluation } = await getUserVipEvaluation(db, txResult.uid, nowMs);
      await syncUserVipMirrorAndClaim({ db, auth, uid: txResult.uid, evaluation });
    }
    if (txResult.notifEvent) {
      const copy = vipNotificationCopy(txResult.notifEvent, txResult.planName, txResult.expiresAtIso);
      await dispatchIdempotentUserNotification(db, messaging, txResult.uid, {
        notificationId: `${txResult.notifEvent}_${orderId}`,
        title: copy.title,
        message: copy.message,
        type: "announcement",
        vipEvent: txResult.notifEvent,
        link: "/vip"
      });
    }
    await writeVipAudit(db, {
      actorUid: `payment:${provider}`,
      actorEmail: provider,
      targetUid: txResult.uid,
      action: `vip.payment.${txResult.status}`,
      entity: orderId,
      after: {
        status: txResult.status,
        membershipId: txResult.membershipId || null,
        eventId
      }
    });
  }

  return {
    ok: true,
    duplicate: txResult.duplicate,
    status: txResult.status,
    membershipId: txResult.membershipId || undefined
  };
}
