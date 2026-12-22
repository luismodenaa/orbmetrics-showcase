import { Global, Module } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CustomerMcpDatabase } from "./repositories/customer-mcp-database";

/** Resolves PrismaService to the dedicated customer MCP pool inside the MCP process only. */
@Global()
@Module({
  providers: [CustomerMcpDatabase, { provide: PrismaService, useExisting: CustomerMcpDatabase }],
  exports: [PrismaService],
})
export class CustomerMcpDatabaseModule {}
