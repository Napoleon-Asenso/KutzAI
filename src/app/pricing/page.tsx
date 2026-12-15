import "server-only";
import { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import Link from "next/link";
import { getButtonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FluxLogo } from "@/components/ui/Icons";

function tierOrder(tier: PlanTier): number {
  switch (tier) {
    case PlanTier.FREE:
      return 0;
    case PlanTier.CREATOR:
      return 1;
    case PlanTier.PRO:
      return 2;
    case PlanTier.AGENCY:
      return 3;
  }
  return 100;
}

interface PlanCardData {
  name: string;
  price: number; // cents
  credits: number;
  note: string;
}

async function getPlans(): Promise<PlanCardData[]> {
  const plans = await prisma.plan.findMany({
    where: { isActive: true },
    orderBy: [{ priceCents: "asc" }],
  });

  plans.sort((a, b) => tierOrder(a.tier) - tierOrder(b.tier));

  return plans.map((plan) => ({
    name: plan.name,
    price: plan.priceCents,
    credits: plan.monthlyCredits,
    note: planNote(plan.tier),
  }));
}

function planNote(tier: PlanTier): string {
  switch (tier) {
    case PlanTier.FREE:
      return "For getting started.";
    case PlanTier.CREATOR:
      return "For solo creators.";
    case PlanTier.PRO:
      return "For frequent publishing.";
    case PlanTier.AGENCY:
      return "For small teams (up to 3 seats).";
  }
  return "";
}

export default async function PricingPage() {
  const plans = await getPlans();

  return (
    <main
      id="main-content"
      tabIndex={0}
      style={{
        minHeight: "100vh",
        padding: "var(--semantics-spacing-72) var(--semantics-spacing-24)",
        backgroundColor: "var(--theme-color-surface)",
        color: "var(--theme-color-on-surface)",
      }}
    >
      <div
        style={{
          maxWidth: "64rem",
          margin: "0 auto",
          display: "grid",
          gap: "var(--semantics-spacing-32)",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "var(--semantics-spacing-16)",
            flexWrap: "wrap",
          }}
        >
          <Link
            href="/#"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "var(--semantics-spacing-12)",
              color: "var(--theme-color-primary)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            <FluxLogo size={32} />
            <span>fluxAi</span>
          </Link>
          <Link href="/dashboard" className={getButtonClassName({ variant: "secondary", size: "sm" })}>
            Back to workspace
          </Link>
        </header>

        <div style={{ display: "grid", gap: "var(--semantics-spacing-8)" }}>
          <h1 style={{ margin: 0, fontSize: "var(--semantics-typography-display-small-font-size)", lineHeight: "var(--semantics-typography-display-small-line-height)" }}>
            Pricing
          </h1>
          <p style={{ margin: 0, color: "var(--theme-color-on-surface-variant)", maxWidth: "42rem" }}>
            Simple monthly plans in USD. Pick the credit pool that fits your workflow. You can manage your plan from workspace settings.
          </p>
        </div>

        <section aria-label="Plans" style={{ display: "grid", gap: "var(--semantics-spacing-16)", gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))" }}>
          {plans.map((plan) => (
            <Card key={plan.name}>
              <div style={{ display: "grid", gap: "var(--semantics-spacing-12)" }}>
                <div>
                  <p style={{ margin: 0, color: "var(--theme-color-on-surface-variant)", fontSize: "var(--semantics-typography-label-large-font-size)" }}>
                    {plan.name}
                  </p>
                  <p style={{ margin: 0, fontSize: "var(--semantics-typography-headline-medium-font-size)", lineHeight: "var(--semantics-typography-headline-medium-line-height)", fontWeight: 600 }}>
                    ${plan.price / 100}
                    <span style={{ fontSize: "var(--semantics-typography-body-medium-font-size)", fontWeight: 400, color: "var(--theme-color-on-surface-variant)" }}>/mo</span>
                  </p>
                </div>
                <p style={{ margin: 0, fontWeight: 500 }}>{plan.credits} credits / month</p>
                <p style={{ margin: 0, color: "var(--theme-color-on-surface-variant)" }}>{plan.note}</p>
              </div>
            </Card>
          ))}
        </section>
      </div>
    </main>
  );
}
