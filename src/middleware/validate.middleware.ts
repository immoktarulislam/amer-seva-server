import type { NextFunction, Request, Response } from "express";
import { type ZodSchema } from "zod";
import { ApiError } from "../utils/api-error.js";

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body);
        if (!parsed.success) {
          throw ApiError.badRequest(
            "Validation failed for request body",
            parsed.error.flatten()
          );
        }
        req.body = parsed.data;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query);
        if (!parsed.success) {
          throw ApiError.badRequest(
            "Validation failed for query parameters",
            parsed.error.flatten()
          );
        }
        req.query = parsed.data;
      }

      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params);
        if (!parsed.success) {
          throw ApiError.badRequest(
            "Validation failed for route parameters",
            parsed.error.flatten()
          );
        }
        req.params = parsed.data;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
