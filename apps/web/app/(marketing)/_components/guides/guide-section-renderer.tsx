import type { GuideBlock } from "../../_lib/guides-content";
import { GuideOrbmetricsBlock } from "./guide-orbmetrics-block";

type GuideSectionRendererProps = {
  blocks: GuideBlock[];
};

export function GuideSectionRenderer({ blocks }: GuideSectionRendererProps) {
  return (
    <div className="space-y-5">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "paragraph":
            return (
              <p
                key={i}
                className="text-base leading-7 text-white/55"
              >
                {block.text}
              </p>
            );

          case "list":
            if (block.ordered) {
              return (
                <ol
                  key={i}
                  className="list-decimal space-y-3 pl-5 text-base leading-7 text-white/55 marker:text-violet-300/70"
                >
                  {block.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              );
            }
            return (
              <ul
                key={i}
                className="list-disc space-y-3 pl-5 text-base leading-7 text-white/55 marker:text-violet-300/70"
              >
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            );

          case "callout":
            return (
              <div
                key={i}
                className="rounded-2xl border border-violet-300/15 bg-violet-300/[0.055] px-5 py-5"
              >
                <p className="mb-1 text-sm font-semibold text-violet-100">
                  {block.title}
                </p>
                <p className="text-sm leading-6 text-white/52">
                  {block.text}
                </p>
              </div>
            );

          case "formula":
            return (
              <div
                key={i}
                className="rounded-2xl border border-white/[0.09] bg-white/[0.025] px-5 py-5"
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/34">
                  {block.label}
                </p>
                <p className="font-mono text-sm leading-relaxed text-white/78 sm:text-base">
                  {block.expression}
                </p>
              </div>
            );

          case "table":
            return (
              <div key={i} className="overflow-x-auto rounded-2xl border border-white/[0.09]">
                <table className="w-full min-w-[320px] text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.09] bg-white/[0.04]">
                      {block.headers.map((header) => (
                        <th
                          key={header}
                          scope="col"
                          className="px-4 py-3 text-left font-semibold text-white/78"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIdx) => (
                      <tr
                        key={rowIdx}
                        className="border-b border-white/[0.07] last:border-0"
                      >
                        {row.map((cell, cellIdx) => (
                          <td
                            key={cellIdx}
                            className="px-4 py-3 text-white/48"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "orbmetrics":
            return (
              <GuideOrbmetricsBlock
                key={i}
                title={block.title}
                bullets={block.bullets}
                screenshot={block.screenshot}
              />
            );

          default:
            return null;
        }
      })}
    </div>
  );
}
