import express from "express";
import * as VersionController from "../controllers/VersionController";
import { sessionMiddleware } from "../middleware/sessionMiddleware";
import isAuth from "../middleware/isAuth";
import isSuper from "../middleware/isSuper";

const versionRoutes = express.Router();

versionRoutes.get("/", sessionMiddleware, VersionController.version);
versionRoutes.get(
  "/wechats/updates",
  isAuth,
  isSuper,
  VersionController.updates
);

export default versionRoutes;
