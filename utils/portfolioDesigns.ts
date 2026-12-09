export const portfolioDesigns = [
  "classic",
  "midnight",
  "studio",
  "spark",
  "notebook",
] as const;
export type PortfolioDesign = (typeof portfolioDesigns)[number];
export const defaultPortfolioDesign: PortfolioDesign = "classic";

export function isPortfolioDesign(value: unknown): value is PortfolioDesign {
  return portfolioDesigns.some((id) => id === value);
}
