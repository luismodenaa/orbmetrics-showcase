import { Navbar } from "../(marketing)/_components/navbar";
import { Footer } from "../(marketing)/_components/footer";

export default function MarketingPublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="orb-public orb-editorial-surface dark min-h-screen overflow-x-clip bg-background text-foreground">
      <Navbar />
      {children}
      <Footer />
    </div>
  );
}
