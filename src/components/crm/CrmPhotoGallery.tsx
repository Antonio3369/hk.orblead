import { useEffect, useState } from "react";
import { fetchCrmPhotoUrl } from "@/api/crm";

function CrmPhotoThumb({ id, alt }: { id: number; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let objectUrl = "";
    fetchCrmPhotoUrl(id)
      .then((next) => {
        objectUrl = next;
        if (alive) setUrl(next);
        else URL.revokeObjectURL(next);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  if (!url) return <div className="crm-photo-thumb crm-photo-thumb--loading" />;
  return <img className="crm-photo-thumb" src={url} alt={alt} loading="lazy" />;
}

export function CrmPhotoGallery({ ids, alt }: { ids: number[]; alt: string }) {
  if (ids.length === 0) return <p className="crm-muted">未有現場照片</p>;
  return (
    <div className="crm-photo-grid">
      {ids.map((id) => (
        <CrmPhotoThumb key={id} id={id} alt={alt} />
      ))}
    </div>
  );
}