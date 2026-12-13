import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { getCurrentUser } from "@/features/auth/queries";
import { SectionError } from "@/features/dashboard/components/section";
import { settle } from "@/features/dashboard/settle";
import { BatchPreview } from "@/features/import/components/batch-preview";
import { getImportBatch, listImportRows, loadExistingNames } from "@/features/import/queries";
import { batchIdSchema } from "@/features/import/schema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ batchId: string }>;
}): Promise<Metadata> {
  const { batchId } = await params;
  batchIdSchema.safeParse({ batchId });
  return { title: "Import preview" };
}

export default async function ImportBatchPage({ params }: { params: Promise<{ batchId: string }> }) {
  const user = await getCurrentUser();
  // UX only: RLS on the import tables is the real guard.
  if (user?.role !== "admin") redirect("/dashboard");

  const { batchId } = await params;
  // The queries do not validate ids and throw on a non-uuid, so reject it here.
  const parsed = batchIdSchema.safeParse({ batchId });
  if (!parsed.success) notFound();
  const batchResult = await settle(getImportBatch(parsed.data.batchId));
  if (!batchResult.ok) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Import batch" description="Review imported rows before committing." />
        <SectionError title="Import batch" />
      </div>
    );
  }
  const batch = batchResult.data;
  if (!batch) notFound();
  const [rowsResult, existingNamesResult] = await Promise.all([
    settle(listImportRows(batch.id)),
    // Only a batch still waiting for its go-ahead is checked for near-duplicates.
    batch.status === "parsed" ? settle(loadExistingNames()) : Promise.resolve({ ok: true as const, data: undefined }),
  ]);

  if (!rowsResult.ok || !existingNamesResult.ok) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title={batch.fileName} description="Review imported rows before committing." />
        <SectionError title="Rows" />
      </div>
    );
  }

  return <BatchPreview batch={batch} rows={rowsResult.data} existingNames={existingNamesResult.data} />;
}
