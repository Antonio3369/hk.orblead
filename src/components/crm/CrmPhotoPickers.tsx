import { useRef, useState } from "react";
import { prepareCrmPhotoFile } from "@/utils/crmPhotoClient";

const ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export function CrmPhotoPickers({
  file,
  onChange,
  disabled,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = async (list: FileList | null) => {
    const raw = list?.[0] ?? null;
    if (!raw) return;
    setBusy(true);
    setError("");
    try {
      const next = await prepareCrmPhotoFile(raw);
      onChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法讀取照片");
      onChange(null);
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    onChange(null);
    if (cameraRef.current) cameraRef.current.value = "";
    if (albumRef.current) albumRef.current.value = "";
  };

  return (
    <div className="crm-photo-pickers">
      <div className="crm-photo-pickers-row">
        <label className="btn btn-sm">
          拍照
          <input
            ref={cameraRef}
            className="crm-file-input"
            type="file"
            accept={ACCEPT}
            capture="environment"
            disabled={disabled || busy}
            onChange={(e) => void pick(e.target.files)}
          />
        </label>
        <label className="btn btn-sm">
          從相冊選
          <input
            ref={albumRef}
            className="crm-file-input"
            type="file"
            accept={ACCEPT}
            disabled={disabled || busy}
            onChange={(e) => void pick(e.target.files)}
          />
        </label>
        {file ? (
          <button type="button" className="btn btn-sm btn-ghost" disabled={disabled || busy} onClick={clear}>
            移除
          </button>
        ) : null}
      </div>
      <p className="crm-muted">{busy ? "處理照片中…" : file ? file.name : "現場照片（選填）"}</p>
      {error ? <p className="crm-error">{error}</p> : null}
    </div>
  );
}