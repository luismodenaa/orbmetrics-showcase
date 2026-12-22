export type NotificationType =
  | 'SYNC_COMPLETED'
  | 'SYNC_FAILED'
  | 'MARKETPLACE_CONNECTED'
  | 'MARKETPLACE_DISCONNECTED'
  | 'MARKETPLACE_ACTION_REQUIRED'
  | 'ORDER_CANCELLED'
  | 'PROMOTION_INVITE'
  | 'PROMOTION_PROCESSING_COMPLETED'
  | 'PROMOTION_PROCESSING_PARTIAL'
  | 'PROMOTION_PROCESSING_FAILED'
  | 'SUPPORT_TICKET_REPLY'
  | 'SUPPORT_TICKET_RESOLVED'
  | 'ADMIN_ANNOUNCEMENT';

export type Notification = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  read: boolean;
  createdAt: string;
}
