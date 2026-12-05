"use client";

import * as React from "react";
import { Check, ExternalLink, Paperclip, Trash2, Undo2 } from "lucide-react";
import { LEVEL_SCALE_GUIDE, SKILL_LEVELS, updateSkillAssessmentSchema } from "../schema";
import type { Skill, SkillLevel } from "../types";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FileDropzone } from "@/components/file-dropzone";
import { RequiredMark } from "@/components/required-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EVIDENCE_ACCEPT,
  EVIDENCE_EMPTY_MESSAGE,
  EVIDENCE_TOO_LARGE_MESSAGE,
  EVIDENCE_WRONG_TYPE_MESSAGE,
  MAX_EVIDENCE_BYTES,
} from "@/lib/storage/evidence";
import { cn } from "@/lib/utils";

const LEVEL_CARD_DESCRIPTIONS: Record<SkillLevel, string> = {
  0: "No experience yet",
  1: "Theory only; needs guidance",
  2: "Basic tasks with support",
  3: "Works independently on most tasks",
  4: "Go-to person; mentors others",
  5: "Deep authority; shapes direction",
};

export interface SkillAssessmentUpdate {
  skillId: string;
  newLevel: SkillLevel;
  yearsOfExperience: number;
  evidenceNote: string;
  evidenceUrl?: string;
  evidenceFile?: File | null;
  removeEvidenceFile?: boolean;
}

interface SkillAssessmentDialogProps {
  skill: Skill | null;
  onOpenChange: (open: boolean) => void;
  onSave: (update: SkillAssessmentUpdate) => Promise<boolean> | boolean | void;
  onRemove?: (skillId: string) => Promise<boolean> | boolean | void;
}

