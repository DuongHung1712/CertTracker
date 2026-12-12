import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/queries";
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
  const batch = await getImportBatch(parsed.data.batchId);
  if (!batch) notFound();
  const [rows, existingNames] = await Promise.all([
    listImportRows(batch.id),
    // Only a batch still waiting for its go-ahead is checked for near-duplicates.
    batch.status === "parsed" ? loadExistingNames() : undefined,
  ]);

  return <BatchPreview batch={batch} rows={rows} existingNames={existingNames} />;
}
