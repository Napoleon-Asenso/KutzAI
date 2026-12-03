"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FluxLogo } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import type { PublicPlanDto } from "@/lib/plans/catalog";
import type { ActionResult } from "@/lib/validation/errors";
import { completeOnboardingAction } from "@/server/actions/auth";
import styles from "./OnboardingFlow.module.css";

interface OnboardingFlowProps {
  initialWorkspaceName: string;
  freePlan: PublicPlanDto;
  csrfToken: string;
}

type DefaultFocus = "CLIPS_AND_DOCX" | "SHORT_CLIPS" | "DOCX_DELIVERABLES";

const initialState: ActionResult<{ redirectTo: string }> | null = null;

export function OnboardingFlow({
  initialWorkspaceName,
  freePlan,
  csrfToken,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [workspaceName, setWorkspaceName] = useState(initialWorkspaceName);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [defaultFocus, setDefaultFocus] =
    useState<DefaultFocus>("CLIPS_AND_DOCX");

  const [state, formAction, isPending] = useActionState(
    completeOnboardingAction,
    initialState
  );

  const serverError = state && !state.ok ? state.error : null;

  function handleNextFromStep1() {
    const trimmed = workspaceName.trim();
    if (trimmed.length < 2) {
      setNameError("Workspace name must be at least 2 characters.");
      return;
    }
    if (trimmed.length > 64) {
      setNameError("Workspace name must be 64 characters or fewer.");
      return;
    }
    setNameError(undefined);
    setStep(2);
  }

  return (
    <main id="main-content" className={styles.page}>
      <Link href="/#" className={styles.brand}>
        <FluxLogo size={32} />
        <span>fluxAi</span>
      </Link>

      <div className={styles.container}>
        <Card variant="elevated" className={styles.card}>
          <nav aria-label="Onboarding progress" className={styles.stepper}>
            <div
              className={`${styles.stepItem} ${step === 1 ? styles.stepActive : ""}`}
            >
              <span className={styles.stepNumber}>1</span>
              <span>Workspace setup</span>
            </div>
            <div
              className={`${styles.stepItem} ${step === 2 ? styles.stepActive : ""}`}
            >
              <span className={styles.stepNumber}>2</span>
              <span>Output focus</span>
            </div>
            <div
              className={`${styles.stepItem} ${step === 3 ? styles.stepActive : ""}`}
            >
              <span className={styles.stepNumber}>3</span>
              <span>Plan & credits</span>
            </div>
          </nav>

          {serverError ? (
            <div className={styles.errorBanner} role="alert">
              {serverError.message} ({serverError.nextAction})
            </div>
          ) : null}

          <form action={formAction}>
            <input type="hidden" name="csrfToken" value={csrfToken} />
            <input type="hidden" name="workspaceName" value={workspaceName} />
            <input type="hidden" name="defaultFocus" value={defaultFocus} />

            {step === 1 ? (
              <section aria-labelledby="step1-title">
                <div className={styles.header}>
                  <h1 id="step1-title" className={styles.title}>
                    Name your workspace
                  </h1>
                  <p className={styles.subtitle}>
                    Projects, transcripts, cut lists, and credits belong to your
                    workspace.
                  </p>
                </div>

                <Input
                  id="onboarding-workspace-name"
                  label="Workspace name"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  onValueTrimmed={setWorkspaceName}
                  placeholder="My Creator Workspace"
                  error={nameError ?? serverError?.fieldErrors?.workspaceName}
                  required
                />

                <div className={styles.actions}>
                  <span />
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={handleNextFromStep1}
                  >
                    Continue
                  </Button>
                </div>
              </section>
            ) : null}

            {step === 2 ? (
              <section aria-labelledby="step2-title">
                <div className={styles.header}>
                  <h1 id="step2-title" className={styles.title}>
                    Choose your primary workflow
                  </h1>
                  <p className={styles.subtitle}>
                    Video and audio sources produce 9:16 clips and{" "}
                    <code>.docx</code> files. Document sources produce
                    summaries, text cut lists, and <code>.docx</code>{" "}
                    deliverables only.
                  </p>
                </div>

                <div
                  className={styles.options}
                  role="radiogroup"
                  aria-label="Default output focus"
                >
                  <label
                    htmlFor="onboarding-focus-clips-and-docx"
                    className={`${styles.optionCard} ${
                      defaultFocus === "CLIPS_AND_DOCX"
                        ? styles.optionCardSelected
                        : ""
                    }`}
                  >
                    <input
                      id="onboarding-focus-clips-and-docx"
                      type="radio"
                      name="focus-choice"
                      value="CLIPS_AND_DOCX"
                      checked={defaultFocus === "CLIPS_AND_DOCX"}
                      onChange={() => setDefaultFocus("CLIPS_AND_DOCX")}
                    />
                    <span>
                      <span className={styles.optionTitle}>
                        9:16 Clips & .docx Deliverables
                      </span>
                      <span className={styles.optionDesc}>
                        Extract captioned vertical clips (10–29s) plus show
                        notes, summaries, or blog drafts.
                      </span>
                    </span>
                  </label>

                  <label
                    htmlFor="onboarding-focus-short-clips"
                    className={`${styles.optionCard} ${
                      defaultFocus === "SHORT_CLIPS"
                        ? styles.optionCardSelected
                        : ""
                    }`}
                  >
                    <input
                      id="onboarding-focus-short-clips"
                      type="radio"
                      name="focus-choice"
                      value="SHORT_CLIPS"
                      checked={defaultFocus === "SHORT_CLIPS"}
                      onChange={() => setDefaultFocus("SHORT_CLIPS")}
                    />
                    <span>
                      <span className={styles.optionTitle}>
                        Short-Form Video Clips
                      </span>
                      <span className={styles.optionDesc}>
                        Prioritize moment detection, editable cut lists, and
                        prompt-refined 9:16 renders.
                      </span>
                    </span>
                  </label>

                  <label
                    htmlFor="onboarding-focus-docx-deliverables"
                    className={`${styles.optionCard} ${
                      defaultFocus === "DOCX_DELIVERABLES"
                        ? styles.optionCardSelected
                        : ""
                    }`}
                  >
                    <input
                      id="onboarding-focus-docx-deliverables"
                      type="radio"
                      name="focus-choice"
                      value="DOCX_DELIVERABLES"
                      checked={defaultFocus === "DOCX_DELIVERABLES"}
                      onChange={() => setDefaultFocus("DOCX_DELIVERABLES")}
                    />
                    <span>
                      <span className={styles.optionTitle}>
                        Structured .docx Deliverables
                      </span>
                      <span className={styles.optionDesc}>
                        Turn podcasts, videos, or documents into summaries,
                        meeting notes, and show notes.
                      </span>
                    </span>
                  </label>
                </div>

                <div className={styles.actions}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => setStep(1)}
                  >
                    Back
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => setStep(3)}
                  >
                    Continue
                  </Button>
                </div>
              </section>
            ) : null}

            {step === 3 ? (
              <section aria-labelledby="step3-title">
                <div className={styles.header}>
                  <div>
                    <Badge variant="primary">{freePlan.name} Plan</Badge>
                  </div>
                  <h1 id="step3-title" className={styles.title}>
                    Your Free workspace is ready
                  </h1>
                  <p className={styles.subtitle}>
                    Credits are reserved before processing and released
                    automatically if a billable unit fails.
                  </p>
                </div>

                <div className={styles.limitsGrid}>
                  <div className={styles.limitItem}>
                    <span className={styles.limitLabel}>Monthly credits</span>
                    <span className={styles.limitValue}>
                      {freePlan.monthlyCredits} credits
                    </span>
                  </div>
                  <div className={styles.limitItem}>
                    <span className={styles.limitLabel}>Clip exports</span>
                    <span className={styles.limitValue}>
                      {freePlan.maxClipExports} / month ({freePlan.maxResolution}
                      {freePlan.watermark ? ", watermarked" : ""})
                    </span>
                  </div>
                  <div className={styles.limitItem}>
                    <span className={styles.limitLabel}>Max source length</span>
                    <span className={styles.limitValue}>
                      {freePlan.maxSourceMinutesPerProject} minutes / project
                    </span>
                  </div>
                  <div className={styles.limitItem}>
                    <span className={styles.limitLabel}>Media retention</span>
                    <span className={styles.limitValue}>
                      {freePlan.retentionDays} days
                    </span>
                  </div>
                </div>

                <div className={styles.actions}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => setStep(2)}
                  >
                    Back
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={isPending}
                  >
                    {isPending ? "Opening dashboard..." : "Go to dashboard"}
                  </Button>
                </div>
              </section>
            ) : null}
          </form>
        </Card>
      </div>
    </main>
  );
}
