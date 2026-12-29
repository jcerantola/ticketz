import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import axios from "axios";
import { Request, Response } from "express";
import sequelize from "../../database";
import AppError from "../../errors/AppError";
import Invoices from "../../models/Invoices";
import User from "../../models/User";
import { logger } from "../../utils/logger";
import {
  processInvoiceExpired,
  processInvoicePaid
} from "./PaymentGatewayServices";

const baseUrl = "https://api.mercadopago.com/v1/orders";
const gateway = "mercadoPago";
const orderIdPattern = /^ORD[A-Z0-9]+$/i;
const referencePattern = /^wechats-invoice-([1-9]\d*)-([a-f0-9-]{36})$/;

interface Attempt {
  id: string;
  amount: string;
  email: string;
}

interface Order {
  id: string;
  external_reference: string;
  country_code: string;
  total_amount: string;
  total_paid_amount?: string;
  status: string;
  status_detail: string;
  transactions?: {
    payments?: {
      amount: string;
      paid_amount?: string;
      status: string;
      status_detail: string;
      payment_method?: { id: string; type: string; qr_code?: string };
    }[];
  };
}

const amountToCents = (amount: string | number): number | null => {
  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount));
  if (!parts) return null;
  const cents =
    Number(parts[1]) * 100 + Number((parts[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
};

const readAttempt = (invoice: Invoices): Attempt =>
  JSON.parse(invoice.payGwData);

const orderRequest = async (
  orderId?: string,
  invoiceId?: number,
  attempt?: Attempt
): Promise<Order> => {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim();
  if (!token) throw new AppError("ERR_MERCADO_PAGO_UNAVAILABLE", 503);

  const options = {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10000
  };
  try {
    if (orderId) {
      if (!orderIdPattern.test(orderId)) throw new Error("Invalid order ID");
      const { data } = await axios.get<Order>(`${baseUrl}/${orderId}`, options);
      if (data.id !== orderId) throw new Error("Unexpected order ID");
      return data;
    }
    const { data } = await axios.post<Order>(
      baseUrl,
      {
        type: "online",
        processing_mode: "automatic",
        external_reference: `wechats-invoice-${invoiceId}-${attempt.id}`,
        total_amount: attempt.amount,
        transactions: {
          payments: [
            {
              amount: attempt.amount,
              expiration_time: "PT30M",
              payment_method: { id: "pix", type: "bank_transfer" }
            }
          ]
        },
        payer: { email: attempt.email }
      },
      {
        ...options,
        headers: { ...options.headers, "X-Idempotency-Key": attempt.id }
      }
    );
    return data;
  } catch (error) {
    const status = axios.isAxiosError(error)
      ? error.response?.status
      : undefined;
    logger.warn(
      { status },
      "Mercado Pago: falha ao consultar ou criar cobrança"
    );
    throw new AppError("ERR_MERCADO_PAGO_UNAVAILABLE", 503);
  }
};

const reconcileOrder = async (
  order: Order
): Promise<"paid" | "open" | "expired" | null> => {
  const reference = referencePattern.exec(order.external_reference);
  if (
    !reference ||
    !orderIdPattern.test(order.id) ||
    order.country_code !== "BRA"
  ) {
    return null;
  }

  return sequelize.transaction(async transaction => {
    const invoice = await Invoices.findByPk(reference[1], {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (
      !invoice ||
      invoice.payGw !== gateway ||
      (invoice.txId && invoice.txId !== order.id)
    ) {
      return null;
    }
    const attempt = readAttempt(invoice);
    const expected = amountToCents(invoice.value);
    const payments = order.transactions?.payments;
    const payment = payments?.[0];
    if (
      attempt.id !== reference[2] ||
      !expected ||
      (invoice.currency && invoice.currency !== "BRL") ||
      amountToCents(attempt.amount) !== expected ||
      amountToCents(order.total_amount) !== expected ||
      (payment &&
        (payments.length !== 1 ||
          amountToCents(payment.amount) !== expected ||
          payment.payment_method?.id !== "pix" ||
          payment.payment_method.type !== "bank_transfer"))
    ) {
      return null;
    }
    if (invoice.status !== "open")
      return invoice.status === "paid" ? "paid" : null;

    if (["canceled", "expired", "failed"].includes(order.status)) {
      await processInvoiceExpired(invoice, transaction);
      return "expired";
    }
    if (!invoice.txId)
      await invoice.update({ txId: order.id }, { transaction });
    if (
      order.status === "processed" &&
      order.status_detail === "accredited" &&
      payment?.status === "processed" &&
      payment.status_detail === "accredited" &&
      amountToCents(payment.paid_amount) === expected &&
      amountToCents(order.total_paid_amount) === expected
    ) {
      return (await processInvoicePaid(invoice, transaction)) ? "paid" : null;
    }
    return "open";
  });
};

export const mercadoPagoCreateSubscription = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (
    !process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ||
    !process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim()
  ) {
    throw new AppError("ERR_MERCADO_PAGO_UNAVAILABLE", 503);
  }

  const requestedId = String(req.body.invoiceId ?? "");
  if (
    !/^[1-9]\d*$/.test(requestedId) ||
    !Number.isSafeInteger(Number(requestedId))
  ) {
    throw new AppError("ERR_MERCADO_PAGO_INVOICE", 400);
  }

  const invoice = await sequelize.transaction(async transaction => {
    const current = await Invoices.findOne({
      where: { id: Number(requestedId), companyId: req.user.companyId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!current) throw new AppError("ERR_MERCADO_PAGO_INVOICE", 404);
    if (current.status === "paid") return current;

    const cents = amountToCents(current.value);
    if (
      current.status !== "open" ||
      !cents ||
      (current.currency && current.currency !== "BRL")
    ) {
      throw new AppError("ERR_MERCADO_PAGO_INVOICE", 400);
    }
    if (current.payGw === gateway) return current;
    if (current.txId || current.payGw)
      throw new AppError("ERR_MERCADO_PAGO_EXISTING_CHARGE", 409);

    const user = await User.findOne({
      where: { id: req.user.id, companyId: req.user.companyId },
      transaction
    });
    if (!user?.email) throw new AppError("ERR_MERCADO_PAGO_INVOICE", 400);
    const attempt: Attempt = {
      id: randomUUID(),
      amount: (cents / 100).toFixed(2),
      email: user.email
    };
    await current.update(
      { payGw: gateway, payGwData: JSON.stringify(attempt) },
      { transaction }
    );
    return current;
  });
  if (invoice.status === "paid") return res.json({ status: "paid" });

  const order = await orderRequest(
    invoice.txId,
    invoice.id,
    readAttempt(invoice)
  );
  const status = await reconcileOrder(order);
  if (status === "paid") return res.json({ status });
  if (status === "expired") throw new AppError("ERR_MERCADO_PAGO_EXPIRED", 409);
  const code = order.transactions?.payments?.[0]?.payment_method?.qr_code;
  if (status !== "open" || typeof code !== "string" || !code) {
    throw new AppError("ERR_MERCADO_PAGO_PENDING", 409);
  }
  return res.json({
    qrcode: { qrcode: code },
    valor: { original: Number(invoice.value) }
  });
};

export const mercadoPagoCheckStatus = async (
  invoice: Invoices
): Promise<void> => {
  try {
    await reconcileOrder(await orderRequest(invoice.txId));
  } catch (error) {
    logger.warn(
      { invoiceId: invoice.id },
      "Mercado Pago: conciliação não concluída"
    );
  }
};

export const mercadoPagoWebhook = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const orderId = req.query["data.id"];
  const requestId = req.get("x-request-id")?.trim();
  const signature = req.get("x-signature") || "";
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim();
  const timestamp = /(?:^|,)\s*ts=(\d+)\s*(?:,|$)/.exec(signature)?.[1];
  const hash = /(?:^|,)\s*v1=([a-f0-9]{64})\s*(?:,|$)/i.exec(signature)?.[1];
  if (
    !secret ||
    typeof orderId !== "string" ||
    !orderIdPattern.test(orderId) ||
    !requestId ||
    !timestamp ||
    !hash
  ) {
    return res.sendStatus(401);
  }
  const expected = createHmac("sha256", secret)
    .update(`id:${orderId};request-id:${requestId};ts:${timestamp};`)
    .digest();
  if (
    !timingSafeEqual(
      Uint8Array.from(expected),
      Uint8Array.from(Buffer.from(hash, "hex"))
    )
  ) {
    return res.sendStatus(401);
  }

  await reconcileOrder(await orderRequest(orderId));
  return res.sendStatus(200);
};
