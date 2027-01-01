/**
 * What a person reads about each library before choosing it, by library id. `line` always says the same two things: how it
 * looks, then what sets it apart. `docs` is the part of its documentation that shows the components, not how to install
 * them (that one is core `DESIGN_LIBRARIES`, for agents). Pages checked December 2026.
 */
export const KNOWN: Record<string, { line: string; docs: string }> = {
  shadcn: { line: "Minimal look, editable code", docs: "https://ui.shadcn.com/docs/components" },
  mui: { line: "Google's look, many components", docs: "https://mui.com/material-ui/all-components/" },
  radix: { line: "Clean look, easy to recolor", docs: "https://www.radix-ui.com/themes/playground" },
  mantine: { line: "Neutral look, good for dashboards", docs: "https://mantine.dev/core/button/" },
  chakra: { line: "Simple look, easy to restyle", docs: "https://chakra-ui.com/docs/components/concepts/overview" },
  heroui: { line: "Rounded look, good for consumer apps", docs: "https://heroui.com/docs/react/components" },
  antd: { line: "Compact look, good for business apps", docs: "https://ant.design/components/overview/" },
  "react-aria": { line: "No set look, you style it", docs: "https://react-aria.adobe.com/" },
};
