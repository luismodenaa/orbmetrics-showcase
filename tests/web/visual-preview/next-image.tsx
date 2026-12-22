import type { ImgHTMLAttributes } from "react";
export default function Image(props: ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; unoptimized?: boolean }) {
  const { fill, unoptimized: _unoptimized, ...rest } = props;
  return <img {...rest} style={fill ? { ...rest.style, width: "100%", height: "100%", objectFit: "cover" } : rest.style} />;
}
