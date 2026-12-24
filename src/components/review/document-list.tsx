import { Tag } from "@/components/tag";
import { DOCUMENT_LABELS, type DocumentKind } from "@/lib/domain";
import { formatDate } from "@/lib/format";

type Item = { id: string; kind: DocumentKind; originalName: string; createdAt: Date; current: boolean };

export function DocumentList({ files }: { files: Item[] }) {
  return (
    <section>
      <h3 style={{ marginBottom: 10 }}>Documents</h3>
      {files.map((file) => (
        <a className="item" key={file.id} href={`/api/documents/${file.id}?download=1`} download={file.originalName}>
          <span className="row sp">
            <b>{DOCUMENT_LABELS[file.kind]}</b>
            {!file.current && <Tag>Earlier version</Tag>}
          </span>
          <span className="soft">{file.originalName}, {formatDate(file.createdAt)}</span>
        </a>
      ))}
    </section>
  );
}
