'use client';

import {
  standingStepBackAriaLabel,
  useStepBackArm,
} from '@/hooks/use-step-back-arm';

type UseStandingButtonClickOptions = {
  subjectLabel: string;
  viewerStanding: boolean;
  pending?: boolean;
  /** Stand — one tap. */
  onStand: () => void | Promise<void>;
  /** Step back — only after arm. */
  onStepBack: () => void | Promise<void>;
};

export function useStandingButtonClick({
  subjectLabel,
  viewerStanding,
  pending = false,
  onStand,
  onStepBack,
}: UseStandingButtonClickOptions) {
  const { armedStepBack, armStepBack, clearStepBackArm } =
    useStepBackArm(viewerStanding);

  const onClick = () => {
    if (pending) return;
    if (!viewerStanding) {
      clearStepBackArm();
      void onStand();
      return;
    }
    if (!armedStepBack) {
      armStepBack();
      return;
    }
    clearStepBackArm();
    void onStepBack();
  };

  const onBlur = () => {
    if (armedStepBack) clearStepBackArm();
  };

  const standButtonClassSuffix = viewerStanding
    ? armedStepBack
      ? ' is-standing is-armed-step-back'
      : ' is-standing'
    : '';

  return {
    armedStepBack,
    clearStepBackArm,
    onClick,
    onBlur,
    standButtonClassSuffix,
    standAriaLabel: standingStepBackAriaLabel(
      subjectLabel,
      viewerStanding,
      armedStepBack
    ),
  };
}