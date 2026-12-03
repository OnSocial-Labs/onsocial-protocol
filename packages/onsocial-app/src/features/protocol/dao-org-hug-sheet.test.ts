import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const wrapper = readFileSync(join(here, 'dao-org-hug-sheet.tsx'), 'utf8');
const members = readFileSync(join(here, 'dao-members-sheet.tsx'), 'utf8');
const treasury = readFileSync(join(here, 'dao-treasury-sheet.tsx'), 'utf8');
const info = readFileSync(join(here, 'protocol-dao-info-sheet.tsx'), 'utf8');
const edit = readFileSync(join(here, 'dao-edit-sheet.tsx'), 'utf8');
const boost = readFileSync(join(here, 'dao-boost-sheet.tsx'), 'utf8');
const proposals = readFileSync(join(here, 'dao-workspace-panel.tsx'), 'utf8');
const chrome = readFileSync(
  join(here, '../../components/portfolio/portfolio-dao-org-chrome.tsx'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const feedMetaCss = readFileSync(join(here, '../../app/feed-meta.css'), 'utf8');

describe('DAO face tools shelf', () => {
  it('matches gesture hit height and signals shelf-pull into links', () => {
    const toolsStart = globalsCss.indexOf(
      '/*\n   * DAO org tools — face mid-shelf'
    );
    expect(toolsStart).toBeGreaterThan(0);
    const toolsBlock = globalsCss.slice(
      toolsStart,
      globalsCss.indexOf('/* ── Profile signals line', toolsStart)
    );
    expect(toolsBlock).toContain(
      'margin-bottom: calc(var(--portfolio-shelf-pull, 0.44rem) * -1);'
    );
    expect(toolsBlock).toContain(
      '--dao-tools-row-height: clamp(1.4rem, 6cqi, 1.65rem);'
    );
    expect(toolsBlock).toContain(
      'min-height: var(--dao-tools-row-height, 1.65rem);'
    );
    expect(toolsBlock).not.toContain('min-height: 2.25rem');
    expect(toolsBlock).not.toContain('min-height: 2.5rem');
    expect(globalsCss).toContain(
      '.portfolio-hero .portfolio-dao-tools-inline + .portfolio-links-scroll'
    );
  });
});

describe('DAO org hug drawers', () => {
  it('wraps Members / Treasury / Info in a full-detent OsHugSheet', () => {
    expect(wrapper).toContain('OsHugSheet');
    expect(wrapper).toContain('sizing="hug"');
    expect(wrapper).toContain('initialDetent="full"');
    expect(wrapper).toContain('os-sheet-cap-standard');
    expect(wrapper).toContain('SHEET_Z.list');
    expect(wrapper).toContain('closeAriaLabel');
    expect(wrapper).toContain('useDaoPageMood');
    expect(wrapper).not.toContain('OsPageSheet');
    expect(wrapper).not.toContain('OsAppScreen');
    expect(wrapper).not.toContain('keepDock');
    expect(wrapper).not.toContain('dockBack');
    expect(wrapper).not.toContain('presentation="appear"');
    expect(wrapper).not.toContain('surface="page"');
    expect(members).toContain('DaoOrgHugSheet');
    expect(members).not.toContain('DaoPageSlideOverScreen');
    expect(members).not.toContain('dao-members-slide');
    expect(members).not.toContain('dao-members-page');
    expect(members).not.toContain('setMounted');
    expect(members).not.toContain('onClosed');
    expect(treasury).toContain('DaoOrgHugSheet');
    expect(treasury).not.toContain('DaoPageSlideOverScreen');
    expect(treasury).not.toContain('dao-treasury-slide');
    expect(treasury).not.toContain('dao-treasury-page');
    expect(treasury).not.toContain('setMounted');
    expect(treasury).not.toContain('onClosed');
    expect(info).toContain('DaoOrgHugSheet');
    expect(info).toContain('SheetFactSection');
    expect(info).toContain('formatDaoRoleLabel');
    expect(info).toContain('OsSheetFooter');
    expect(info).not.toContain('ProtocolTaskSheet');
    expect(info).not.toContain("primaryLabel: 'Close'");
  });

  it('leaves Proposals on the keep-dock OsAppScreen page', () => {
    expect(proposals).toContain('replaceSheet()');
    expect(proposals).not.toContain('setSheetHandoff');
    expect(proposals).toContain('OsAppScreen');
    expect(proposals).toContain('keepDock');
    expect(proposals).toContain('dockBack');
    expect(proposals).toContain('onDockBack={handleSheetBack}');
    // Overlay leave: leading ‹ on list + detail; dock Back still keepDock.
    expect(proposals).toContain('OsHeaderBack');
    expect(proposals).toContain('onBack={handleSheetBack}');
    expect(proposals).toContain('ariaLabel="Back"');
    expect(proposals).toContain('Back from proposals');
    expect(proposals).toContain('protocol-proposal-detail-shell');
    expect(globalsCss).toMatch(
      /\.protocol-proposal-detail-shell\s*\{[^}]*padding-top:\s*var\(--os-post-open-pad-top\)/s
    );
    expect(proposals).not.toContain('MultiplyIcon');
    expect(proposals).not.toContain(
      'leading={inProposalDetail ? undefined : null}'
    );
  });

  it('leaves Edit on portfolio page sheet; Boost on GlassSheet commerce drawer', () => {
    expect(edit).toContain('OsPageSheet');
    expect(edit).toContain('profile-edit-slide');
    expect(edit).toContain('PortfolioFaceEditorHero');
    expect(edit).toContain('useDaoPageMood');
    expect(edit).toContain("DaoEditSheetMode = 'config' | 'social'");
    expect(edit).toContain("mode = 'config'");
    expect(edit).toContain('PROFILE_BIO_MAX');
    expect(edit).toContain('What this DAO stewards');
    expect(edit).toContain('ChevronLeftIcon');
    expect(edit).not.toContain('DaoLookPreview');
    expect(edit).not.toContain('DaoPageSlideOverScreen');
    expect(edit).not.toContain('dao-edit-slide');
    expect(edit).not.toContain('Publishes as a config proposal');
    expect(edit).not.toContain('dao-edit-footnote');
    expect(edit).not.toContain('DaoOrgHugSheet');
    expect(boost).toContain('GlassSheet');
    expect(boost).toContain('CommerceSheetFooter');
    expect(boost).not.toContain('DaoPageSlideOverScreen');
    expect(boost).not.toContain('DaoOrgHugSheet');
  });

  it('Edit and create DAO share portfolio face hero', () => {
    const create = readFileSync(
      join(here, 'dao-create-panel.tsx'),
      'utf8'
    );
    expect(edit).toContain('PortfolioFaceEditorHero');
    expect(edit).toContain('profileKind="dao"');
    expect(edit).not.toContain('Cover + square crest — same look');
    expect(create).toContain('PortfolioFaceEditorHero');
    expect(create).not.toContain('DaoLookPreview');
    expect(globalsCss).not.toContain('.dao-look-preview');
    expect(globalsCss).not.toContain('.dao-edit-cover:not(.has-media)');
  });

  it('batches OnSocial publish on config Edit with a wallet slider', () => {
    expect(edit).toContain('resolveDaoEditBaseline');
    expect(edit).toContain('submitProtocolProposals');
    expect(edit).toContain(
      'account-action-toggle os-disabled-ink dao-edit-publish'
    );
    expect(edit).toContain('account-safe-mode-switch');
    expect(edit).toContain('DAO_CREATE_PUBLISH');
    expect(edit).toContain('DAO_EDIT_PUBLISH_HINT');
    expect(edit).toContain('bondCount');
    expect(edit).toContain('seedDaoFaceFromPurpose');
    expect(edit).toContain('faceTouched');
    expect(edit).toContain('socialFieldsDirty');
    expect(edit).toContain('label="Face"');
    expect(edit).toContain('ProfileAboutEditorSheet');
    expect(edit).toContain('account-editor-about-trigger');
    const create = readFileSync(join(here, 'dao-create-panel.tsx'), 'utf8');
    expect(create).toContain('seedDaoFaceFromPurpose');
    expect(create).toContain('DAO_CREATE_PUBLISH_HINT');
    expect(create).toContain("fieldId('face')");
  });

  it('pads Members / Treasury / Info as a hug list, not a page overlay', () => {
    expect(globalsCss).toContain('.dao-org-hug-content');
    expect(globalsCss).toContain('.dao-info-lead');
    expect(globalsCss).not.toContain('.dao-org-page .dao-org-page-content');
    expect(globalsCss).not.toMatch(
      /\.glass-sheet-panel\.dao-org-page > \.glass-sheet-body\.dao-org-page-body/
    );
    expect(globalsCss).not.toContain('dao-members-slide');
    expect(globalsCss).not.toContain('dao-treasury-slide');
    expect(globalsCss).not.toContain('protocol-dao-info-eyebrow');
  });

  it('pins Members stake CTA and Info actions in the hug footer', () => {
    expect(wrapper).toContain('footer={footer}');
    expect(members).toContain('footer={stakeFooter}');
    expect(members).toContain('OsSheetFooter');
    expect(members).not.toContain('dao-members-stake-footer');
    expect(members).not.toContain('dao-members-stake-actions');
    expect(info).toContain('footer={footer}');
    expect(info).not.toContain('protocol-dao-info-actions');
  });

  it('opens a long DAO face bio in a hug drawer, not About', () => {
    const faceBio = readFileSync(
      join(here, '../../components/portfolio/portfolio-face-bio.tsx'),
      'utf8'
    );
    expect(faceBio).toContain('OsHugSheet');
    expect(faceBio).toContain('Close bio');
    expect(faceBio).toContain('Read full bio');
    expect(faceBio).toContain('daoFaceBioOverflows');
    expect(faceBio).toContain('className="portfolio-bio-face-slot"');
    expect(faceBio).toContain('bodyClassName="portfolio-bio-hug-body"');
    expect(faceBio).toContain('aria-hidden');
    expect(faceBio).not.toContain('DropArt');
    expect(faceBio).not.toContain('OsPageSheet');
    expect(globalsCss).toContain('button.portfolio-bio-face-slot');
    expect(globalsCss).toContain('.portfolio-bio-hug-body');
    expect(globalsCss).toContain('.glass-sheet-panel .portfolio-bio--full');
    expect(globalsCss).toContain('.portfolio-bio--full .portfolio-about-bio');
    expect(globalsCss).toMatch(
      /\.portfolio-bio--full[\s\S]*text-align:\s*center/
    );
  });

  it('lands raised proposals on the proposal page instead of the face', () => {
    expect(chrome).toContain('openDaoSubmittedProposal');
    expect(chrome).toContain("setOverlay('proposals')");
    expect(edit).toContain('onProposed?.(socialResponse.proposalId)');
    expect(boost).toContain('onProposed?.(response.proposalId)');
    expect(proposals).toContain(
      'openDaoSubmittedProposal(daoAccountId, proposalId)'
    );
  });

  it('opens Vote from the list without jumping to proposal detail', () => {
    const openActions = proposals.match(
      /onOpenActions=\{\(\) => \{([\s\S]*?)\}\}/
    )?.[1];
    expect(openActions).toContain('setActionAppId(application.app_id)');
    expect(openActions).not.toContain('navigateToProposalDetail');
  });

  it('keeps list/detail put after vote; detail focus is session-owned', () => {
    expect(proposals).toContain('Stay put — list keeps the pulse');
    expect(proposals).toContain('adoptDetailFromLiveUrl');
    expect(proposals).toContain('syncFiltersFromLiveUrl');
    expect(proposals).not.toContain('detailFocusIntentRef');
    const afterPulse = proposals.slice(
      proposals.indexOf('setConfirmedVotePulse({')
    );
    const voteTail = afterPulse.slice(
      0,
      afterPulse.indexOf('} else if (action === \'Finalize\')')
    );
    expect(voteTail).not.toContain('navigateToProposalDetail');
    expect(proposals).toContain('replaceBrowserUrl(');
    expect(proposals).not.toContain('pushBrowserUrl(');
  });

  it('keeps Votes / On-chain muted; Show more uses feed-meta reputation', () => {
    const metaBlock = globalsCss.slice(
      globalsCss.indexOf('* Quiet card meta chrome — no underline')
    );
    const quietRule = metaBlock.slice(
      0,
      metaBlock.indexOf('.protocol-card-votes')
    );
    expect(quietRule).toContain('.protocol-card-description-more');
    expect(quietRule).toContain('.protocol-card-voters-toggle');
    expect(quietRule).toContain('.protocol-card-onchain');
    expect(quietRule).toContain('text-decoration: none');
    expect(quietRule).not.toContain('text-decoration: underline');
    expect(quietRule).toMatch(
      /\.protocol-card-voters-toggle,\s*\n\.protocol-card-onchain \{\s*\n\s*color: rgb\(var\(--fg-rgb\) \/ 0\.55\);/
    );
    expect(quietRule).not.toMatch(
      /\.protocol-card-description-more,\s*\n\.protocol-card-voters-toggle,\s*\n\.protocol-card-onchain \{[^}]*color:/
    );
    expect(feedMetaCss).toContain(
      '/* Proposal card Show more — reputation ink only'
    );
    expect(feedMetaCss).toContain('.protocol-card-description-more');
    expect(feedMetaCss).toContain('--signal-reputation');
    expect(feedMetaCss).toMatch(
      /\.protocol-card-description-more\s*\n\s*\) \{\s*\n\s*color: var\(\s*\n\s*--signal-reputation/
    );
  });

  it('dismisses Proposals via live URL clear then post-exit Next sync', () => {
    expect(chrome).toContain('clearDaoProposalsOverlayDeepLink');
    expect(chrome).toContain('liveDaoProposalsSearchParams');
    expect(chrome).toContain('hasDaoProposalsDeepLink(liveDaoProposalsSearchParams())');
    expect(chrome).toContain('overlayRef.current === \'proposals\'');
    expect(chrome).toContain('window.location.pathname');
    expect(chrome).toContain('onClosed={() => {');
    expect(proposals).toContain('liveDaoProposalsSearchParams');
    expect(proposals).toContain('syncFeedFromLiveUrl');
    expect(proposals).toContain('adoptDetailFromLiveUrl');
  });
});
