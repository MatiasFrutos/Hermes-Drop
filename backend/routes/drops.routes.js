"use strict";

import { Router } from "express";

import {
  createDropController,
  deleteExpiredDropsController,
  deleteOwnDropController,
  getDropsStatusController,
  getNearbyDropsController,
  getStatsController,
  peekDropController,
  reportDropController,
  unlockDropController
} from "../controllers/drops.controller.js";

import { createDropRateLimit, readRateLimit, unlockRateLimit } from "../middlewares/rateLimit.js";

const router = Router();

router.post("/", createDropRateLimit, createDropController);

router.get("/nearby", readRateLimit, getNearbyDropsController);
router.get("/stats", readRateLimit, getStatsController);
router.get("/peek/:code", readRateLimit, peekDropController);

router.post("/unlock", unlockRateLimit, unlockDropController);
router.post("/report", unlockRateLimit, reportDropController);
router.post("/status", readRateLimit, getDropsStatusController);

router.delete("/expired", unlockRateLimit, deleteExpiredDropsController);
router.delete("/:code", unlockRateLimit, deleteOwnDropController);

export default router;
