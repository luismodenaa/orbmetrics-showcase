import Link from "next/link";
import { Button } from "@/components/ui/button";

interface CtaFinalProps {
  headline?: string;
  sub?: string;
}

export function CtaFinal({
  headline = "O beta do OrbMetrics está aberto por pouco tempo.",
  sub = "Entre agora, organize sua operação com mais clareza e aproveite a fase atual antes da abertura definitiva dos planos pagos.",
}: CtaFinalProps) {
  return (
    <section className="border-t border-border/60 bg-muted/40 py-20 sm:py-24">
      <div className="mx-auto flex max-w-2xl flex-col items-center px-4 text-center sm:px-6">
        <h2 className="mb-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          {headline}
        </h2>
        <p className="mb-8 leading-relaxed text-muted-foreground">{sub}</p>
        <div className="flex flex-col items-center gap-3 sm:flex-row">
          <Link href="/register">
            <Button size="lg" className="px-6">
              Quero acessar agora
            </Button>
          </Link>
          <Link href="/pricing">
            <Button size="lg" variant="outline" className="px-6">
              Ver planos
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
