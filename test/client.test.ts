import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { KkhayTelegram, KkhayApiError, KkhayWebhookHandler } from "../src/index.js";
import type { InvoiceData } from "../src/types.js";

describe("KkhayTelegram Client", () => {
  const dummyApiKey = "kkhay_test_key_abc123";
  const dummySecret = "whsec_supersecretkey123";
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("should initialize with valid configuration", () => {
    const client = new KkhayTelegram({
      apiKey: dummyApiKey,
      webhookSecret: dummySecret,
    });
    expect(client).toBeDefined();
    expect(client.apiKey).toBe(dummyApiKey);
    expect(client.baseUrl).toBe("https://api.kkhay.com");
  });

  it("should throw error if apiKey is missing", () => {
    expect(() => new KkhayTelegram({ apiKey: "" })).toThrow();
  });

  it("should build proper Telegram Mini App inline keyboard by default", () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const mockInvoice: InvoiceData = {
      id: "inv_12345",
      orderId: "order_999",
      amount: 15.5,
      currency: "USD",
      status: "WAITING",
      checkoutUrl: "https://kkhay.com/gateway/invoice/inv_12345",
      createdAt: new Date().toISOString(),
    };

    const keyboard = client.createInvoiceKeyboard(mockInvoice);
    expect(keyboard.inline_keyboard).toHaveLength(2);

    // Button 1: Web App payment button
    const payBtn = keyboard.inline_keyboard[0][0];
    expect(payBtn.text).toContain("Pay with Crypto");
    expect(payBtn.web_app?.url).toBe("https://kkhay.com/gateway/invoice/inv_12345");

    // Button 2: Check status callback query
    const checkBtn = keyboard.inline_keyboard[1][0];
    expect(checkBtn.callback_data).toBe("kkhay_check:inv_12345");
  });

  it("should support direct URL payment button if useMiniApp is false", () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const mockInvoice: InvoiceData = {
      id: "inv_12345",
      orderId: "order_999",
      amount: 15.5,
      currency: "USD",
      status: "WAITING",
      checkoutUrl: "https://kkhay.com/gateway/invoice/inv_12345",
      createdAt: new Date().toISOString(),
    };

    const keyboard = client.createInvoiceKeyboard(mockInvoice, { useMiniApp: false });
    const payBtn = keyboard.inline_keyboard[0][0];
    expect(payBtn.url).toBe("https://kkhay.com/gateway/invoice/inv_12345");
    expect(payBtn.web_app).toBeUndefined();
  });

  it("should format formatted HTML message for Telegram with 190+ chains", () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const mockInvoice: InvoiceData = {
      id: "inv_12345",
      orderId: "order_999",
      amount: 25.0,
      currency: "USDT",
      status: "WAITING",
      checkoutUrl: "https://kkhay.com/gateway/invoice/inv_12345",
      createdAt: new Date().toISOString(),
    };

    const result = client.formatInvoiceMessage(mockInvoice);
    expect(result.text).toContain("25.00 USDT");
    expect(result.text).toContain("order_999");
    expect(result.text).toContain("190+ Chains");
    expect(result.parse_mode).toBe("HTML");
    expect(result.reply_markup).toBeDefined();
  });

  it("should create invoice calling /v1/gateway/invoices", async () => {
    const mockResponse = {
      ok: true,
      invoice: {
        id: "inv_gateway_1",
        gatewayId: "gw_123",
        amount: 50.0,
        currency: "USD",
        status: "WAITING",
        hostedUrl: "https://kkhay.com/gateway/invoice/inv_gateway_1",
        createdAt: "2026-10-26T00:00:00Z",
      },
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockResponse),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const invoice = await client.createInvoice({
      amount: 50.0,
      currency: "USD",
      payNetwork: "base",
      payToken: "USDC",
      customerName: "Alice",
      customerEmail: "alice@example.com",
      callbackUrl: "https://example.com/webhook",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.kkhay.com/v1/gateway/invoices");
    expect(options.method).toBe("POST");
    expect(options.headers).toMatchObject({
      Accept: "application/json",
      "Content-Type": "application/json",
      "x-api-key": dummyApiKey,
      "User-Agent": "@kkhay/telegram/1.0.5 (Node.js)",
    });

    const body = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(body.payNetwork).toBe("base");
    expect(body.payToken).toBe("USDC");
    expect(body.customerName).toBe("Alice");
    expect(body.customerEmail).toBe("alice@example.com");
    expect(body.ipnCallbackUrl).toBe("https://example.com/webhook");

    expect(invoice.id).toBe("inv_gateway_1");
    expect(invoice.gatewayId).toBe("gw_123");
    expect(invoice.checkoutUrl).toBe("https://kkhay.com/gateway/invoice/inv_gateway_1");
  });

  it("should get invoice calling /v1/gateway/invoices/:id", async () => {
    const mockResponse = {
      ok: true,
      data: {
        id: "inv_status_check",
        gatewayId: "gw_456",
        amount: 100.0,
        currency: "USDT",
        status: "PAID",
        hostedUrl: "https://kkhay.com/gateway/invoice/inv_status_check",
        createdAt: "2026-10-26T00:00:00Z",
      },
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockResponse),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const invoice = await client.getInvoice("inv_status_check");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.kkhay.com/v1/gateway/invoices/inv_status_check");
    expect(options.method).toBe("GET");
    expect(invoice.id).toBe("inv_status_check");
    expect(invoice.status).toBe("PAID");
  });

  it("should check health calling /health", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ status: "ok" }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const health = await client.checkHealth();
    expect(health.status).toBe("ok");
  });

  it("should accurately verify HMAC-SHA256 signatures", () => {
    const client = new KkhayTelegram({
      apiKey: dummyApiKey,
      webhookSecret: dummySecret,
    });

    const payload = JSON.stringify({
      event: "invoice.paid",
      data: { id: "inv_test", amount: 50 },
    });

    const validSignature = createHmac("sha256", dummySecret).update(payload).digest("hex");
    const invalidSignature = "deadbeef1234567890abcdef";

    expect(client.verifyWebhookSignature(payload, validSignature)).toBe(true);
    expect(client.verifyWebhookSignature(payload, invalidSignature)).toBe(false);
  });

  it("should dispatch webhook events via KkhayWebhookHandler", async () => {
    const client = new KkhayTelegram({
      apiKey: dummyApiKey,
      webhookSecret: dummySecret,
    });

    let paidTriggered = false;

    const handler = new KkhayWebhookHandler(client, {
      onPaid: (event) => {
        expect(event.event).toBe("invoice.paid");
        expect(event.data.id).toBe("inv_paid_123");
        paidTriggered = true;
      },
    });

    const payload = JSON.stringify({
      event: "invoice.paid",
      data: { id: "inv_paid_123", amount: 100, currency: "USD", status: "PAID" },
    });

    const sig = createHmac("sha256", dummySecret).update(payload).digest("hex");

    const res = await handler.handle(payload, sig);
    expect(res.status).toBe("ok");
    expect(paidTriggered).toBe(true);
  });

  it("should fail closed when webhookSecret is missing", () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    const payload = JSON.stringify({ event: "payment.paid", invoice_id: "inv_1" });
    expect(() => client.parseWebhookEvent(payload)).toThrow(/webhookSecret/);
    expect(() => client.verifyWebhookSignature(payload, "abc")).toThrow(/webhookSecret/);
  });

  it("should accept uppercase hex signatures and reject non-hex signatures", () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey, webhookSecret: dummySecret });
    const payload = JSON.stringify({ event: "payment.paid", invoice_id: "inv_2" });
    const sig = createHmac("sha256", dummySecret).update(payload).digest("hex");
    expect(client.verifyWebhookSignature(payload, sig.toUpperCase())).toBe(true);
    expect(client.verifyWebhookSignature(payload, "zzzz")).toBe(false);
    expect(() => client.parseWebhookEvent(payload, "")).toThrow(/Missing/);
  });

  it("should dispatch flat payment.paid / payment.finished / confirming / failed / canceled events", async () => {
    const client = new KkhayTelegram({ apiKey: dummyApiKey, webhookSecret: dummySecret });
    const seen: string[] = [];
    const handler = new KkhayWebhookHandler(client, {
      onPaid: (e) => {
        seen.push(`paid:${e.data.id}:${e.data.orderId}`);
      },
      onConfirming: (e) => {
        seen.push(`confirming:${e.data.id}`);
      },
      onFailed: (e) => {
        seen.push(`failed:${e.data.id}`);
      },
      onCancelled: (e) => {
        seen.push(`canceled:${e.data.id}`);
      },
    });

    const events = [
      { event: "payment.paid", invoice_id: "inv_p1", order_id: "ORD-1", price_amount: 50, price_currency: "USD", status: "PAID" },
      { event: "payment.finished", invoice_id: "inv_p2", order_id: "ORD-2", price_amount: 25, price_currency: "USD", status: "PAID" },
      { event: "payment.confirming", invoice_id: "inv_p3", order_id: "ORD-3", status: "CONFIRMING" },
      { event: "payment.failed", invoice_id: "inv_p4", order_id: "ORD-4", status: "EXPIRED" },
      { event: "invoice.canceled", invoice_id: "inv_p5", order_id: "ORD-5", status: "CANCELED" },
    ];

    for (const evt of events) {
      const raw = JSON.stringify(evt);
      const sig = createHmac("sha256", dummySecret).update(raw).digest("hex");
      const res = await handler.handle(raw, sig);
      expect(res.status).toBe("ok");
    }

    expect(seen).toEqual([
      "paid:inv_p1:ORD-1",
      "paid:inv_p2:ORD-2",
      "confirming:inv_p3",
      "failed:inv_p4",
      "canceled:inv_p5",
    ]);
  });

  it("should throw KkhayApiError with retryAfter on HTTP 429", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      headers: new Headers({ "retry-after": "15" }),
      text: async () => JSON.stringify({ error: "Too Many Requests", message: "Slow down", retryAfter: 15 }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new KkhayTelegram({ apiKey: dummyApiKey });
    await expect(client.getInvoice("inv_rate")).rejects.toMatchObject({
      name: "KkhayApiError",
      status: 429,
      retryAfter: 15,
    });
    try {
      await client.getInvoice("inv_rate");
    } catch (err) {
      expect(err).toBeInstanceOf(KkhayApiError);
    }
  });
});
