import { Card } from "@/components/card";
import { FilePreview } from "@/components/file-preview";
import type { MedicalRequest } from "@/server/workflow";

/** The tests a student asked a hospital for. With `preview`, the doctor's slips are shown too. */
export function RequestDetails({ request, preview }: { request: MedicalRequest; preview?: boolean }) {
  return (
    <Card>
      <h3 style={{ marginBottom: 8 }}>Requested medical tests</h3>
      <div className="sum">
        <span className="soft">Hospital</span>
        <b>{request.hospital.name}</b>
      </div>
      {request.tests.map(({ id, name, slip }, i) => (
        <div key={id}>
          <div className="sum" style={{ gap: 12 }}>
            <b style={{ overflowWrap: "anywhere" }}>{i + 1}. {name}</b>
            {slip ? (
              <a href={`/api/documents/${slip.id}?download=1`} download={slip.originalName} style={{ color: "inherit" }}>
                Doctor&apos;s slip
              </a>
            ) : (
              <span className="soft">No slip</span>
            )}
          </div>
          {preview && slip && (
            <FilePreview url={`/api/documents/${slip.id}`} mimeType={slip.mimeType} name={slip.originalName} />
          )}
        </div>
      ))}
    </Card>
  );
}
