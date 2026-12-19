/** Drawer section empty — same tree as Standing / feed lists. */
export function PageDrawerSectionEmpty({ primary }: { primary: string }) {
  return (
    <div className="page-drawer-section is-vault">
      <div className="standing-panel-empty-state">
        <p className="standing-panel-empty-primary">{primary}</p>
      </div>
    </div>
  );
}