function AssessmentForm({
  skill,
  onClose,
  onSave,
  onRemove,
  pending,
  setPending,
}: {
  skill: Skill;
  onClose: () => void;
  onSave: SkillAssessmentDialogProps["onSave"];
  onRemove?: SkillAssessmentDialogProps["onRemove"];
  pending: boolean;
  setPending: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const [level, setLevel] = React.useState<SkillLevel>(skill.currentLevel);
  const [yearsInput, setYearsInput] = React.useState(String(skill.yearsOfExperience));
  const [note, setNote] = React.useState(skill.evidenceNote ?? "");
  const [evidenceUrl, setEvidenceUrl] = React.useState(skill.evidenceUrl ?? "");
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = React.useState(false);
  const [yearsError, setYearsError] = React.useState<string | null>(null);
  const [noteError, setNoteError] = React.useState<string | null>(null);
  const [urlError, setUrlError] = React.useState<string | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const radiogroupRef = React.useRef<HTMLDivElement>(null);
  const yearsInputRef = React.useRef<HTMLInputElement>(null);
  const noteInputRef = React.useRef<HTMLTextAreaElement>(null);
  const urlInputRef = React.useRef<HTMLInputElement>(null);
  const replaceInputRef = React.useRef<HTMLInputElement>(null);
  const needsReview = LEVEL_SCALE_GUIDE[level].requiresReview;
  const hasExistingFile = Boolean(skill.evidenceFileUrl && !removeExistingFile && !evidenceFile);

  function handleReplaceFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const candidate = e.target.files?.[0];
    e.target.value = "";
    if (!candidate) return;
    const allowed = EVIDENCE_ACCEPT.split(",").map((type) => type.trim());
    if (candidate.size === 0) {
      setFileError(EVIDENCE_EMPTY_MESSAGE);
      return;
    }
    if (candidate.size > MAX_EVIDENCE_BYTES) {
      setFileError(EVIDENCE_TOO_LARGE_MESSAGE);
      return;
    }
    const lowerName = candidate.name.toLowerCase();
    if (!allowed.some((type) => (type.startsWith(".") ? lowerName.endsWith(type) : type === candidate.type))) {
      setFileError(EVIDENCE_WRONG_TYPE_MESSAGE);
      return;
    }
    setEvidenceFile(candidate);
    setFileError(null);
    setRemoveExistingFile(false);
  }

  function handleLevelKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (pending || removing) return;
    let next: SkillLevel | undefined;
    if (e.key === "ArrowRight") next = Math.min(5, level + 1) as SkillLevel;
    else if (e.key === "ArrowLeft") next = Math.max(0, level - 1) as SkillLevel;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 5;
    if (next === undefined) return;
    e.preventDefault();
    setLevel(next);
    radiogroupRef.current?.querySelector<HTMLButtonElement>(`[data-level="${next}"]`)?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = updateSkillAssessmentSchema.safeParse({
      skillId: skill.id,
      newLevel: level,
      yearsOfExperience: yearsInput,
      evidenceNote: note,
      evidenceUrl,
    });
    if (!parsed.success) {
      let nextYearsError: string | null = null;
      let nextNoteError: string | null = null;
      let nextUrlError: string | null = null;
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "yearsOfExperience" && !nextYearsError) nextYearsError = issue.message;
        if (issue.path[0] === "evidenceNote" && !nextNoteError) nextNoteError = issue.message;
        if (issue.path[0] === "evidenceUrl" && !nextUrlError) nextUrlError = issue.message;
      }
      setYearsError(nextYearsError);
      setNoteError(nextNoteError);
      setUrlError(nextUrlError);
      if (nextYearsError) yearsInputRef.current?.focus();
      else if (nextNoteError) noteInputRef.current?.focus();
      else if (nextUrlError) urlInputRef.current?.focus();
      return;
    }

    setPending(true);
    try {
      const result = await onSave({
        skillId: skill.id,
        newLevel: level,
        yearsOfExperience: Math.round(parsed.data.yearsOfExperience * 10) / 10,
        evidenceNote: parsed.data.evidenceNote ?? "",
        evidenceUrl: parsed.data.evidenceUrl ?? "",
        evidenceFile,
        removeEvidenceFile: removeExistingFile && !evidenceFile,
      });
      if (result !== false) onClose();
    } finally {
      setPending(false);
    }
  }

  async function handleConfirmRemove() {
    if (!onRemove) return;
    setRemoving(true);
    try {
      const result = await onRemove(skill.id);
      setConfirmRemove(false);
      if (result !== false) onClose();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        <p className="text-caption text-muted-foreground">* Required</p>

        {skill.verification === "returned" && skill.reviewNote && (
          <Alert variant="destructive">
            <Undo2 aria-hidden />
            <AlertDescription>
              Returned for changes: {skill.reviewNote}
              {/[.!?]$/.test(skill.reviewNote) ? "" : "."} Update your rating or note and save to send again.
            </AlertDescription>
          </Alert>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-label uppercase text-muted-foreground">
            Your level <RequiredMark />
          </legend>
          <div
            ref={radiogroupRef}
            role="radiogroup"
            aria-label="Your level"
            aria-required="true"
            onKeyDown={handleLevelKeyDown}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {SKILL_LEVELS.map((lvl) => {
              const info = LEVEL_SCALE_GUIDE[lvl];
              const selected = level === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  role="radio"
                  data-level={lvl}
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  disabled={pending || removing}
                  onClick={() => setLevel(lvl)}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-md border p-2.5 text-left text-caption transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50",
                    selected ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/50",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-1 font-medium text-foreground">
                    <span>
                      {lvl} · {info.title}
                    </span>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="grid size-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
                      >
                        <Check className="size-2.5" strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </span>
                  <span className="break-words text-muted-foreground" title={info.officialLegend}>
                    {LEVEL_CARD_DESCRIPTIONS[lvl]}
                  </span>
                </button>
              );
            })}
          </div>
          {needsReview && (
            <p className="text-caption text-muted-foreground">
              Level 5 needs your manager&apos;s approval and shows as waiting for review.
            </p>
          )}
        </fieldset>

        <Field data-invalid={!!yearsError}>
          <FieldLabel htmlFor="skill-years">
            Years using this skill at work <RequiredMark />
          </FieldLabel>
          <Input
            ref={yearsInputRef}
            id="skill-years"
            type="number"
            min={0}
            max={50}
            step={0.5}
            onFocus={(e) => e.currentTarget.select()}
            aria-required="true"
            aria-invalid={!!yearsError}
            disabled={pending || removing}
            value={yearsInput}
            onChange={(e) => {
              setYearsInput(e.target.value);
              if (yearsError) setYearsError(null);
            }}
            className="h-9 w-32 tabular-nums"
          />
          <FieldError errors={yearsError ? [{ message: yearsError }] : []} />
        </Field>

        <Field data-invalid={!!noteError}>
          <FieldLabel htmlFor="skill-evidence">What have you done with it?</FieldLabel>
          <Textarea
            ref={noteInputRef}
            id="skill-evidence"
            rows={3}
            maxLength={1000}
            aria-invalid={!!noteError}
            disabled={pending || removing}
            placeholder="e.g. Moved the billing service to EKS with zero downtime"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              if (noteError) setNoteError(null);
            }}
            className="resize-none"
          />
          <FieldDescription>A project or result helps your manager trust the rating.</FieldDescription>
          <FieldError errors={noteError ? [{ message: noteError }] : []} />
        </Field>

        <Field data-invalid={!!urlError}>
          <FieldLabel htmlFor="skill-evidence-url">Evidence link</FieldLabel>
          <Input
            ref={urlInputRef}
            id="skill-evidence-url"
            type="url"
            maxLength={2000}
            aria-invalid={!!urlError}
            disabled={pending || removing}
            placeholder="https://github.com/org/repo/pull/42"
            value={evidenceUrl}
            onChange={(e) => {
              setEvidenceUrl(e.target.value);
              if (urlError) setUrlError(null);
            }}
            className="h-9"
          />
          <FieldDescription>Link a PR, architecture doc, demo, or portfolio proving this skill.</FieldDescription>
          <FieldError errors={urlError ? [{ message: urlError }] : []} />
        </Field>

        <Field data-invalid={!!fileError}>
          <FieldLabel htmlFor="skill-evidence-file">Evidence file</FieldLabel>
          {hasExistingFile ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-caption">
              <input
                ref={replaceInputRef}
                id="skill-evidence-file"
                type="file"
                accept={EVIDENCE_ACCEPT}
                disabled={pending || removing}
                className="sr-only"
                onChange={handleReplaceFileChange}
              />
              <a
                href={skill.evidenceFileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-6 min-w-6 items-center gap-1.5 py-0.5 font-medium text-primary hover:underline"
              >
                <Paperclip className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">View uploaded evidence</span>
                <ExternalLink className="size-3 shrink-0" aria-hidden />
              </a>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending || removing}
                  onClick={() => replaceInputRef.current?.click()}
                  className="h-7 px-2.5"
                >
                  Replace
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending || removing}
                  onClick={() => {
                    setRemoveExistingFile(true);
                    setFileError(null);
                  }}
                  className="h-7 px-2 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                  Remove file
                </Button>
              </div>
            </div>
          ) : (
            <FileDropzone
              id="skill-evidence-file"
              file={evidenceFile}
              onChange={(nextFile) => {
                setEvidenceFile(nextFile);
                setFileError(null);
                if (nextFile) setRemoveExistingFile(false);
              }}
              accept={EVIDENCE_ACCEPT}
              maxBytes={MAX_EVIDENCE_BYTES}
              onReject={setFileError}
              disabled={pending || removing}
            />
          )}
          <FieldError errors={fileError ? [{ message: fileError }] : []} />
        </Field>

        <DialogFooter className="sm:items-center">
          {skill.isSaved && onRemove && (
            <Button
              type="button"
              variant="destructive"
              className="sm:mr-auto"
              disabled={pending || removing}
              onClick={() => setConfirmRemove(true)}
            >
              Remove rating
            </Button>
          )}
          <Button type="button" variant="outline" disabled={pending || removing} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || removing}>
            {pending ? "Saving…" : needsReview ? "Send for review" : "Save"}
          </Button>
        </DialogFooter>
      </form>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${skill.name} rating?`}
        description="Your rating, years of experience, note, and any attached evidence for this skill will be removed from your profile."
        confirmLabel="Remove rating"
        pendingLabel="Removing…"
        pending={removing}
        onConfirm={handleConfirmRemove}
      />
    </>
  );
}

export function SkillAssessmentDialog({ skill, onOpenChange, onSave, onRemove }: SkillAssessmentDialogProps) {
  const [pending, setPending] = React.useState(false);

  if (!skill) return null;

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && pending) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-section-title">Rate {skill.name}</DialogTitle>
          <DialogDescription>Pick the level that fits today, then add how long and where you used it.</DialogDescription>
        </DialogHeader>
        <AssessmentForm
          key={skill.id}
          skill={skill}
          onClose={() => onOpenChange(false)}
          onSave={onSave}
          onRemove={onRemove}
          pending={pending}
          setPending={setPending}
        />
      </DialogContent>
    </Dialog>
  );
}
