import type {
  AdminWebPushUsersPage,
  ManualWebPushInput,
  ManualWebPushResult,
} from "../web-push.types";

export const ADMIN_WEB_PUSH_SERVICE = Symbol("ADMIN_WEB_PUSH_SERVICE");

export interface IAdminWebPushService {
  listUsers(input: {
    search?: string;
    pushEligible?: boolean;
    pwaDetected?: boolean;
    page: number;
    pageSize: number;
  }): Promise<AdminWebPushUsersPage>;
  sendManual(
    adminId: string,
    input: ManualWebPushInput,
  ): Promise<ManualWebPushResult>;
}
