"use strict";

export function notFoundHandler(request, response) {
  response.status(404).json({
    ok: false,
    error: "NOT_FOUND",
    message: "Ruta no encontrada."
  });
}

export function errorHandler(error, request, response, next) {
  const statusCode = error.statusCode || error.status || 500;

  // Solo se registran los errores inesperados; los 4xx son flujo normal.
  if (statusCode >= 500) {
    console.error("[Hermes Drop Error]", error);
  }

  if (error.type === "entity.too.large") {
    return response.status(413).json({ ok: false, error: "PAYLOAD_TOO_LARGE", message: "La imagen es demasiado pesada." });
  }

  const body = {
    ok: false,
    error: statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : error.code || "REQUEST_ERROR",
    message: statusCode >= 500 ? "Error interno del servidor." : error.message
  };

  if (error.distanceMeters !== undefined) {
    body.distanceMeters = error.distanceMeters;
    body.radiusMeters = error.radiusMeters;
  }

  if (error.opensAt !== undefined) {
    body.opensAt = error.opensAt;
  }

  response.status(statusCode).json(body);
}