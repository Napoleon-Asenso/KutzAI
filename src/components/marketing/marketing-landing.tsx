import Link from "next/link";
import { getButtonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ArrowRightIcon, FluxLogo } from "@/components/ui/Icons";
import styles from "./marketing-landing.module.css";

export function MarketingLanding() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/#" className={styles.brand}>
          <FluxLogo size={32} />
          <span>fluxAi</span>
        </Link>

        <nav aria-label="Primary" className={styles.headerActions}>
          <Link
            href="/login"
            className={getButtonClassName({ variant: "ghost", size: "sm" })}
          >
            Sign in
          </Link>
          <Link
            href="/login?mode=signup"
            className={getButtonClassName({ variant: "primary", size: "sm" })}
          >
            Start free
          </Link>
        </nav>
      </header>

      <main id="main-content" className={styles.main} tabIndex={0}>
        <section className={styles.hero} aria-labelledby="hero-heading">
          <h1 id="hero-heading" className={styles.title}>
            Turn long-form media and documents into publish-ready clips and
            deliverables.
          </h1>
          <p className={styles.subtitle}>
            Add a URL, video, audio file, or document. fluxAi extracts the
            transcript, proposes high-value moments, builds an editable cut
            list, renders 9:16 captioned clips, and exports structured{" "}
            <code>.docx</code> deliverables.
          </p>
          <div className={styles.ctaRow}>
            <Link
              href="/login?mode=signup"
              className={getButtonClassName({ variant: "primary", size: "lg" })}
            >
              <span>Create free workspace</span>
              <ArrowRightIcon />
            </Link>
            <Link
              href="/login"
              className={getButtonClassName({
                variant: "secondary",
                size: "lg",
              })}
            >
              Sign in to workspace
            </Link>
          </div>
        </section>

        <section aria-label="Core capabilities" className={styles.pillars}>
          <Card>
            <h2 className={styles.pillarTitle}>
              Source Ingestion & Transcripts
            </h2>
            <p className={styles.pillarText}>
              Ingest URLs, MP4/MOV/WebM video, MP3/WAV/M4A/AAC audio, or
              PDF/DOCX/TXT/MD documents with word-level timestamps and
              searchable transcripts.
            </p>
          </Card>

          <Card>
            <h2 className={styles.pillarTitle}>Cut Lists & 9:16 Clips</h2>
            <p className={styles.pillarText}>
              Review 5 to 20 scored clip candidates, refine clips with
              natural-language prompts, and render 10 to 29 second vertical
              clips with burned-in captions.
            </p>
          </Card>

          <Card>
            <h2 className={styles.pillarTitle}>
              Structured .docx Deliverables
            </h2>
            <p className={styles.pillarText}>
              Generate summaries, show notes, blog drafts, meeting notes, and
              custom documents with version history and clean{" "}
              <code>.docx</code> export.
            </p>
          </Card>
        </section>
      </main>
    </div>
  );
}
