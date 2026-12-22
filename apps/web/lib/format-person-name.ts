/** Title case por palavra: primeira letra maiúscula, demais minúsculas (pt-BR). */
export function formatPersonName(raw: string): string {
  return raw.replace(/\S+/g, (word) => {
    const first = word.charAt(0).toLocaleUpperCase("pt-BR");
    const rest = word.slice(1).toLocaleLowerCase("pt-BR");
    return first + rest;
  });
}
