import type { ComponentProps } from "react";

// O preview Vite exibe links sem o roteador Next.js.
export default function Link(props: ComponentProps<"a">) {
  return <a {...props} />;
}
