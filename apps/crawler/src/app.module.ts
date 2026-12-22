import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { ScheduleModule } from '@nestjs/schedule'

// TODO: implementar módulos do crawler de inteligência de mercado
// - CategoryCrawlerModule  → itera a árvore de categorias do ML
// - ItemFetcherModule      → multiget dos top itens por categoria
// - SnapshotWriterModule   → grava snapshots no ClickHouse

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
  ],
})
export class AppModule {}
