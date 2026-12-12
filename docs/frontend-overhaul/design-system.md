# CareBridge design system

The public site pairs an ivory canvas, indigo typography and locally stored photography. The product uses the same colors on a quieter neutral canvas. Family uses a sage accent, Operations uses soft blue, and Partner uses sand. Status always includes text. The color is an additional cue.

| Foundation        | Implementation                                                                                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Color             | `--bg`, `--surface`, `--fg`, `--muted`, `--border`, `--primary` and the tone pairs live in `apps/web/app/globals.css`. Tailwind utilities consume the same tokens. Dark mode uses equivalent surfaces and foregrounds through the existing theme preference.     |
| Type and geometry | Georgia is the display face. Workspace text uses the installed system sans-serif stack. Workspace headings, card radii and elevation are shared.                                                                                                                 |
| Backgrounds       | The hero uses a masked line grid, radial lighting and a restrained animated circle. The preview uses dark indigo with blue illumination. Feature cards and journey use distinct pastel surfaces. Auth and workspace backgrounds keep controls on solid surfaces. |
| Controls          | `packages/ui/src/index.tsx` supplies cards, page headings, buttons, status, native fields, checkboxes, progress and skeletons. `workspace.css` also styles legacy action classes.                                                                                |
| Workspace         | `WorkspaceShell` provides a collapsible desktop rail, active route indicator, breadcrumbs, action menus and a native mobile dialog. Nurses retain their five-item mobile navigation. The server provides the routes and scoped context.                          |
| Motion            | Hero elements enter in a short sequence. Reveal sections animate once after intersection. Hover, press, progress and loading feedback are CSS-based. Reduced-motion mode removes decorative motion and keeps content visible.                                    |

## Integration

Use the existing server page helpers for authorization. Pass existing role-appropriate actions and links to the shell. Use `Card`, `PageHeader`, `Alert`, `Badge` and native controls inside pages. Keep financial tables in dedicated scroll containers and calendar cells in a fixed-width table. Keep decorative layers out of hit testing.

Native dialog focus handling, visible focus rings, aria-current, labeled controls, status announcements and text equivalents are used throughout the shared system. See the implementation notes for verification coverage.
