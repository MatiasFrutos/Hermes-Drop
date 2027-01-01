"use strict";

import {
  createDropService,
  deleteExpiredDropsService,
  deleteOwnDropService,
  getActivityService,
  getSonarService,
  leaveEchoService,
  getDropsStatusService,
  getNearbyDropsService,
  getStatsService,
  peekDropService,
  reportDropService,
  unlockDropService
} from "../services/drops.service.js";

import {
  validateActivityPayload,
  validateCreateDropPayload,
  validateEchoPayload,
  validateNearbyPayload,
  validateOwnerDeletePayload,
  validatePeekPayload,
  validateReportPayload,
  validateStatusPayload,
  validateUnlockPayload
} from "../utils/validators.js";

import { getRequestIp } from "../middlewares/rateLimit.js";

// Envuelve validación + servicio + respuesta para no repetir try/catch.
function handle({ validate, run, status = 200, message }) {
  return async function controller(request, response, next) {
    try {
      const validation = validate ? validate(request) : { isValid: true, data: null };

      if (!validation.isValid) {
        return response.status(400).json({
          ok: false,
          error: "VALIDATION_ERROR",
          message: validation.errors[0],
          messages: validation.errors
        });
      }

      const data = await run(validation.data, request);

      response.status(status).json({ ok: true, message, data });
    } catch (error) {
      next(error);
    }
  };
}

export const createDropController = handle({
  validate: (request) => validateCreateDropPayload(request.body || {}),
  run: (data, request) => createDropService(data, getRequestIp(request)),
  status: 201,
  message: "Drop creado correctamente."
});

export const getNearbyDropsController = handle({
  validate: (request) => validateNearbyPayload(request.query),
  run: (data) => getNearbyDropsService(data),
  message: "Drops cercanos obtenidos correctamente."
});

export const getSonarController = handle({
  validate: (request) => validateNearbyPayload(request.query),
  run: (data) => getSonarService(data),
  message: "Sonar obtenido."
});

export const leaveEchoController = handle({
  validate: (request) => validateEchoPayload(request.body || {}),
  run: (data) => leaveEchoService(data),
  message: "Eco enviado."
});

export const getActivityController = handle({
  validate: (request) => validateActivityPayload(request.body || {}),
  run: (data) => (data.drops.length ? getActivityService(data.drops) : {}),
  message: "Actividad obtenida."
});

export const unlockDropController = handle({
  validate: (request) => validateUnlockPayload(request.body || {}),
  run: (data) => unlockDropService(data),
  message: "Drop desbloqueado correctamente."
});

export const peekDropController = handle({
  validate: (request) => validatePeekPayload(request.params, request.query),
  run: (data) => peekDropService(data.publicCode, data.position),
  message: "Drop encontrado."
});

export const reportDropController = handle({
  validate: (request) => validateReportPayload(request.body || {}),
  run: (data) => reportDropService(data.publicCode),
  message: "Drop reportado correctamente."
});

export const getDropsStatusController = handle({
  validate: (request) => validateStatusPayload(request.body || {}),
  run: (data) => getDropsStatusService(data.codes),
  message: "Estado obtenido."
});

export const deleteOwnDropController = handle({
  validate: (request) => validateOwnerDeletePayload(request.params, request.body || {}),
  run: (data) => deleteOwnDropService(data.publicCode, data.ownerToken),
  message: "Drop eliminado."
});

export const getStatsController = handle({
  run: () => getStatsService(),
  message: "Estadísticas obtenidas."
});

export const deleteExpiredDropsController = handle({
  run: () => deleteExpiredDropsService(),
  message: "Drops expirados eliminados correctamente."
});
