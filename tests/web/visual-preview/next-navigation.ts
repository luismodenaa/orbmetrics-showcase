export function useRouter() { return { push: (_url: string) => undefined, replace: (_url: string) => undefined, refresh: () => undefined }; }
export function usePathname() { return "/dashboard/vendas/analise/diagnostico"; }
export function useSearchParams() { return new URLSearchParams(); }
