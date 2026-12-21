export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor(message = "Authentication required") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = "You do not have access to this resource") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends Error {
  readonly status = 404;
  constructor(message = "Resource not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class BadRequestError extends Error {
  readonly status = 400;
  readonly code: string;
  constructor(message: string, code = "BAD_REQUEST") {
    super(message);
    this.name = "BadRequestError";
    this.code = code;
  }
}

export class ServerConfigError extends Error {
  readonly status = 503;
  readonly code: string;
  constructor(message: string, code = "SERVER_MISCONFIGURED") {
    super(message);
    this.name = "ServerConfigError";
    this.code = code;
  }
}

export function assertResourceOwner(
  currentUserId: string,
  ownerId: string | null | undefined,
  allowStarter = false,
): void {
  if (ownerId === null || ownerId === undefined) {
    if (allowStarter) return;
    throw new ForbiddenError();
  }
  if (ownerId !== currentUserId) {
    throw new ForbiddenError();
  }
}
