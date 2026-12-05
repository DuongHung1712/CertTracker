"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw, Sparkles } from "lucide-react";
import { FileDropzone } from "@/components/file-dropzone";
import { Button } from "@/components/ui/button";
import type { CertificateSuggestion } from "@/features/records/ai-read";
import { MAX_PAGES } from "@/lib/ai/contract";
import { pluralize } from "@/lib/plural";
import { EVIDENCE_ACCEPT, MAX_EVIDENCE_BYTES } from "@/lib/storage/evidence";

const NETWORK_ERROR = "The AI could not be reached. Fill in the form by hand, or try again.";

type Status =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "done"; filled: number; suggestion?: CertificateSuggestion }
  | { kind: "failed"; message: string };

/**
 * The first thing in the Add sheet when the AI reader is on: it says what the AI does, takes the certificate file and
 * reads it as soon as it is chosen. It never saves anything; the sheet applies the suggestion and the member saves.
 */
export function AiFileCard({
  file,
  onFileChange,
  onSuggestion,
  onReadingChange,
  onReject,
  missing,
  filledCount,
  fileError,
  resultCard,
}: {
  file: File | null;
  onFileChange: (file: File | null) => void;
  onSuggestion: (suggestion: CertificateSuggestion) => void;
  onReadingChange: (reading: boolean) => void;
  onReject: (message: string) => void;
  /** Empty required fields; listed after a read so the member knows what is left. */
  missing: { label: string; fieldId: string }[];
  /** How many fields still hold what the AI filled (the member may have changed some); without it the card says what the read produced. */
  filledCount?: number;
  fileError: string | null;
  /** Unified AI result card summarizing the matched or unmatched certificate state. */
  resultCard?: React.ReactNode;
}) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  /** Each read gets a number; an answer whose number is no longer current belongs to a file the member has replaced. */
  const tokenRef = useRef(0);
  const readingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  /** The sheet's latest `onSuggestion`: an answer that arrives seconds later must see what the member typed since, not the form as it was. */
  const onSuggestionRef = useRef(onSuggestion);
  useEffect(() => {
    onSuggestionRef.current = onSuggestion;
  });

  function stop() {
    tokenRef.current += 1;
    abortRef.current?.abort();
    if (readingRef.current) {
      readingRef.current = false;
      onReadingChange(false);
    }
  }

  async function read(chosen: File) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const token = ++tokenRef.current;
    readingRef.current = true;
    setStatus({ kind: "reading" });
    onReadingChange(true);
    try {
      const body = new FormData();
      body.set("file", chosen);
      const response = await fetch("/api/records/ai-read", { method: "POST", body, signal: controller.signal });
      const answer = (await response.json().catch(() => null)) as { suggestion?: CertificateSuggestion; error?: string } | null;
      if (token !== tokenRef.current) return;
      if (response.ok && answer?.suggestion) {
        onSuggestionRef.current(answer.suggestion);
        setStatus({ kind: "done", filled: answer.suggestion.aiFields.length, suggestion: answer.suggestion });
      } else {
        setStatus({ kind: "failed", message: answer?.error ?? NETWORK_ERROR });
      }
    } catch {
      if (token === tokenRef.current) setStatus({ kind: "failed", message: NETWORK_ERROR });
    } finally {
      if (token === tokenRef.current) {
        readingRef.current = false;
        onReadingChange(false);
      }
    }
  }

  function handleChange(next: File | null) {
    onFileChange(next);
    if (next) void read(next);
    else {
      stop();
      setStatus({ kind: "idle" });
    }
  }

  // The sheet can clear the file itself (closing, switching to another record): a read still running for it must not fill the form.
  useEffect(() => {
    if (!file && readingRef.current) stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stop` only touches refs and the stable callback
  }, [file]);
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown: Status = file ? status : { kind: "idle" };
  const filled = filledCount ?? (shown.kind === "done" ? shown.filled : 0);

  const readAgainButton = file ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-auto shrink-0 gap-1.5 px-2 py-1 text-caption text-muted-foreground hover:text-foreground"
      onClick={() => void read(file)}
    >
      <RotateCw aria-hidden className="size-3.5" />
      Read again
    </Button>
  ) : null;

  return (
    <section
      aria-labelledby={file ? undefined : "ai-file-card-title"}
      aria-label={file ? "Certificate file AI reader" : undefined}
      className="flex flex-col gap-3 rounded-lg border border-input bg-card p-4"
    >
      {!file && (
        <div className="flex flex-col gap-1">
          <h3 id="ai-file-card-title" className="flex items-center gap-2 text-body font-medium text-foreground">
            <Sparkles aria-hidden className="size-4 text-primary" />
            Have your certificate file?
          </h3>
          <p className="text-caption text-muted-foreground">Upload to auto-fill the form, or skip and fill below.</p>
          {/* Before the dropzone: choosing a file sends it at once, so the member must know where it goes first. */}
          <p className="text-caption text-muted-foreground">
            DeepSeek AI · First {MAX_PAGES} PDF pages · Review before saving
          </p>
        </div>
      )}
      <FileDropzone id="record-ai-file" file={file} onChange={handleChange} accept={EVIDENCE_ACCEPT} maxBytes={MAX_EVIDENCE_BYTES} onReject={onReject} />
      {fileError && (
        <p role="alert" className="text-caption text-destructive">
          {fileError}
        </p>
      )}
      <div role="status" aria-live="polite" className="flex flex-col gap-2.5 text-body">
        {shown.kind === "reading" && <p className="text-muted-foreground">Reading your file…</p>}
        {shown.kind === "done" && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <p className="min-w-0 flex-1 basis-56 text-caption font-medium text-foreground">
              {filled > 0
                ? `AI filled ${pluralize(filled, "field")}. Check them before saving.`
                : shown.filled > 0
                  ? "No field holds the AI's answer any more. Check the form below."
                  : "AI could not fill any field. Fill in the form below."}
            </p>
            {readAgainButton}
          </div>
        )}
        {shown.kind === "failed" && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <p className="min-w-0 flex-1 basis-56 text-caption text-destructive">{shown.message}</p>
            {readAgainButton}
          </div>
        )}
        {shown.kind === "done" && resultCard}
        {shown.kind === "done" && missing.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">Still needed:</span>
            {missing.map((item) => (
              <Button key={item.fieldId} type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => document.getElementById(item.fieldId)?.focus()}>
                {item.label}
              </Button>
            ))}
          </p>
        )}
      </div>
    </section>
  );
}
