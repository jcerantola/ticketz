import { createHmac } from "crypto";
import axios from "axios";
import { Request, Response } from "express";
import Invoices from "../../models/Invoices";
import Company from "../../models/Company";
import {
  mercadoPagoCreateSubscription,
  mercadoPagoWebhook
} from "../../services/PaymentGatewayServices/MercadoPagoServices";

jest.mock("axios");
jest.mock("../../database", () => ({
  __esModule: true,
  default: {
    transaction: async callback => {
      const hooks = [];
      const result = await callback({
        LOCK: { UPDATE: "UPDATE" },
        afterCommit: hook => hooks.push(hook)
      });
      for (const hook of hooks) await hook();
      return result;
    }
  }
}));
jest.mock("../../models/Invoices", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../models/User", () => ({
  __esModule: true,
  default: { findOne: jest.fn(async () => ({ email: "pagador@example.com" })) }
}));
jest.mock("../../services/SettingServices/GetSuperSettingService", () =>
  jest.fn()
);
jest.mock("../../services/PaymentGatewayServices/EfiServices", () => ({}));
jest.mock("../../services/PaymentGatewayServices/OwenServices", () => ({}));
jest.mock("../../utils/logger", () => ({ logger: { warn: jest.fn() } }));
jest.mock("../../libs/socket", () => ({
  getIO: () => {
    const io = { emit: jest.fn(), to: jest.fn() };
    io.to.mockReturnValue(io);
    return io;
  }
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const orderId = "ORDTEST123";
const secret = "segredo-ficticio-do-webhook";
const invoice = {
  id: 17,
  companyId: 3,
  value: 49.9,
  currency: "BRL",
  status: "open",
  payGw: null,
  txId: null,
  payGwData: null,
  update: jest.fn(async values => Object.assign(invoice, values)),
  reload: jest.fn()
};
const company = {
  dueDate: "2027-02-01",
  recurrence: "MENSAL",
  update: jest.fn(async values => Object.assign(company, values)),
  reload: jest.fn()
};

const orderFor = (reference: string, paid = false, paidAmount = "49.90") => ({
  id: orderId,
  external_reference: reference,
  country_code: "BRA",
  total_amount: "49.90",
  total_paid_amount: paid ? paidAmount : "0.00",
  status: paid ? "processed" : "action_required",
  status_detail: paid ? "accredited" : "waiting_transfer",
  transactions: {
    payments: [
      {
        amount: "49.90",
        paid_amount: paid ? paidAmount : "0.00",
        status: paid ? "processed" : "action_required",
        status_detail: paid ? "accredited" : "waiting_transfer",
        payment_method: {
          id: "pix",
          type: "bank_transfer",
          qr_code: "codigo-pix-ficticio"
        }
      }
    ]
  }
});

const createOrder = axios.post as jest.Mock<
  Promise<{ data: ReturnType<typeof orderFor> }>,
  [
    string,
    { external_reference: string; total_amount: string },
    { headers: Record<string, string> }
  ]
>;

const checkoutRequest = {
  user: { id: "7", companyId: 3 },
  body: { invoiceId: "17", price: 0.01 }
} as Request;
const response = () =>
  ({ json: jest.fn(), sendStatus: jest.fn() }) as unknown as Response;

const webhookRequest = (valid = true) => {
  const ts = "1798660500";
  const requestId = "req-teste";
  const hash = createHmac("sha256", secret)
    .update(`id:${orderId};request-id:${requestId};ts:${ts};`)
    .digest("hex");
  return {
    query: { "data.id": orderId },
    body: { data: { status: "processed" } },
    get: (key: string) =>
      key === "x-request-id"
        ? requestId
        : `ts=${ts},v1=${valid ? hash : "0".repeat(64)}`
  } as unknown as Request;
};

beforeEach(() => {
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "token-ficticio";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = secret;
  Object.assign(invoice, {
    status: "open",
    payGw: null,
    txId: null,
    payGwData: null
  });
  company.dueDate = "2027-02-01";
  (Invoices.findOne as jest.Mock).mockResolvedValue(invoice);
  (Invoices.findByPk as jest.Mock).mockResolvedValue(invoice);
  (Company.findByPk as jest.Mock).mockResolvedValue(company);
  createOrder.mockImplementation(async (_, payload) => ({
    data: orderFor(payload.external_reference)
  }));
});

test("usa o valor registrado e reutiliza a cobrança Pix ao tentar novamente", async () => {
  const res = response();
  await mercadoPagoCreateSubscription(checkoutRequest, res);
  const [, body, options] = createOrder.mock.calls[0];
  expect(body.total_amount).toBe("49.90");
  expect(options.headers["X-Idempotency-Key"]).toBe(
    JSON.parse(invoice.payGwData).id
  );
  mockedAxios.get.mockResolvedValue({
    data: orderFor(body.external_reference)
  });
  await mercadoPagoCreateSubscription(checkoutRequest, res);
  expect(createOrder).toHaveBeenCalledTimes(1);
  expect(res.json).toHaveBeenLastCalledWith({
    qrcode: { qrcode: "codigo-pix-ficticio" },
    valor: { original: 49.9 }
  });
});

test("restringe a fatura à empresa autenticada", async () => {
  (Invoices.findOne as jest.Mock).mockResolvedValueOnce(null);
  await expect(
    mercadoPagoCreateSubscription(checkoutRequest, response())
  ).rejects.toMatchObject({ statusCode: 404 });
  expect(Invoices.findOne).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 17, companyId: 3 }
    })
  );
  expect(createOrder).not.toHaveBeenCalled();
});

