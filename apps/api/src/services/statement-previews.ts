import { type Project, parsePreviewDataUrl } from "@crm/domain";
import { documentBucket, putNew } from "./documents";

export function ownsStatementPreview(documentId: string, status: string, key: string): boolean {
  const parts = key.split("/");
  return status === "draft"
    ? parts.length === 3 &&
        parts[0] === "viewing-statement-draft-previews" &&
        parts[1] === documentId
    : parts.length === 4 &&
        parts[0] === "viewing-statements" &&
        parts[2] === documentId &&
        parts[3]?.startsWith("preview-") === true;
}

export function priorPreview(project: Project, previous: Project[], documentId: string) {
  return previous.find(
    (saved) =>
      Boolean(project.url) &&
      saved.url === project.url &&
      saved.sourceMatchId === project.sourceMatchId &&
      ownsStatementPreview(documentId, "draft", saved.previewObjectKey),
  );
}

export async function saveDraftPreviews(
  bucket: R2Bucket | undefined,
  documentId: string,
  projects: Project[],
  rawProjects: unknown[],
  previous: Project[],
  stored: string[],
): Promise<Project[]> {
  const result: Project[] = [];
  for (const [index, project] of projects.entries()) {
    const raw = rawProjects[index];
    const data =
      raw && typeof raw === "object" && "previewDataUrl" in raw ? raw.previewDataUrl : "";
    const preview = typeof data === "string" ? parsePreviewDataUrl(data) : null;
    const previousImage = priorPreview(project, previous, documentId);
    let saved = { ...project, previewObjectKey: "", previewCapturedAt: "" };
    if (preview) {
      const key = `viewing-statement-draft-previews/${documentId}/${crypto.randomUUID()}-${index + 1}.${preview.extension}`;
      await putNew(documentBucket(bucket), key, preview.bytes, {
        httpMetadata: { contentType: preview.contentType },
      });
      stored.push(key);
      saved = {
        ...saved,
        previewObjectKey: key,
        previewCapturedAt: project.previewCapturedAt || new Date().toISOString(),
      };
    } else if (previousImage) {
      saved = {
        ...saved,
        previewObjectKey: previousImage.previewObjectKey,
        previewCapturedAt: previousImage.previewCapturedAt,
      };
    }
    result.push(saved);
  }
  return result;
}
