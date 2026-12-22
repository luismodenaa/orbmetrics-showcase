import { PageHeader } from "../../_components/page-header";
import {
  ADS_PAGE_META,
  type AdsPageVariant,
} from "../_config/ads-page-meta";

interface AdsPageChromeProps {
  variant: AdsPageVariant;
  children: React.ReactNode;
  actions?: React.ReactNode;
}

export function AdsPageChrome({ variant, children, actions }: AdsPageChromeProps) {
  const { title, description, icon } = ADS_PAGE_META[variant];

  return (
    <div className="space-y-6">
      <PageHeader icon={icon} title={title} description={description} actions={actions} />

      {children}
    </div>
  );
}
