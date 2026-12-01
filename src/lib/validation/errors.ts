export interface AppError {
  code: string;
  message: string;
  nextAction: string;
  correlationId: string;
  fieldErrors?: Record<string, string>;
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AppError };

export function fail(
  code: string,
  message: string,
  nextAction: string,
  correlationId: string,
  fieldErrors?: Record<string, string>
): ActionResult<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      nextAction,
      correlationId,
      fieldErrors,
    },
  };
}

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}
