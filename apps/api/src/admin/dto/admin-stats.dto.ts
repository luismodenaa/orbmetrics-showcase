import { Marketplace } from "@prisma/client";

export class AdminStatsDto {
  totalUsers: number;
  usersWithMarketplace: number;
  totalAccounts: number;
  invalidTokenAccounts: number;
  totalOrders: number;
  totalItems: number;
  /** GMV BRL excluindo cancelados */
  ordersGmvBrl: number;
  /** GMV BRL de todos os status (volume sincronizado) */
  ordersGmvBrlAllTime: number;
  /** Contagem de pedidos no recorte do GMV (não cancelados, BRL) */
  ordersCountPaid: number;
  /** GMV BRL últimos 30 dias (não cancelados) */
  ordersGmvBrlLast30d: number;
  jobsToday: number;
  redisStatus: "ok" | "error";
  redisMemoryMb: number | null;
  invalidTokenList: Array<{
    userEmail: string;
    marketplace: Marketplace;
    tokenStatus: "invalid";
  }>;
}
