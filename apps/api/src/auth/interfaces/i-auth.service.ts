import type { User } from "@prisma/client";
import type { AuthenticatedResult, RequestContext } from "../auth.types";

export const AUTH_SERVICE = Symbol("AUTH_SERVICE");

export interface IAuthService {
  authenticateInvitedUser(
    user: User,
    context: RequestContext,
    sessionBinding: string,
  ): Promise<AuthenticatedResult>;
}
