# CareBridge V3 design system

The public site uses a midnight and indigo hero, dark product section, peach and rose editorial field, and a deep-indigo closing CTA. Manrope is locally hosted under the SIL Open Font License. Operational surfaces use porcelain and white in light mode, and ink surfaces in dark mode. Semantic tokens cover information, selected, pending, approved, rejected, disabled, success, warning, error and focus.

The brand mark uses two offset angular paths joined by a diagonal segment. Assets are under `apps/web/public/brand/`. The Next.js icon routes and manifest are backed by the original vector and generated raster assets. Run `node apps/web/scripts/make-icons.ts` to regenerate PNG and ICO sizes.

The principal control transition is 165 ms. Drawers use 270 ms, reveal sections use 650 ms, and hero layers use staggered 700–980 ms entrances. The product stage changes color and content together. The footer switch stores a local preference, and system reduced motion also applies. The background uses masked CSS grids, authored SVG pathways and an original generated ribbon image. The editorial photograph is generated and depicts illustrative people.

The homepage preview uses illustrative records. Production workspaces retain authorized server reads and actions. The administrator roster search filters names already returned by the authorized roster service. The development-only gallery is at `/dev/components`.
