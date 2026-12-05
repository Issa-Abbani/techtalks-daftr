import type { ErrorRequestHandler, RequestHandler } from "express";
import { HttpError } from "../lib/http-error.js";

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ message: "Not found.", code: "not_found" });
};

/** Every error ends up here and leaves as JSON: { message, code?, details? }. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ message: err.message, code: err.code, details: err.details });
    return;
  }

  // Malformed JSON body.
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ message: "The request body isn't valid JSON.", code: "invalid_json" });
    return;
  }

  console.error(err);
  res.status(500).json({
    message: "Something went wrong on our side. Try again in a minute.",
    code: "internal_error",
  });
};
