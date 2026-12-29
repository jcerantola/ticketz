import express from "express";
import isAuth from "../middleware/isAuth";

import * as SubscriptionController from "../controllers/SubscriptionController";
import { mercadoPagoWebhook } from "../services/PaymentGatewayServices/MercadoPagoServices";

const subscriptionRoutes = express.Router();
subscriptionRoutes.post(
  "/subscription",
  isAuth,
  SubscriptionController.createSubscription
);
subscriptionRoutes.post(
  "/subscription/ticketz/webhook/:type?",
  SubscriptionController.webhook
);
subscriptionRoutes.post(
  "/subscription/mercadopago/webhook",
  mercadoPagoWebhook
);

export default subscriptionRoutes;