test("rejeita assinatura inválida e ignora status e valor declarados pelo webhook", async () => {
  await mercadoPagoCreateSubscription(checkoutRequest, response());
  const reference = createOrder.mock.calls[0][1].external_reference;
  const res = response();
  await mercadoPagoWebhook(webhookRequest(false), res);
  expect(res.sendStatus).toHaveBeenLastCalledWith(401);
  expect(mockedAxios.get).not.toHaveBeenCalled();
  mockedAxios.get.mockResolvedValueOnce({ data: orderFor(reference) });
  await mercadoPagoWebhook(webhookRequest(), res);
  mockedAxios.get.mockResolvedValueOnce({
    data: orderFor(reference, true, "1.00")
  });
  await mercadoPagoWebhook(webhookRequest(), res);
  expect(invoice.status).toBe("open");
  expect(company.update).not.toHaveBeenCalled();
});

test("renova somente uma vez para a mesma cobrança aprovada", async () => {
  await mercadoPagoCreateSubscription(checkoutRequest, response());
  const reference = createOrder.mock.calls[0][1].external_reference;
  mockedAxios.get.mockResolvedValue({ data: orderFor(reference, true) });
  await mercadoPagoWebhook(webhookRequest(), response());
  await mercadoPagoWebhook(webhookRequest(), response());
  expect(invoice.status).toBe("paid");
  expect(company.dueDate).toBe("2027-03-01");
  expect(company.update).toHaveBeenCalledTimes(1);
});

test("libera uma nova tentativa somente após o cancelamento confirmado", async () => {
  await mercadoPagoCreateSubscription(checkoutRequest, response());
  const [, request, options] = createOrder.mock.calls[0];
  mockedAxios.get.mockResolvedValue({
    data: {
      ...orderFor(request.external_reference),
      status: "canceled",
      status_detail: "expired"
    }
  });
  await mercadoPagoWebhook(webhookRequest(), response());
  expect(invoice.txId).toBeNull();
  expect(invoice.payGw).toBeNull();
  await mercadoPagoCreateSubscription(checkoutRequest, response());
  const [, , newOptions] = createOrder.mock.calls[1];
  expect(newOptions.headers["X-Idempotency-Key"]).not.toBe(
    options.headers["X-Idempotency-Key"]
  );
  expect(company.update).not.toHaveBeenCalled();
});
