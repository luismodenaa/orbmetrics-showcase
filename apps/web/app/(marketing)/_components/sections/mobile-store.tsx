import { PhoneStoreDemo } from "../phone-store-demo";

export function MobileStore() {
  return (
    <section id="loja-no-bolso" aria-labelledby="loja-no-bolso-titulo" className="scroll-mt-20 border-b border-border py-20 sm:py-28">
      <div className="mx-auto grid max-w-7xl gap-14 px-4 sm:px-6 lg:grid-cols-2 lg:items-center lg:gap-16 lg:px-8">
        <div>
          <h2 id="loja-no-bolso-titulo" className="max-w-xl text-balance text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.05]">
            Sua loja no bolso, em tempo real.
          </h2>
          <p className="mt-5 max-w-xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg">
            Você não precisa estar no computador para saber como a loja está indo. No app da OrbMetrics, o painel de vendas atualiza em tempo real: faturamento do dia, pedidos e margem, de onde você estiver.
          </p>
        </div>
        <PhoneStoreDemo />
      </div>
    </section>
  );
}
